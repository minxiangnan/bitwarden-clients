import { consumeRuntimeLastError, postToRuntimePort } from "../browser/runtime-channel";

import { APPLIED_UPDATE_KEY, HELPER_HOST_NAME, type BrowserKind } from "./extension-update";

export type HelperStatus = "ready" | "missing" | "needs-path" | "unreachable";

export type HelperState = HelperStatus;

export type HelperProbe = {
  status: HelperStatus;
  detail: string;
};

export type NativePort = {
  postMessage: (message: unknown) => void;
  disconnect: () => void;
  onMessage: { addListener: (listener: (message: unknown) => void) => void };
  onDisconnect: { addListener: (listener: () => void) => void };
};

export type HelperUpdateResult =
  { ok: true; version: string } | { ok: false; code: string; rolledBack: boolean };

type HelperMessage = {
  ok?: boolean;
  ready?: boolean;
  phase?: string;
  updated?: boolean;
  version?: string;
  code?: string;
  rolledBack?: boolean;
};

const MISSING_HOST = /not found|forbidden|access to the specified native messaging host/i;

const HELPER_DETAIL_TEXT: Record<string, string> = {
  "Error when communicating with the native messaging host.":
    "小助手已经启动，但协议没有对上。请重新运行安装脚本。",
  "Native host has exited.": "小助手启动后立刻退出了。请重新运行安装脚本。",
  "Specified native messaging host not found.": "",
  "Access to the specified native messaging host is forbidden.": "浏览器不允许这个扩展连接小助手。",
  timeout: "连接小助手超时。",
  disconnected: "和小助手的连接断了。",
  "missing-path": "",
  missing: "",
  checksum: "安装包校验没有通过。",
  download: "没有下载到安装包。",
  "bad-version": "版本号不对。",
  "bad-command": "小助手不认识这条命令。",
  failed: "",
  "rolled-back": "",
};

/** Chinese sentence for a helper or Chrome error. Raw English stays off the screen. */
export function describeHelperDetail(detail: string): string {
  const trimmed = detail.trim();
  if (trimmed === "") {
    return "";
  }
  const known = HELPER_DETAIL_TEXT[trimmed];
  if (known !== undefined) {
    return known;
  }
  if (isAscii(trimmed)) {
    return "连接小助手时出错。请重新运行安装脚本。";
  }
  return trimmed;
}

function isAscii(value: string): boolean {
  for (let index = 0; index < value.length; index++) {
    if (value.charCodeAt(index) > 127) {
      return false;
    }
  }
  return true;
}

function isThenable(value: unknown): value is Promise<unknown> {
  return value != null && typeof (value as { then?: unknown }).then === "function";
}

function defaultConnect(): NativePort {
  const connectNative = (
    chrome.runtime as typeof chrome.runtime & {
      connectNative?: (host: string) => chrome.runtime.Port;
    }
  ).connectNative;
  if (typeof connectNative !== "function") {
    throw new Error("missing");
  }
  return connectNative(HELPER_HOST_NAME);
}

function hostMissing(message: string | undefined): boolean {
  return message == null || message === "" || MISSING_HOST.test(message);
}

function probeFrom(status: HelperStatus, detail = ""): HelperProbe {
  return { status, detail };
}

