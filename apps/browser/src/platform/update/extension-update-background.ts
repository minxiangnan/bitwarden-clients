import { BehaviorSubject, Observable, ReplaySubject } from "rxjs";
import { map, share } from "rxjs/operators";

import type { BadgeStateFunction } from "../badge/badge.service";
import { BadgeStatePriority } from "../badge/priority";
import { BrowserApi } from "../browser/browser-api";
import { consumeRuntimeLastError } from "../browser/runtime-channel";

import {
  AUTHENTICATOR_RELEASE_VERSION,
  CREAM,
  RELEASES_URL,
  TERRACOTTA,
  UPDATE_CHECK_ALARM,
  UPDATE_CHECK_INTERVAL_MS,
  UPDATE_STORAGE_KEY,
  detectBrowserKind,
  endOfLocalDay,
  normalizeStoredUpdate,
  noticeFor,
  selectLatestRelease,
  type BrowserKind,
  type StoredExtensionUpdate,
  type UpdateNotice,
} from "./extension-update";

export type UpdateCheckFailure = "rate-limit" | "network";

export type UpdateCheckResult = {
  ok: boolean;
  statusText: string;
  noticeVersion: string | null;
  /** Set when this check found a newer release. Null means this build is current. */
  notice: UpdateNotice | null;
  /** Set when GitHub could not be read. The page must not claim the build is current. */
  failure: UpdateCheckFailure | null;
};

export class UpdateRequestError extends Error {
  constructor(readonly reason: UpdateCheckFailure) {
    super(reason);
  }
}

type UpdateDeps = {
  now?: number;
  force?: boolean;
  currentVersion?: string;
  browser?: BrowserKind;
  fetchImpl?: typeof fetch;
  readState?: () => Promise<StoredExtensionUpdate>;
  writeState?: (state: StoredExtensionUpdate) => Promise<void>;
  setBadge?: (text: string) => void;
  /** Reuse a stored attempt newer than this. The daily alarm leaves it unset. */
  maxAgeMs?: number;
};

const MINUTE_MS = 60 * 1000;
const badgeVisible$ = new BehaviorSubject(false);

function isThenable(value: unknown): value is Promise<unknown> {
  return value != null && typeof (value as { then?: unknown }).then === "function";
}

function finishPromise(pending: unknown): void {
  if (!isThenable(pending)) {
    return;
  }
  void pending.catch((): void => undefined);
}

let sharedNotice$: Observable<UpdateNotice | null> | null = null;

/** The release the background check is currently offering, or null. */
export function watchUpdateNotice(): Observable<UpdateNotice | null> {
  if (sharedNotice$ != null) {
    return sharedNotice$;
  }
  sharedNotice$ = new Observable<UpdateNotice | null>((subscriber) => {
    let stopped = false;
    const emit = () => {
      void readUpdateState()
        .then((state) => {
          if (stopped) {
            return;
          }
          const agent = typeof navigator === "undefined" ? "" : navigator.userAgent;
          subscriber.next(
            noticeFor(state, AUTHENTICATOR_RELEASE_VERSION, Date.now(), detectBrowserKind(agent)),
          );
        })
        .catch(() => {
          if (!stopped) {
            subscriber.next(null);
          }
        });
    };
    emit();
    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === "local" && changes[UPDATE_STORAGE_KEY]) {
        emit();
      }
    };
    const event = typeof chrome === "undefined" ? undefined : chrome.storage?.onChanged;
    if (event != null) {
      try {
        BrowserApi.addListener(event, listener);
      } catch {
        // The version line still renders from the last successful read.
      }
    }
    return () => {
      stopped = true;
      if (event != null) {
        try {
          BrowserApi.removeListener(event, listener);
        } catch {
          // The listener is already gone.
        }
      }
    };
  }).pipe(
    share({
      connector: () => new ReplaySubject(1),
      resetOnError: true,
      resetOnComplete: false,
      resetOnRefCountZero: true,
    }),
  );
  return sharedNotice$;
}

export function readUpdateState(): Promise<StoredExtensionUpdate> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: unknown) => {
      if (settled) {
        return;
      }
      settled = true;
      const record =
        value != null && typeof value === "object"
          ? (value as Record<string, unknown>)[UPDATE_STORAGE_KEY]
          : undefined;
      resolve(normalizeStoredUpdate(record));
    };

    try {
      const pending = chrome.storage.local.get(UPDATE_STORAGE_KEY, (items) => {
        consumeRuntimeLastError();
        finish(items);
      });
      if (isThenable(pending)) {
        void pending.then(
          (items) => {
            consumeRuntimeLastError();
            if (items != null) {
              finish(items);
            }
          },
          (): void => {
            consumeRuntimeLastError();
          },
        );
      }
    } catch {
      consumeRuntimeLastError();
      finish(null);
    }
  });
}

