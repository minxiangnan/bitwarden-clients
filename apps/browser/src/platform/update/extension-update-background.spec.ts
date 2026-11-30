import { BrowserApi } from "../browser/browser-api";
import { consumeRuntimeLastError } from "../browser/runtime-channel";

import {
  UPDATE_CHECK_INTERVAL_MS,
  UPDATE_STORAGE_KEY,
  type StoredExtensionUpdate,
} from "./extension-update";
import {
  checkForExtensionUpdate,
  downloadExtensionUpdate,
  readUpdateState,
  watchUpdateNotice,
} from "./extension-update-background";

describe("extension update background", () => {
  const releasePayload = [
    {
      tag_name: "v-zh-authenticator-android-3.0.0",
      draft: false,
      prerelease: false,
      body: "android",
      assets: [] as { name?: string; browser_download_url?: string }[],
    },
    {
      tag_name: "v-zh-authenticator-1.2.0",
      draft: false,
      prerelease: false,
      body: "修复保存提示",
      html_url:
        "https://github.com/minxiangnan/bitwarden-clients/releases/tag/v-zh-authenticator-1.2.0",
      assets: [
        {
          name: "zh-authenticator-chrome-1.2.0.zip",
          browser_download_url: "https://example.test/chrome.zip",
        },
      ],
    },
  ];

  it("stores the latest stable release and asks for a badge", async () => {
    const written: StoredExtensionUpdate[] = [];
    const badges: string[] = [];

    const result = await checkForExtensionUpdate({
      force: true,
      now: 5_000,
      currentVersion: "1.1.9",
      browser: "chrome",
      fetchImpl: jest.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(releasePayload),
      }) as unknown as typeof fetch,
      readState: async () => ({
        checkedAt: 0,
        attemptedAt: 0,
        release: null,
        snoozedUntil: null,
        ignoredVersion: null,
      }),
      writeState: async (state) => {
        written.push(state);
      },
      setBadge: (text) => badges.push(text),
    });

    expect(result).toEqual({
      ok: true,
      statusText: "发现新版本 1.2.0。解压覆盖到同一文件夹并点刷新。",
      noticeVersion: "1.2.0",
      notice: expect.objectContaining({ version: "1.2.0" }),
      failure: null,
    });
    expect(written[0]?.release?.version).toBe("1.2.0");
    expect(badges).toEqual(["新"]);
  });

  it("does not fetch again inside the six hour window unless the user asks", async () => {
    const fetchImpl = jest.fn();
    const now = UPDATE_CHECK_INTERVAL_MS * 2;

    const result = await checkForExtensionUpdate({
      now,
      currentVersion: "1.1.9",
      browser: "chrome",
      fetchImpl: fetchImpl as unknown as typeof fetch,
      readState: async () => ({
        checkedAt: now - 60_000,
        attemptedAt: now - 60_000,
        release: null,
        snoozedUntil: null,
        ignoredVersion: null,
      }),
      writeState: async () => undefined,
      setBadge: () => undefined,
    });

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(result.statusText).toBe("已是最新版本 1.1.9");
  });

  it("waits for the storage callback when the returned promise is empty", async () => {
    (chrome.storage.local.get as jest.Mock).mockImplementation(
      (_key: string, callback: (items: Record<string, unknown>) => void) => {
        setTimeout(() => {
          callback({ [UPDATE_STORAGE_KEY]: { checkedAt: 7, release: null } });
        }, 0);
        return Promise.resolve(undefined);
      },
    );

    const state = await readUpdateState();

    expect(state.checkedAt).toBe(7);
  });

  it("reads lastError when storage returns through a callback", async () => {
    let reads = 0;
    Object.defineProperty(chrome.runtime, "lastError", {
      configurable: true,
      get: () => {
        reads += 1;
        return { message: "storage failed" };
      },
    });
    (chrome.storage.local.get as jest.Mock).mockImplementation(
      (_key: string, callback: (items: Record<string, unknown>) => void) => {
        callback({ [UPDATE_STORAGE_KEY]: { checkedAt: 1, release: null } });
      },
    );

    const state = await readUpdateState();

    expect(state.checkedAt).toBe(1);
    expect(reads).toBeGreaterThan(0);
    expect(consumeRuntimeLastError()).toBe("storage failed");
    delete (chrome.runtime as { lastError?: chrome.runtime.LastError }).lastError;
  });

  it("replays a stored notice to a subscriber that arrives later", async () => {
    (chrome.storage.local.get as jest.Mock).mockImplementation(
      (_key: string, callback: (items: Record<string, unknown>) => void) => {
        callback({
          [UPDATE_STORAGE_KEY]: {
            checkedAt: 1,
            snoozedUntil: null,
            ignoredVersion: null,
            release: {
              version: "9.9.9",
              tag: "v-zh-authenticator-9.9.9",
              notes: "",
              releaseUrl:
                "https://github.com/minxiangnan/bitwarden-clients/releases/tag/v-zh-authenticator-9.9.9",
              downloads: { chrome: "https://example.test/chrome.zip" },
            },
          },
        });
      },
    );

    const first: Array<string | null> = [];
    const early = watchUpdateNotice().subscribe((notice) => {
      first.push(notice?.version ?? null);
    });
    await Promise.resolve();
    expect(first.at(-1)).toBe("9.9.9");

    const later: Array<string | null> = [];
    const late = watchUpdateNotice().subscribe((notice) => {
      later.push(notice?.version ?? null);
    });
    expect(later).toEqual(["9.9.9"]);
    early.unsubscribe();
    late.unsubscribe();
  });

  it("reuses a settings check from the last few minutes", async () => {
    const fetchImpl = jest.fn();
    const now = 1_000_000;

    const result = await checkForExtensionUpdate({
      now,
      maxAgeMs: 5 * 60 * 1000,
      currentVersion: "1.2.8",
      browser: "chrome",
      fetchImpl: fetchImpl as unknown as typeof fetch,
      readState: async () => ({
        checkedAt: now - 60_000,
        attemptedAt: now - 60_000,
        release: null,
        snoozedUntil: null,
        ignoredVersion: null,
      }),
      writeState: async () => undefined,
      setBadge: () => undefined,
    });

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(result.ok).toBe(true);
    expect(result.noticeVersion).toBeNull();
  });

  it("keeps a known release when the settings check cannot reach GitHub", async () => {
    const written: StoredExtensionUpdate[] = [];

    const result = await checkForExtensionUpdate({
      now: 5_000,
      maxAgeMs: 5 * 60 * 1000,
      currentVersion: "1.2.8",
      browser: "chrome",
      fetchImpl: jest.fn().mockRejectedValue(new Error("offline")) as unknown as typeof fetch,
      readState: async () => ({
        checkedAt: 0,
        attemptedAt: 0,
        release: {
          version: "1.2.9",
          tag: "v-zh-authenticator-1.2.9",
          notes: "短说明",
          releaseUrl: "https://example.test/release",
          downloads: { chrome: "https://example.test/chrome.zip" },
        },
        snoozedUntil: null,
        ignoredVersion: null,
      }),
      writeState: async (state) => {
        written.push(state);
      },
      setBadge: () => undefined,
    });

    expect(result.ok).toBe(false);
    expect(result.failure).toBe("network");
    expect(result.statusText).not.toContain("已是最新");
    expect(written[0]?.attemptedAt).toBe(5_000);
    expect(written[0]?.checkedAt).toBe(0);
    expect(written[0]?.release?.version).toBe("1.2.9");
  });

  it("picks 1.3.13 when GitHub lists the older 1.3.9 release first", async () => {
    const calls: { url: string; cache?: RequestCache }[] = [];
    const page = (tag: string, zip = true) => ({
      tag_name: tag,
      draft: false,
      prerelease: false,
      html_url: `https://github.com/minxiangnan/bitwarden-clients/releases/tag/${tag}`,
      body: "说明",
      assets: zip
        ? [
            {
              name: `bitwarden-authenticator-${tag.split("-").pop()}-chrome.zip`,
              browser_download_url: `https://github.com/example/${tag}.zip`,
            },
          ]
        : [],
    });
    const fetchImpl = jest
      .fn()
      .mockImplementation(async (url: string, init?: { cache?: RequestCache }) => {
        calls.push({ url, cache: init?.cache });
        if (String(url).includes("page=2")) {
          return {
            ok: true,
            status: 200,
            headers: { get: (): null => null },
            json: (): Promise<ReturnType<typeof page>[]> =>
              Promise.resolve([
                page("v-zh-authenticator-1.3.12"),
                page("v-zh-authenticator-1.3.11"),
              ]),
          };
        }
        return {
          ok: true,
          status: 200,
          headers: {
            get: (name: string): string | null =>
              name.toLowerCase() === "link"
                ? '<https://api.github.com/repos/minxiangnan/bitwarden-clients/releases?per_page=100&page=2>; rel="next"'
                : null,
          },
          json: (): Promise<ReturnType<typeof page>[]> =>
            Promise.resolve([
              page("v-zh-authenticator-1.3.9"),
              page("v-zh-authenticator-1.3.13"),
              page("v-zh-authenticator-android-2.0.0"),
              { ...page("v-zh-authenticator-1.4.0", false), prerelease: true },
              { ...page("v-zh-authenticator-1.4.1", false), draft: true },
            ]),
        };
      });

    const result = await checkForExtensionUpdate({
      now: 9_000,
      force: true,
      currentVersion: "1.3.11",
      browser: "chrome",
      fetchImpl: fetchImpl as unknown as typeof fetch,
      readState: async () => ({
        checkedAt: 8_000,
        attemptedAt: 8_000,
        release: null,
        snoozedUntil: null,
        ignoredVersion: null,
      }),
      writeState: async () => undefined,
      setBadge: () => undefined,
    });

    expect(calls).toHaveLength(2);
    expect(calls[0]?.cache).toBe("no-store");
    expect(calls[0]?.url).toContain("t=9000");
    expect(result.ok).toBe(true);
    expect(result.noticeVersion).toBe("1.3.13");
    expect(result.failure).toBeNull();
  });

  it("reports a rate limit instead of claiming the installed build is current", async () => {
    const result = await checkForExtensionUpdate({
      now: 9_000,
      force: true,
      currentVersion: "1.3.11",
      browser: "chrome",
      fetchImpl: jest.fn().mockResolvedValue({
        ok: false,
        status: 403,
        json: () => Promise.resolve({ message: "API rate limit exceeded" }),
      }) as unknown as typeof fetch,
      readState: async () => ({
        checkedAt: 0,
        attemptedAt: 0,
        release: null,
        snoozedUntil: null,
        ignoredVersion: null,
      }),
      writeState: async () => undefined,
      setBadge: () => undefined,
    });

    expect(result.ok).toBe(false);
    expect(result.failure).toBe("rate-limit");
    expect(result.notice).toBeNull();
    expect(result.statusText).not.toContain("已是最新");
  });

  it("rejects a response that is not a release list", async () => {
    const result = await checkForExtensionUpdate({
      now: 9_000,
      force: true,
      currentVersion: "1.3.11",
      browser: "chrome",
      fetchImpl: jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ message: "Not Found" }),
      }) as unknown as typeof fetch,
      readState: async () => ({
        checkedAt: 0,
        attemptedAt: 0,
        release: null,
        snoozedUntil: null,
        ignoredVersion: null,
      }),
      writeState: async () => undefined,
      setBadge: () => undefined,
    });

    expect(result.ok).toBe(false);
    expect(result.failure).toBe("network");
    expect(result.statusText).not.toContain("已是最新");
  });

  it("downloads the zip for this browser", async () => {
    const download = jest.fn(
      (_options: chrome.downloads.DownloadOptions, callback: (downloadId: number) => void) => {
        callback(7);
      },
    );
    Object.assign(chrome, { downloads: { download } });
    const opened = jest.spyOn(BrowserApi, "createNewTab").mockResolvedValue({} as chrome.tabs.Tab);

    const saved = await downloadExtensionUpdate(
      "https://example.test/zh-authenticator-chrome-1.2.9.zip",
    );

    expect(saved).toBe(true);
    expect(download).toHaveBeenCalledWith(
      {
        url: "https://example.test/zh-authenticator-chrome-1.2.9.zip",
        filename: "zh-authenticator-chrome-1.2.9.zip",
        saveAs: false,
      },
      expect.any(Function),
    );
    expect(opened).not.toHaveBeenCalled();
    delete (chrome as { downloads?: unknown }).downloads;
    opened.mockRestore();
  });

  it("opens the asset when downloads are unavailable", async () => {
    delete (chrome as { downloads?: unknown }).downloads;
    const opened = jest.spyOn(BrowserApi, "createNewTab").mockResolvedValue({} as chrome.tabs.Tab);

    const saved = await downloadExtensionUpdate(
      "https://example.test/zh-authenticator-firefox-1.2.9.zip",
    );

    expect(saved).toBe(true);
    expect(opened).toHaveBeenCalledWith("https://example.test/zh-authenticator-firefox-1.2.9.zip");
    opened.mockRestore();
  });
});