/** Asks the helper whether it knows this extension's folder. Never throws. */
export function probeHelper(
  connect: () => NativePort = defaultConnect,
  timeoutMs = 3000,
): Promise<HelperProbe> {
  return new Promise((resolve) => {
    let port: NativePort;
    try {
      port = connect();
    } catch (error) {
      const detail = error instanceof Error ? error.message : "";
      resolve(probeFrom(hostMissing(detail) ? "missing" : "unreachable", detail));
      return;
    }
    let settled = false;
    const finish = (result: HelperProbe) => {
      if (settled) {
        return;
      }
      settled = true;
      try {
        port.disconnect();
      } catch {
        consumeRuntimeLastError();
      }
      resolve(result);
    };
    try {
      port.onDisconnect.addListener(() => {
        const message = consumeRuntimeLastError() ?? "";
        if (hostMissing(message) && message !== "") {
          finish(probeFrom("missing", message));
          return;
        }
        finish(probeFrom("unreachable", message === "" ? "disconnected" : message));
      });
      port.onMessage.addListener((raw) => {
        const message = raw as HelperMessage;
        if (message?.ready === true) {
          finish(probeFrom("ready"));
          return;
        }
        if (message?.code === "missing-path") {
          finish(probeFrom("needs-path", message.code));
          return;
        }
        finish(probeFrom("unreachable", message?.code ?? "bad-status"));
      });
      if (!postToRuntimePort(port as chrome.runtime.Port, { command: "status" })) {
        const message = consumeRuntimeLastError() ?? "";
        finish(
          probeFrom(hostMissing(message) && message !== "" ? "missing" : "unreachable", message),
        );
        return;
      }
    } catch (error) {
      const message = consumeRuntimeLastError() ?? "";
      const detail = message || (error instanceof Error ? error.message : "");
      finish(probeFrom(hostMissing(detail) && detail !== "" ? "missing" : "unreachable", detail));
      return;
    }
    setTimeout(() => finish(probeFrom("unreachable", "timeout")), timeoutMs);
  });
}

/** Downloads, checks, and swaps the recorded folder. The caller reloads after ok. */
export function requestHelperUpdate(
  version: string,
  browser: BrowserKind,
  connect: () => NativePort = defaultConnect,
  timeoutMs = 180000,
): Promise<HelperUpdateResult> {
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    return Promise.resolve({ ok: false, code: "bad-version", rolledBack: false });
  }
  return new Promise((resolve) => {
    let port: NativePort;
    try {
      port = connect();
    } catch {
      resolve({ ok: false, code: "missing", rolledBack: false });
      return;
    }
    let settled = false;
    const finish = (result: HelperUpdateResult) => {
      if (settled) {
        return;
      }
      settled = true;
      try {
        port.disconnect();
      } catch {
        consumeRuntimeLastError();
      }
      resolve(result);
    };
    try {
      port.onDisconnect.addListener(() => {
        const message = consumeRuntimeLastError() ?? "";
        finish({
          ok: false,
          code: hostMissing(message) && message !== "" ? "missing" : message || "disconnected",
          rolledBack: false,
        });
      });
      port.onMessage.addListener((raw) => {
        const message = raw as HelperMessage;
        if (message?.updated === true && typeof message.version === "string") {
          finish({ ok: true, version: message.version });
          return;
        }
        if (message?.ok === false) {
          finish({
            ok: false,
            code: message.code ?? "failed",
            rolledBack: message.rolledBack === true,
          });
        }
      });
      if (
        !postToRuntimePort(port as chrome.runtime.Port, { command: "update", version, browser })
      ) {
        const message = consumeRuntimeLastError() ?? "";
        finish({
          ok: false,
          code: hostMissing(message) && message !== "" ? "missing" : message || "failed",
          rolledBack: false,
        });
        return;
      }
    } catch (error) {
      const message = consumeRuntimeLastError() ?? "";
      const detail = message || (error instanceof Error ? error.message : "failed");
      finish({
        ok: false,
        code: hostMissing(detail) && detail !== "" ? "missing" : detail,
        rolledBack: false,
      });
      return;
    }
    setTimeout(() => finish({ ok: false, code: "timeout", rolledBack: false }), timeoutMs);
  });
}

function storageArea(): chrome.storage.StorageArea | null {
  const area = chrome.storage?.local;
  if (area == null || typeof area.get !== "function") {
    return null;
  }
  return area;
}

function storageSet(items: Record<string, unknown>): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };
    try {
      const area = storageArea();
      if (area == null || typeof area.set !== "function") {
        finish();
        return;
      }
      // Call the method on the storage area. A detached function throws
      // "Illegal invocation" in Chrome and the write never happens.
      const pending = area.set(items, () => {
        consumeRuntimeLastError();
        finish();
      });
      if (isThenable(pending)) {
        void pending.then(
          () => finish(),
          () => finish(),
        );
      }
    } catch {
      finish();
    }
  });
}