export function writeUpdateState(state: StoredExtensionUpdate): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) {
        return;
      }
      settled = true;
      resolve();
    };
    try {
      const pending = chrome.storage.local.set({ [UPDATE_STORAGE_KEY]: state }, () => {
        consumeRuntimeLastError();
        finish();
      });
      if (isThenable(pending)) {
        void pending.then(
          () => {
            consumeRuntimeLastError();
            finish();
          },
          (): void => {
            consumeRuntimeLastError();
            finish();
          },
        );
      }
    } catch {
      consumeRuntimeLastError();
      finish();
    }
  });
}

export function applyUpdateBadge(text: string): void {
  const action = chrome.action ?? chrome.browserAction;
  if (action?.setBadgeText == null) {
    return;
  }
  try {
    finishPromise(
      action.setBadgeText({ text }, () => {
        consumeRuntimeLastError();
      }),
    );
    if (!text) {
      return;
    }
    finishPromise(
      action.setBadgeBackgroundColor({ color: TERRACOTTA }, () => {
        consumeRuntimeLastError();
      }),
    );
    const paintText = (
      action as {
        setBadgeTextColor?: (details: { color: string }, callback?: () => void) => unknown;
      }
    ).setBadgeTextColor;
    if (paintText) {
      finishPromise(
        paintText.call(action, { color: CREAM }, () => {
          consumeRuntimeLastError();
        }),
      );
    }
  } catch {
    consumeRuntimeLastError();
  }
}

function publishBadge(text: string): void {
  badgeVisible$.next(text.length > 0);
  applyUpdateBadge(text);
}

function syncBadge(state: StoredExtensionUpdate, now: number, browser: BrowserKind): void {
  const notice = noticeFor(state, AUTHENTICATOR_RELEASE_VERSION, now, browser);
  publishBadge(notice ? "新" : "");
}

/** Keeps the toolbar badge after the shared badge service redraws it for a tab. */
export function watchExtensionUpdateBadge(
  setState: (name: string, stateFunction: BadgeStateFunction) => void,
): void {
  setState("zh-authenticator-update", () =>
    badgeVisible$.pipe(
      map((visible) =>
        visible
          ? {
              priority: BadgeStatePriority.High,
              state: { text: "新", backgroundColor: TERRACOTTA },
            }
          : undefined,
      ),
    ),
  );
}

export async function checkForExtensionUpdate(deps: UpdateDeps = {}): Promise<UpdateCheckResult> {
  const now = deps.now ?? Date.now();
  const currentVersion = deps.currentVersion ?? AUTHENTICATOR_RELEASE_VERSION;
  const browser = deps.browser ?? detectBrowserKind(navigator.userAgent);
  const readState = deps.readState ?? readUpdateState;
  const writeState = deps.writeState ?? writeUpdateState;
  const setBadge = deps.setBadge ?? publishBadge;
  const previous = await readState();
  const cached = cachedUpdateResult(previous, currentVersion, now, browser, deps);

  // Chrome may fire a daily alarm a little early. A one-minute window still checks once a day.
  if (cached != null) {
    setBadge(cached.noticeVersion ? "新" : "");
    return cached;
  }

  try {
    const payload = await readReleasePages(deps.fetchImpl ?? fetch, deps.force === true, now);
    const release = selectLatestRelease(payload);
    const next: StoredExtensionUpdate = {
      ...previous,
      checkedAt: now,
      attemptedAt: now,
      release,
    };
    await writeState(next);
    const notice = noticeFor(next, currentVersion, now, browser);
    setBadge(notice ? "新" : "");
    return {
      ok: true,
      statusText: notice
        ? `发现新版本 ${notice.version}。解压覆盖到同一文件夹并点刷新。`
        : `已是最新版本 ${currentVersion}`,
      noticeVersion: notice?.version ?? null,
      notice,
      failure: null,
    };
  } catch (error) {
    try {
      await writeState({ ...previous, attemptedAt: now });
    } catch {
      // A failed check stays silent. The next visit retries after the short cache.
    }
    const failure = error instanceof UpdateRequestError ? error.reason : "network";
    return {
      ok: false,
      statusText:
        failure === "rate-limit"
          ? "检查失败，请求过于频繁，请稍后再试"
          : "检查失败，请检查网络后再试",
      noticeVersion: null,
      notice: null,
      failure,
    };
  }
}

/**
 * GitHub lists releases by publish time, and a republished older tag can come
 * first. Read every page, then let selectLatestRelease pick the highest semver.
 * `cache: "no-store"` skips the HTTP cache. A manual check also changes the URL.
 */
async function readReleasePages(
  fetchImpl: typeof fetch,
  bustCache: boolean,
  now: number,
): Promise<unknown[]> {
  const collected: unknown[] = [];
  let next: string | null = `${RELEASES_URL}?per_page=100${bustCache ? `&t=${now}` : ""}`;
  for (let page = 0; page < 10 && next != null; page += 1) {
    const response = await fetchImpl(next, {
      cache: "no-store",
      headers: {
        Accept: "application/vnd.github+json",
        "Cache-Control": "no-cache",
        Pragma: "no-cache",
      },
    });
    const status = responseStatus(response);
    if (status === 403 || status === 429) {
      throw new UpdateRequestError("rate-limit");
    }
    if (!response.ok) {
      throw new UpdateRequestError("network");
    }
    const body: unknown = await response.json();
    if (!Array.isArray(body)) {
      throw new UpdateRequestError("network");
    }
    collected.push(...body);
    next = nextReleaseUrl(response);
  }
  return collected;
}

