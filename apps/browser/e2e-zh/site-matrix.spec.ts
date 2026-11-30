import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { test } from "./extension";

/**
 * Local stand-ins for the login-page matrix shapes (generic password form,
 * Chinese labels, password-only, nested iframe). Live sites are not opened:
 * their own console noise is not this extension's Errors panel, and the
 * content script still runs on these documents the same way.
 */
function form(userLabel: string, passLabel: string): string {
  const user = userLabel
    ? `<label>${userLabel}<input name="user" type="text" autocomplete="username"></label>`
    : "";
  return `<!doctype html><html><head><meta charset="utf-8"><title>${passLabel}</title></head><body><form>${user}<label>${passLabel}<input name="pass" type="password" autocomplete="current-password"></label><button type="submit">登录</button></form></body></html>`;
}

const pages: Record<string, string> = {
  "/generic": form("Username", "Password"),
  "/chinese": form("账号", "密码"),
  "/password-only": form("", "Password"),
  "/iframe": `<!doctype html><html><body><iframe src="/generic" width="400" height="200"></iframe></body></html>`,
};

let server: Server;
let origin = "";

test.beforeAll(async () => {
  server = createServer((request, response) => {
    const path = request.url?.split("?")[0] ?? "/generic";
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(pages[path] ?? pages["/generic"]);
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address() as AddressInfo;
  origin = `http://127.0.0.1:${address.port}`;
});

test.afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
  });
});

for (const path of Object.keys(pages)) {
  test(`site matrix ${path} loads with the extension`, async ({ extensionContext }) => {
    const page = await extensionContext.newPage();
    await page.goto(`${origin}${path}`, { waitUntil: "load" });
    const root = path === "/iframe" ? page.frameLocator("iframe") : page;
    await root.locator("input[type=password]").first().waitFor({ state: "attached" });
    await page.waitForTimeout(400);
    await page.close();
  });
}