export function markAppliedVersion(version: string): Promise<void> {
  return storageSet({ [APPLIED_UPDATE_KEY]: version });
}

export function readAppliedVersion(): Promise<string | null> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: string | null) => {
      if (settled) {
        return;
      }
      settled = true;
      resolve(value);
    };
    try {
      const area = storageArea();
      if (area == null) {
        finish(null);
        return;
      }
      const pending = area.get(APPLIED_UPDATE_KEY, (items) => {
        consumeRuntimeLastError();
        finish(storedVersion(items));
      });
      if (isThenable(pending)) {
        void (pending as Promise<Record<string, unknown>>).then(
          (items) => {
            consumeRuntimeLastError();
            finish(storedVersion(items));
          },
          () => finish(null),
        );
      }
    } catch {
      finish(null);
    }
  });
}

export function clearAppliedVersion(): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };
    try {
      const area = storageArea();
      if (area == null || typeof area.remove !== "function") {
        finish();
        return;
      }
      const pending = area.remove(APPLIED_UPDATE_KEY, () => {
        consumeRuntimeLastError();
        finish();
      });
      if (isThenable(pending)) {
        void pending.then(
          () => finish(),
          () => finish(),
        );
      }
    } catch {
      finish();
    }
  });
}

function storedVersion(items: Record<string, unknown> | undefined): string | null {
  const value = items?.[APPLIED_UPDATE_KEY];
  return typeof value === "string" ? value : null;
}

const ANNOUNCED_UPDATE_KEY = "zhAuthenticatorAnnouncedUpdate";

async function readHelperMarker(): Promise<string | null> {
  try {
    const runtime = chrome.runtime as typeof chrome.runtime & {
      getURL?: (path: string) => string;
    };
    if (typeof runtime?.getURL !== "function" || typeof fetch !== "function") {
      return null;
    }
    const response = await fetch(runtime.getURL("zh-applied.json"));
    if (!response.ok) {
      return null;
    }
    const body = (await response.json()) as { version?: unknown };
    return typeof body.version === "string" ? body.version : null;
  } catch {
    return null;
  }
}

/** Returns the version to announce once. The helper also leaves zh-applied.json. */
export async function consumeAppliedUpdate(current: string): Promise<string | null> {
  const area = storageArea();
  const announced = await readStorageValue(area, ANNOUNCED_UPDATE_KEY);
  if (announced === current) {
    return null;
  }
  const stored = await readAppliedVersion();
  const marked = stored === current ? null : await readHelperMarker();
  const version = stored === current ? stored : marked === current ? marked : null;
  if (stored != null) {
    await clearAppliedVersion();
  }
  if (version == null) {
    return null;
  }
  if (area != null && typeof area.set === "function") {
    try {
      area.set({ [ANNOUNCED_UPDATE_KEY]: version }, () => {
        consumeRuntimeLastError();
      });
    } catch {
      consumeRuntimeLastError();
    }
  }
  return version;
}

function readStorageValue(
  area: chrome.storage.StorageArea | null,
  key: string,
): Promise<string | null> {
  return new Promise((resolve) => {
    if (area == null) {
      resolve(null);
      return;
    }
    let settled = false;
    const finish = (value: string | null) => {
      if (!settled) {
        settled = true;
        resolve(value);
      }
    };
    try {
      const pending = area.get(key, (items) => {
        consumeRuntimeLastError();
        const value = items?.[key];
        finish(typeof value === "string" ? value : null);
      });
      if (isThenable(pending)) {
        void (pending as Promise<Record<string, unknown>>).then(
          (items) => {
            consumeRuntimeLastError();
            const value = items?.[key];
            finish(typeof value === "string" ? value : null);
          },
          () => finish(null),
        );
      }
    } catch {
      finish(null);
    }
  });
}
