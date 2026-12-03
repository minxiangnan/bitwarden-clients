import {
  consumeAppliedUpdate,
  describeHelperDetail,
  probeHelper,
  requestHelperUpdate,
  type NativePort,
} from "./extension-update-host";

class FakePort implements NativePort {
  readonly sent: unknown[] = [];
  private readonly onMessageListeners: Array<(message: unknown) => void> = [];
  private readonly onDisconnectListeners: Array<() => void> = [];

  postMessage(message: unknown): void {
    this.sent.push(message);
  }

  disconnect(): void {
    this.drop();
  }

  onMessage = {
    addListener: (listener: (message: unknown) => void) => {
      this.onMessageListeners.push(listener);
    },
  };

  onDisconnect = {
    addListener: (listener: () => void) => {
      this.onDisconnectListeners.push(listener);
    },
  };

  emit(message: unknown): void {
    this.onMessageListeners.forEach((listener) => listener(message));
  }

  drop(): void {
    this.onDisconnectListeners.forEach((listener) => listener());
  }
}

describe("helper detail copy", () => {
  it("turns Chrome's native host errors into Chinese", () => {
    expect(
      describeHelperDetail("Error when communicating with the native messaging host."),
    ).toBe("小助手已经启动，但协议没有对上。请重新运行安装脚本。");
    expect(describeHelperDetail("Native host has exited.")).toBe(
      "小助手启动后立刻退出了。请重新运行安装脚本。",
    );
    expect(describeHelperDetail("timeout")).toBe("连接小助手超时。");
    expect(describeHelperDetail("checksum")).toBe("安装包校验没有通过。");
    expect(describeHelperDetail("Specified native messaging host not found.")).toBe("");
    expect(describeHelperDetail("")).toBe("");
    expect(describeHelperDetail("something unexpected")).toBe(
      "连接小助手时出错。请重新运行安装脚本。",
    );
    expect(describeHelperDetail("已经是中文。")).toBe("已经是中文。");
  });
});

describe("extension update helper", () => {
  afterEach(() => {
    (chrome.runtime as { lastError?: { message: string } }).lastError = undefined;
    (chrome.storage.local.get as jest.Mock).mockReset();
    (chrome.storage.local.remove as jest.Mock).mockReset();
  });

  it("treats a missing host as guidance, not a thrown error", async () => {
    await expect(
      probeHelper(() => {
        throw new Error("Specified native messaging host not found.");
      }),
    ).resolves.toEqual({
      status: "missing",
      detail: "Specified native messaging host not found.",
    });

    const port = new FakePort();
    const pending = probeHelper(() => port, 50);
    (chrome.runtime as { lastError?: { message: string } }).lastError = {
      message: "Specified native messaging host not found.",
    };
    port.drop();
    await expect(pending).resolves.toEqual({
      status: "missing",
      detail: "Specified native messaging host not found.",
    });
  });

  it("keeps a host that exited distinct from one that was never installed", async () => {
    const port = new FakePort();
    const pending = probeHelper(() => port, 50);
    (chrome.runtime as { lastError?: { message: string } }).lastError = {
      message: "Native host has exited.",
    };
    port.drop();
    await expect(pending).resolves.toEqual({
      status: "unreachable",
      detail: "Native host has exited.",
    });
  });

  it("reports when the helper is connected or still needs a folder", async () => {
    const ready = new FakePort();
    const readyResult = probeHelper(() => ready, 50);
    ready.emit({ ok: true, ready: true });
    await expect(readyResult).resolves.toEqual({ status: "ready", detail: "" });

    const path = new FakePort();
    const pathResult = probeHelper(() => path, 50);
    path.emit({ ok: false, code: "missing-path" });
    await expect(pathResult).resolves.toEqual({ status: "needs-path", detail: "missing-path" });
  });

  it("asks the helper to install one version and ignores the disconnect after success", async () => {
    const port = new FakePort();
    const pending = requestHelperUpdate("1.3.31", "chrome", () => port, 50);
    expect(port.sent).toEqual([{ command: "update", version: "1.3.31", browser: "chrome" }]);
    port.emit({ ok: true, phase: "downloading" });
    port.emit({ ok: true, updated: true, version: "1.3.31" });
    await expect(pending).resolves.toEqual({ ok: true, version: "1.3.31" });
  });

  it("keeps the host's lastError when an update disconnects", async () => {
    const port = new FakePort();
    const pending = requestHelperUpdate("1.3.31", "chrome", () => port, 50);
    (chrome.runtime as { lastError?: { message: string } }).lastError = {
      message: "Native host has exited.",
    };
    port.drop();
    await expect(pending).resolves.toEqual({
      ok: false,
      code: "Native host has exited.",
      rolledBack: false,
    });
  });

  it("keeps a checksum failure as a rollback instead of throwing", async () => {
    const port = new FakePort();
    const pending = requestHelperUpdate("1.3.31", "edge", () => port, 50);
    port.emit({ ok: false, code: "checksum", rolledBack: true });
    await expect(pending).resolves.toEqual({
      ok: false,
      code: "checksum",
      rolledBack: true,
    });
  });

  it("refuses a version that is not three numbers", async () => {
    const port = new FakePort();
    await expect(requestHelperUpdate("1.3.31/../evil", "chrome", () => port, 50)).resolves.toEqual({
      ok: false,
      code: "bad-version",
      rolledBack: false,
    });
    expect(port.sent).toEqual([]);
  });

  it("announces an update only when the running version matches the flag", async () => {
    const store = new Map<string, unknown>();
    (chrome.storage.local.get as jest.Mock).mockImplementation(
      (key: string, callback: (items: Record<string, unknown>) => void) => {
        callback({ [key]: store.get(key) });
      },
    );
    (chrome.storage.local.remove as jest.Mock).mockImplementation(
      (key: string, callback: () => void) => {
        store.delete(key);
        callback();
      },
    );
    store.set("zhAuthenticatorAppliedUpdate", "1.3.31");
    await expect(consumeAppliedUpdate("1.3.31")).resolves.toBe("1.3.31");
    await expect(consumeAppliedUpdate("1.3.31")).resolves.toBeNull();

    store.set("zhAuthenticatorAppliedUpdate", "1.3.30");
    await expect(consumeAppliedUpdate("1.3.31")).resolves.toBeNull();
    expect(store.has("zhAuthenticatorAppliedUpdate")).toBe(false);
  });

  it("waits for a Chrome storage callback instead of treating length 0 as empty", async () => {
    (chrome.storage.local.get as jest.Mock).mockImplementation(
      (key: string, callback: (items: Record<string, unknown>) => void) => {
        setTimeout(
          () => callback({ [key]: key === "zhAuthenticatorAppliedUpdate" ? "1.3.32" : null }),
          0,
        );
      },
    );
    (chrome.storage.local.remove as jest.Mock).mockImplementation(
      (_key: string, callback: () => void) => {
        setTimeout(() => callback(), 0);
      },
    );
    await expect(consumeAppliedUpdate("1.3.32")).resolves.toBe("1.3.32");
  });
});