function responseStatus(response: { ok: boolean; status?: number }): number {
  if (typeof response.status === "number") {
    return response.status;
  }
  return response.ok ? 200 : 0;
}

function nextReleaseUrl(response: {
  headers?: { get?: (name: string) => string | null };
}): string | null {
  const headers = response.headers;
  if (headers == null || typeof headers.get !== "function") {
    return null;
  }
  const link = headers.get("link") ?? headers.get("Link");
  if (link == null) {
    return null;
  }
  const match = /<([^>]+)>;\s*rel="next"/.exec(link);
  if (match == null) {
    return null;
  }
  try {
    const url = new URL(match[1]);
    if (url.hostname !== "api.github.com") {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}

function cachedUpdateResult(
  previous: StoredExtensionUpdate,
  currentVersion: string,
  now: number,
  browser: BrowserKind,
  deps: UpdateDeps,
): UpdateCheckResult | null {
  if (deps.force) {
    return null;
  }
  const maxAge = deps.maxAgeMs ?? UPDATE_CHECK_INTERVAL_MS - MINUTE_MS;
  const stamp =
    deps.maxAgeMs != null ? previous.attemptedAt || previous.checkedAt : previous.checkedAt;
  if (stamp <= 0 || now - stamp >= maxAge) {
    return null;
  }
  const notice = noticeFor(previous, currentVersion, now, browser);
  return {
    ok: true,
    statusText: notice
      ? `发现新版本 ${notice.version}。解压覆盖到同一文件夹并点刷新。`
      : `已是最新版本 ${currentVersion}`,
    noticeVersion: notice?.version ?? null,
    notice,
    failure: null,
  };
}

/** Saves this browser's zip. Opens the asset URL when downloads are unavailable. */
export async function downloadExtensionUpdate(url: string): Promise<boolean> {
  if (await startBrowserDownload(url)) {
    return true;
  }
  try {
    await BrowserApi.createNewTab(url);
    return true;
  } catch {
    return false;
  }
}

function startBrowserDownload(url: string): Promise<boolean> {
  const downloads = typeof chrome === "undefined" ? undefined : chrome.downloads;
  if (downloads == null || typeof downloads.download !== "function") {
    return Promise.resolve(false);
  }
  const filename = zipName(url);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) {
        return;
      }
      settled = true;
      resolve(ok);
    };
    let pending: unknown;
    try {
      pending = downloads.download(
        filename == null ? { url, saveAs: false } : { url, filename, saveAs: false },
        (downloadId) => {
          if (isThenable(pending)) {
            return;
          }
          finish(consumeRuntimeLastError() == null && downloadId != null);
        },
      );
      if (isThenable(pending)) {
        void pending.then(
          (downloadId) => finish(downloadId != null),
          () => finish(false),
        );
      }
    } catch {
      finish(false);
    }
  });
}

function zipName(url: string): string | undefined {
  try {
    const name = new URL(url).pathname.split("/").pop() ?? "";
    if (name.endsWith(".zip") && !name.includes("..")) {
      return name;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export async function snoozeExtensionUpdate(now = Date.now()): Promise<void> {
  const state = await readUpdateState();
  const next = { ...state, snoozedUntil: endOfLocalDay(now) };
  await writeUpdateState(next);
  syncBadge(next, now, detectBrowserKind(navigator.userAgent));
}

export async function ignoreExtensionUpdate(): Promise<void> {
  const state = await readUpdateState();
  const next: StoredExtensionUpdate = {
    ...state,
    ignoredVersion: state.release?.version ?? null,
    snoozedUntil: null,
  };
  await writeUpdateState(next);
  publishBadge("");
}

export function startExtensionUpdateChecker(): void {
  const browser = detectBrowserKind(navigator.userAgent);
  try {
    BrowserApi.addListener(chrome.alarms.onAlarm, (alarm) => {
      if (alarm.name !== UPDATE_CHECK_ALARM) {
        return;
      }
      void checkForExtensionUpdate();
    });
    BrowserApi.addListener(chrome.storage.onChanged, (changes, area) => {
      if (area !== "local" || changes[UPDATE_STORAGE_KEY] == null) {
        return;
      }
      const state = normalizeStoredUpdate(changes[UPDATE_STORAGE_KEY].newValue);
      syncBadge(state, Date.now(), browser);
    });
    const periodInMinutes = UPDATE_CHECK_INTERVAL_MS / MINUTE_MS;
    const pending = chrome.alarms.get(UPDATE_CHECK_ALARM, (alarm) => {
      consumeRuntimeLastError();
      if (alarm != null && alarm.periodInMinutes === periodInMinutes) {
        return;
      }
      finishPromise(
        chrome.alarms.create(UPDATE_CHECK_ALARM, { periodInMinutes }, () => {
          consumeRuntimeLastError();
        }),
      );
    });
    finishPromise(pending);
  } catch {
    consumeRuntimeLastError();
  }

  void checkForExtensionUpdate();
}
