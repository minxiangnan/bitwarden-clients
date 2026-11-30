import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
  BrowserContext,
  ConsoleMessage,
  Page,
  type Worker,
  chromium,
  test as base,
  expect,
} from "@playwright/test";

const EXTENSION = process.env.ZH_E2E_EXTENSION ?? "/tmp/zh-1325-chrome";
const PROFILE = process.env.ZH_E2E_PROFILE ?? "/tmp/zh-e2e-chrome-profile";
export const SERVER = process.env.ZH_E2E_SERVER ?? "http://127.0.0.1:8225";
export const EMAIL = process.env.ZH_E2E_EMAIL ?? "e2e@example.com";
export const PASSWORD = process.env.ZH_E2E_PASSWORD ?? "ZhE2e-vault-235!";

export const ISSUE_LOG = process.env.ZH_E2E_ISSUE_LOG ?? "/tmp/zh-e2e-extension-issues.log";

export type ConsoleSink = { errors: string[]; pageErrors: string[] };

function note(sink: ConsoleSink, bucket: "errors" | "pageErrors", text: string) {
  sink[bucket].push(text);
  try {
    appendFileSync(ISSUE_LOG, text.replace(/\n/g, " ") + "\n");
  } catch {
    // The in-memory sink still fails the gate if the log file is unavailable.
  }
}

function fromExtension(pageUrl: string, scriptUrl: string): boolean {
  return (
    pageUrl.startsWith("chrome-extension://") ||
    pageUrl.startsWith("moz-extension://") ||
    scriptUrl.startsWith("chrome-extension://") ||
    scriptUrl.startsWith("moz-extension://")
  );
}

function popupPath(): string {
  const manifest = JSON.parse(readFileSync(join(EXTENSION, "manifest.json"), "utf8"));
  return manifest.action?.default_popup ?? "popup/index.html";
}

async function extensionId(context: BrowserContext): Promise<string> {
  const worker =
    context.serviceWorkers().find((item) => item.url().startsWith("chrome-extension://")) ??
    (await context.waitForEvent("serviceworker", { timeout: 30_000 }));
  return new URL(worker.url()).hostname;
}

const watched = new WeakSet<Page>();

export function watch(page: Page, sink: ConsoleSink) {
  if (watched.has(page)) {
    return;
  }
  watched.add(page);
  page.on("pageerror", (error) => {
    if (!fromExtension(page.url(), "")) {
      return;
    }
    note(sink, "pageErrors", `pageerror: ${error.message}`);
  });
  page.on("console", (message: ConsoleMessage) => {
    const level = message.type();
    if (level !== "error" && level !== "warning") {
      return;
    }
    const scriptUrl = message.location().url ?? "";
    if (!fromExtension(page.url(), scriptUrl)) {
      return;
    }
    // Chrome's network line is not an extension console.error/warn call.
    const text = message.text();
    if (/^Failed to load resource:|net::ERR_|favicon/i.test(text)) {
      return;
    }
    note(sink, "errors", `${level}: ${text}`);
  });
}

const watchedWorkers = new WeakSet<Worker>();

export function watchContext(context: BrowserContext, sink: ConsoleSink) {
  const bindWorker = (worker: Worker) => {
    if (watchedWorkers.has(worker)) {
      return;
    }
    watchedWorkers.add(worker);
    worker.on("console", (message: ConsoleMessage) => {
      const level = message.type();
      if (level !== "error" && level !== "warning") {
        return;
      }
      const text = message.text();
      if (/^Failed to load resource:|net::ERR_|favicon|browser is shutting down/i.test(text)) {
        return;
      }
      note(sink, "errors", `service-worker ${level}: ${text}`);
    });
  };
  context.serviceWorkers().forEach((worker) => bindWorker(worker));
  context.on("serviceworker", (worker) => bindWorker(worker));
  context.pages().forEach((page) => watch(page, sink));
  context.on("page", (page) => watch(page, sink));
}

type Fixtures = {
  popup: Page;
  extensionRoot: string;
};

type WorkerFixtures = {
  extensionContext: BrowserContext;
  sink: ConsoleSink;
};

export const test = base.extend<Fixtures, WorkerFixtures>({
  extensionContext: [
    async ({ sink }, use) => {
      const context = await chromium.launchPersistentContext(PROFILE, {
        headless: false,
        args: [
          `--disable-extensions-except=${EXTENSION}`,
          `--load-extension=${EXTENSION}`,
          "--disable-features=DisableLoadExtensionCommandLineSwitch",
          "--disable-dev-shm-usage",
        ],
      });
      watchContext(context, sink);
      await use(context);
      await context.close();
    },
    { scope: "worker" },
  ],
  sink: [
    async ({}, use) => {
      await use({ errors: [], pageErrors: [] });
    },
    { scope: "worker" },
  ],
  extensionRoot: async ({ extensionContext }, use) => {
    await use(`chrome-extension://${await extensionId(extensionContext)}/${popupPath()}`);
  },
  popup: async ({ extensionContext, extensionRoot, sink }, use) => {
    const page =
      extensionContext.pages().find((item) => !item.isClosed()) ??
      (await extensionContext.newPage());
    watch(page, sink);
    if (!page.url().startsWith("chrome-extension://")) {
      await page.goto(extensionRoot);
    }
    await page.setViewportSize({ width: 400, height: 700 });
    await use(page);
  },
});

export { expect };

export async function login(page: Page) {
  const vault = page.getByRole("tab", { name: /全部/ });
  const server = page.getByTestId("login-server-url");
  const unlock = page.getByRole("button", { name: "解锁" });
  const shell = page.getByRole("heading");
  await expect(vault.or(server).or(unlock).or(shell).first()).toBeVisible({ timeout: 30_000 });
  if (await unlock.isVisible()) {
    const masterPassword = page
      .getByTestId("lock-master-password-input")
      .or(page.getByTestId("login-master-password-input"));
    await masterPassword.fill(PASSWORD);
    await unlock.click();
    await expect(vault).toBeVisible({ timeout: 60_000 });
    return;
  }
  if (!(await server.isVisible())) {
    return;
  }
  await server.fill(SERVER);
  await page.getByTestId("login-email-input").fill(EMAIL);
  await page.getByTestId("login-master-password-input").fill(PASSWORD);
  await page.getByTestId("login-submit-button").click();
  await expect(page.getByRole("tab", { name: /全部/ })).toBeVisible({ timeout: 90_000 });
}

export async function openTab(page: Page, name: string) {
  await page.getByRole("link", { name }).or(page.getByRole("button", { name })).first().click();
}

export async function goVault(page: Page) {
  await page.getByRole("link", { name: "密码库" }).click();
  await expect(page.getByRole("tab", { name: /全部/ })).toBeVisible();
}
