import { consumeRuntimeLastError, postToRuntimePort } from "../browser/runtime-channel";

import { APPLIED_UPDATE_KEY, HELPER_HOST_NAME, type BrowserKind } from "./extension-update";

export type HelperState = "ready" | "missing" | "needs-path";

export type NativePort = {
  postMessage: (message: unknown) => void;
  disconnect: () => void;
  onMessage: { addListener: (listener: (message: unknown) => void) => void };
  onDisconnect: { addListener: (listener: () => void) => void };
};

export type HelperUpdateResult =
  | { ok: true; version: string }
  | { ok: false; code: string; rolledBack: boolean };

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

/** Asks the helper whether it knows this extension's folder. Never throws. */
export function probeHelper(connect: () => NativePort = defaultConnect, timeoutMs = 3000): Promise<HelperState> {
  return new Promise((resolve) => {
    let port: NativePort;
    try {
      port = connect();
    } catch {
      resolve("missing");
      return;
    }
    let settled = false;
    const finish = (state: HelperState) => {
      if (settled) {
        return;
      }
      settled = true;
      try {
        port.disconnect();
      } catch {
        consumeRuntimeLastError();
      }
      resolve(state);
    };
    try {
      port.onDisconnect.addListener(() => {
        const message = consumeRuntimeLastError();
        finish(hostMissing(message) ? "missing" : "missing");
      });
      port.onMessage.addListener((raw) => {
        const message = raw as HelperMessage;
        if (message?.ready === true) {
          finish("ready");
          return;
        }
        finish(message?.code === "missing-path" ? "needs-path" : "missing");
      });
      if (!postToRuntimePort(port as chrome.runtime.Port, { command: "status" })) {
        finish("missing");
        return;
      }
    } catch {
      consumeRuntimeLastError();
      finish("missing");
      return;
    }
    setTimeout(() => finish("missing"), timeoutMs);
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
        const message = consumeRuntimeLastError();
        finish({
          ok: false,
          code: hostMissing(message) ? "missing" : "failed",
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
      if (!postToRuntimePort(port as chrome.runtime.Port, { command: "update", version, browser })) {
        finish({ ok: false, code: "missing", rolledBack: false });
        return;
      }
    } catch {
      consumeRuntimeLastError();
      finish({ ok: false, code: "missing", rolledBack: false });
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
        void pending.then(() => finish(), () => finish());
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
        void pending.then(() => finish(), () => finish());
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
