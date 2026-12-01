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
      const set = chrome.storage?.local?.set;
      if (typeof set !== "function") {
        finish();
        return;
      }
      const pending = set(items, () => {
        consumeRuntimeLastError();
        finish();
      });
      if (isThenable(pending)) {
        void pending.then(() => finish(), () => finish());
      } else if (set.length < 2) {
        finish();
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
      const get = chrome.storage?.local?.get;
      if (typeof get !== "function") {
        finish(null);
        return;
      }
      const pending = get(APPLIED_UPDATE_KEY, (items) => {
        consumeRuntimeLastError();
        const value = items?.[APPLIED_UPDATE_KEY];
        finish(typeof value === "string" ? value : null);
      });
      if (isThenable(pending)) {
        void (pending as Promise<Record<string, unknown>>).then(
          (items) => {
            consumeRuntimeLastError();
            const value = items?.[APPLIED_UPDATE_KEY];
            finish(typeof value === "string" ? value : null);
          },
          () => finish(null),
        );
      } else if (get.length < 2) {
        finish(null);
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
      const remove = chrome.storage?.local?.remove;
      if (typeof remove !== "function") {
        finish();
        return;
      }
      const pending = remove(APPLIED_UPDATE_KEY, () => {
        consumeRuntimeLastError();
        finish();
      });
      if (isThenable(pending)) {
        void pending.then(() => finish(), () => finish());
      } else if (remove.length < 2) {
        finish();
      }
    } catch {
      finish();
    }
  });
}

/** Returns the version to announce, and clears the flag either way. */
export async function consumeAppliedUpdate(current: string): Promise<string | null> {
  const stored = await readAppliedVersion();
  if (stored == null) {
    return null;
  }
  await clearAppliedVersion();
  return stored === current ? stored : null;
}
