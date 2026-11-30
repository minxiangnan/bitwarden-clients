import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  BrowserContext,
  ConsoleMessage,
  Page,
  chromium,
  test as base,
  expect,
} from "@playwright/test";

const EXTENSION = process.env.ZH_E2E_EXTENSION ?? "/tmp/zh-1325-chrome";
const PROFILE = process.env.ZH_E2E_PROFILE ?? "/tmp/zh-e2e-chrome-profile";
export const SERVER = process.env.ZH_E2E_SERVER ?? "http://127.0.0.1:8225";
export const EMAIL = process.env.ZH_E2E_EMAIL ?? "e2e@example.com";
export const PASSWORD = process.env.ZH_E2E_PASSWORD ?? "ZhE2e-vault-235!";

export type ConsoleSink = { errors: string[]; pageErrors: string[] };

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
  page.on("pageerror", (error) => sink.pageErrors.push(error.message));
  page.on("console", (message: ConsoleMessage) => {
    if (message.type() !== "error") {
      return;
    }
    const text = message.text();
    if (/Failed to load resource|net::ERR_|favicon|Missing Key for Id: User/i.test(text)) {
      return;
    }
    sink.errors.push(text);
  });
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
    async ({}, use) => {
      const context = await chromium.launchPersistentContext(PROFILE, {
        headless: false,
        args: [
          `--disable-extensions-except=${EXTENSION}`,
          `--load-extension=${EXTENSION}`,
          "--disable-features=DisableLoadExtensionCommandLineSwitch",
          "--disable-dev-shm-usage",
        ],
      });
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
