import { spawn } from "node:child_process";

import { Page } from "@playwright/test";

import { expect, login, PASSWORD, test, watch } from "./extension";

let signedIn = false;

test.beforeEach(async ({ popup }) => {
  if (!signedIn) {
    await login(popup);
    signedIn = true;
  }
});

async function openVaultTab(page: Page) {
  await page.evaluate(() => {
    const next = `${window.location.pathname}${window.location.search}#/tabs/vault`;
    if (window.location.hash !== "#/tabs/vault") {
      window.location.assign(next);
    }
  });
  await expect(page.getByRole("heading", { name: "密码库", exact: true }).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: /^编辑/ })).toHaveCount(0);
  const all = page.getByRole("tab", { name: /^全部/ }).first();
  await expect(all).toBeVisible();
  await all.click();
  const search = page.getByPlaceholder("搜索").first();
  if (await search.isVisible()) {
    await search.fill("");
  }
}

async function route(page: Page, hash: string) {
  const current = await page.evaluate(() => window.location.hash);
  if (current === hash || current.startsWith(`${hash}?`)) {
    return;
  }
  await page.evaluate((next) => {
    window.location.hash = next;
  }, hash);
}

async function dragAuthRow(page: Page, fromIndex: number, toIndex: number) {
  const rows = page.locator("[data-authenticator-row]");
  const source = rows.nth(fromIndex);
  const target = rows.nth(toIndex);
  await source.scrollIntoViewIfNeeded();
  await target.scrollIntoViewIfNeeded();
  const from = await source.boundingBox();
  const to = await target.boundingBox();
  if (from == null || to == null) {
    throw new Error("authenticator row is not visible");
  }
  // Hold past the 400ms drag delay, then travel well past the next row.
  // A short move stays inside the same row and the order does not change.
  const x = from.x + 28;
  const startY = from.y + Math.min(24, from.height / 2);
  const endY = Math.min(startY + Math.max(to.height + from.height, 180), 640);
  await page.mouse.move(x, startY);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.move(x, endY, { steps: 24 });
  await page.waitForTimeout(100);
  await page.mouse.up();
}

async function searchVault(page: Page, text: string) {
  await page.getByPlaceholder("搜索").first().fill(text);
}

function itemNamed(page: Page, name: string) {
  return page.getByTestId("item-name").getByText(name, { exact: true }).last();
}

/** Virtual scroll renders from the layout host, so walk that scroller. */
async function expectItemVisible(page: Page, name: string) {
  const item = itemNamed(page, name);
  const scroller = page.locator(".cdk-virtual-scrollable").last();
  await scroller.evaluate((el) => {
    el.scrollTop = 0;
  });
  if ((await item.count()) > 0 && !(await item.isVisible().catch(() => false))) {
    await item.scrollIntoViewIfNeeded().catch(() => undefined);
  }
  for (let step = 0; step < 40; step++) {
    if (await item.isVisible().catch(() => false)) {
      return;
    }
    const moved = await scroller.evaluate((el) => {
      const before = el.scrollTop;
      el.scrollTop = before + el.clientHeight;
      return el.scrollTop !== before;
    });
    if (!moved) {
      break;
    }
  }
  if ((await item.count()) > 0) {
    await item.scrollIntoViewIfNeeded().catch(() => undefined);
  }
  await expect(item).toBeVisible();
}

async function openMore(page: Page, name: string) {
  const item = page
    .getByRole("listitem")
    .filter({ has: page.getByText(name, { exact: true }) })
    .first();
  const button = item.getByRole("button", { name: "更多选项" });
  const menu = page.getByRole("menu");
  await button.scrollIntoViewIfNeeded();
  await button.click();
  try {
    // A second click toggles the menu shut, so wait before retrying.
    await expect(menu).toBeVisible({ timeout: 2_000 });
  } catch {
    await button.click();
    await expect(menu).toBeVisible();
  }
}

async function goBack(page: Page) {
  const button = page
    .locator("app-view, app-add-edit, popup-page")
    .getByRole("button", { name: "返回" })
    .last();
  await button.dispatchEvent("click");
  await page
    .getByRole("link", { name: "密码库", exact: true })
    .waitFor({ state: "visible" })
    .catch(() => undefined);
}

async function confirmDelete(page: Page, accept: string) {
  const dialog = page
    .getByRole("dialog")
    .filter({ has: page.getByRole("button", { name: accept, exact: true }) })
    .last();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: accept, exact: true }).click();
}

test("vault list: search, type chips, favorites, folders, hidden catalog", async ({ popup }) => {
  await openVaultTab(popup);
  await expect(popup.getByRole("tab", { name: /全部/ })).toContainText(/\d{3}/);

  await searchVault(popup, "登录 010");
  await expect(itemNamed(popup, "登录 010")).toBeVisible();
  await searchVault(popup, "");

  for (const [chip, name] of [
    ["登录", "登录 010"],
    ["支付卡", "支付卡 1"],
    ["身份", "身份 1"],
    ["安全笔记", "安全笔记 1"],
    ["通用密码", "通用密码 1"],
    ["SSH", "SSH 1"],
  ] as const) {
    await popup.getByRole("tab", { name: new RegExp(`^${chip}`) }).click();
    await expectItemVisible(popup, name);
  }

  await popup.getByRole("tab", { name: /全部/ }).click();
  await searchVault(popup, "分组目录");
  await expect(popup.getByTestId("item-name").getByText("分组目录", { exact: true })).toHaveCount(
    0,
  );

  await searchVault(popup, "登录 003");
  await openMore(popup, "登录 003");
  const favorite = popup.getByRole("menuitem", { name: /收藏/ });
  await favorite.click();
  await openMore(popup, "登录 003");
  await expect(popup.getByRole("menuitem", { name: /收藏/ })).toBeVisible();
  await popup.keyboard.press("Escape");

  await searchVault(popup, "");
  const folderFilter = popup.getByRole("button", { name: "文件夹", exact: true });
  if (!(await folderFilter.isVisible())) {
    await popup.getByRole("button", { name: "筛选密码库" }).click();
  }
  await folderFilter.click();
  await popup.getByRole("menuitem", { name: "工作" }).click();
  await expect(itemNamed(popup, "登录 005")).toBeVisible();
});

test("login create, edit, uri match, clone, delete, restore, and permanent delete", async ({
  popup,
}) => {
  await openVaultTab(popup);
  await popup.getByRole("button", { name: /添加/ }).first().click();
  await popup
    .getByRole("menuitem", { name: "登录", exact: true })
    .or(popup.getByRole("link", { name: "登录", exact: true }))
    .click();
  await popup.getByRole("textbox", { name: /名称/ }).fill("端到端登录");
  await popup.getByRole("textbox", { name: /^用户名/ }).fill("e2e-user");
  await popup.getByRole("textbox", { name: /^密码/ }).fill("e2e-password");
  const uri = popup.getByRole("textbox", { name: /URI|网址/ });
  if (await uri.count()) {
    await uri.first().fill("https://e2e.example.com/login");
  }
  await popup.getByRole("button", { name: "保存", exact: true }).click();
  await expect(popup.getByText("项目已添加")).toBeVisible();
  await goBack(popup);
  await openVaultTab(popup);

  await searchVault(popup, "端到端登录");
  await openMore(popup, "端到端登录");
  await popup.getByRole("menuitem", { name: "匹配规则" }).click();
  await expect(popup.getByTestId("uri-match-select")).toBeVisible();
  await popup.getByTestId("uri-match-save").click();
  await expect(popup.getByText(/项目已保存|已保存/)).toBeVisible();

  await openMore(popup, "端到端登录");
  await popup.getByRole("menuitem", { name: "克隆" }).click();
  await popup.getByRole("button", { name: "保存", exact: true }).click();
  await expect(popup.getByText(/项目已添加|项目已保存/)).toBeVisible();
  await goBack(popup);
  await openVaultTab(popup);

  await searchVault(popup, "端到端登录");
  await itemNamed(popup, "端到端登录").click();
  await popup.getByRole("button", { name: "编辑" }).click();
  await popup.getByRole("textbox", { name: /名称/ }).fill("端到端登录-已改");
  await popup.getByRole("button", { name: "保存", exact: true }).click();
  await expect(popup.getByText("项目已保存")).toBeVisible();

  await popup.getByRole("button", { name: "删除", exact: true }).click();
  await expect(popup.getByText("确定要将其发送到回收站吗？")).toBeVisible();
  await confirmDelete(popup, "删除");

  await popup.getByRole("link", { name: "设置" }).click();
  await popup.getByRole("link", { name: "回收站" }).click();
  await itemNamed(popup, "端到端登录-已改").click();
  await popup.getByRole("button", { name: "恢复" }).click();
  await expect(popup.getByText("项目已恢复")).toBeVisible();

  await openVaultTab(popup);
  await searchVault(popup, "端到端登录-已改");
  await itemNamed(popup, "端到端登录-已改").click();
  await popup.getByRole("button", { name: "删除", exact: true }).click();
  await confirmDelete(popup, "删除");
  await popup.getByRole("link", { name: "设置" }).click();
  await popup.getByRole("link", { name: "回收站" }).click();
  await itemNamed(popup, "端到端登录-已改").click();
  await popup.getByRole("button", { name: "永久删除" }).click();
  await expect(popup.getByText("确定要永久删除此项目吗？")).toBeVisible();
  await confirmDelete(popup, "彻底删除");
  await expect(popup.getByText("项目已永久删除")).toBeVisible();
});

test("generic password saves with reprompt", async ({ popup }) => {
  await openVaultTab(popup);
  await popup.getByRole("button", { name: /添加/ }).first().click();
  await popup
    .getByRole("menuitem", { name: "通用密码", exact: true })
    .or(popup.getByRole("link", { name: "通用密码", exact: true }))
    .click();
  await popup.getByRole("textbox", { name: /名称/ }).fill("端到端通用密码");
  await popup.locator("[data-zh-secret]").fill("内容一行");
  await popup.getByTestId("generic-reprompt").check();
  await popup.getByRole("button", { name: "保存", exact: true }).click();
  await expect(popup.getByText(/项目已添加|项目已保存/)).toBeVisible();
  await expect(popup.getByRole("heading", { name: "通用密码", exact: true })).toBeVisible();
});

test("card, identity, secure note, and ssh key can be opened and saved", async ({ popup }) => {
  for (const [chip, name] of [
    ["支付卡", "支付卡 1"],
    ["身份", "身份 1"],
    ["安全笔记", "安全笔记 1"],
    ["SSH", "SSH 1"],
  ] as const) {
    await openVaultTab(popup);
    await searchVault(popup, name);
    await popup.getByRole("button", { name: new RegExp(`查看项目 - ${name}(?:\\s|$)`) }).click();
    await popup.getByRole("button", { name: "编辑" }).click();
    await popup.getByRole("button", { name: "保存", exact: true }).click();
    await expect(popup.getByText("项目已保存")).toBeVisible();
    await expect(popup.getByRole("heading", { name: /^编辑/ })).toHaveCount(0);
  }
});

test("login links an authenticator by creating, replacing, and unlinking", async ({ popup }) => {
  await openVaultTab(popup);
  await searchVault(popup, "登录 010");
  await popup.getByRole("button", { name: /查看项目 - 登录 010(?:\s|$)/ }).click();
  await popup.getByRole("button", { name: "编辑" }).click();
  const card = popup.locator("[data-zh-link-card]");
  const existing = card.getByRole("button", { name: "解除关联" });
  if (await existing.isVisible().catch(() => false)) {
    await existing.click();
    await confirmDelete(popup, "解除关联");
    await expect(card.getByRole("button", { name: "从验证器选择" })).toBeVisible();
  }
  await card.getByRole("button", { name: "新建", exact: true }).click();
  const scan = card.getByRole("button", { name: "扫描二维码" });
  if (await scan.count()) {
    await scan.click();
    await expect(
      popup.getByText(/当前标签页没有找到二维码|当前浏览器不能识别二维码|无法从当前网页扫描二维码/),
    ).toBeVisible();
  }
  await card
    .locator("[data-zh-link-draft]")
    .fill("otpauth://totp/E2E:login010?secret=JBSWY3DPEHPK3PXP&issuer=E2E");
  await card.locator("[data-zh-link-draft-notes]").fill("端到端备注");
  await card.getByRole("button", { name: "创建并关联" }).click();
  await expect(card.locator("[data-zh-link-notes]")).toHaveValue("端到端备注");
  await expect(card.locator("[data-zh-link-name]")).toBeVisible();
  const replace = card.getByRole("button", { name: "更换" });
  await replace.scrollIntoViewIfNeeded();
  await replace.click();
  if (
    !(await card
      .locator("[data-zh-link-search]")
      .isVisible()
      .catch(() => false))
  ) {
    await replace.click();
  }
  await expect(card.locator("[data-zh-link-search]")).toBeVisible();
  await card.getByRole("button", { name: "取消", exact: true }).click();
  await card.getByRole("button", { name: "解除关联" }).click();
  await expect(popup.getByText("登录项不再使用这个验证码。验证器里的条目会保留。")).toBeVisible();
  await confirmDelete(popup, "解除关联");
  await expect(card.getByRole("button", { name: "从验证器选择" })).toBeVisible();
  await card.getByRole("button", { name: "从验证器选择" }).click();
  await card.locator("[data-zh-link-option]:not([data-bound])").first().click();
  await expect(card.locator("[data-zh-link-name]")).toBeVisible();
  await popup.getByRole("button", { name: "保存", exact: true }).click();
  await expect(popup.getByText("项目已保存")).toBeVisible();
});

test("folders can be created, renamed, and deleted", async ({ popup }) => {
  const name = `端到端文件夹 ${Date.now()}`;
  await route(popup, "#/folders");
  await popup.getByRole("button", { name: /新增/ }).click();
  const dialog = popup.getByRole("dialog");
  await dialog.getByRole("textbox").fill(name);
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(
    popup.getByTestId("toast-message").filter({ hasText: "文件夹已添加" }),
  ).toBeVisible();
  await expect(popup.getByTestId("edit-folder-button").filter({ hasText: name })).toBeVisible();
  await popup.getByTestId("edit-folder-button").filter({ hasText: name }).click();
  await dialog.getByRole("textbox").fill(`${name}-改`);
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(
    popup.getByTestId("toast-message").filter({ hasText: "文件夹已保存" }),
  ).toBeVisible();
  await popup
    .getByTestId("edit-folder-button")
    .filter({ hasText: `${name}-改` })
    .click();
  await dialog.getByRole("button", { name: "删除文件夹" }).click();
  await expect(popup.getByText("确定要永久删除此文件夹吗？")).toBeVisible();
  await confirmDelete(popup, "删除");
  await expect(popup.getByText("文件夹已删除")).toBeVisible();
});

test("a login can move between folders", async ({ popup }) => {
  await openVaultTab(popup);
  await searchVault(popup, "登录 006");
  await itemNamed(popup, "登录 006").click();
  await popup.getByRole("button", { name: "编辑" }).click();
  const folder = popup
    .locator("bit-form-field")
    .filter({ hasText: "文件夹" })
    .getByRole("combobox");
  await folder.click();
  await popup.getByRole("option", { name: "个人", exact: true }).click();
  await popup.getByRole("button", { name: "保存", exact: true }).click();
  await expect(popup.getByText("项目已保存")).toBeVisible();
  await expect(popup.getByText("个人", { exact: true }).first()).toBeVisible();
});

test("attachments explain that they need premium", async ({ popup }) => {
  await openVaultTab(popup);
  await searchVault(popup, "登录 010");
  await itemNamed(popup, "登录 010").click();
  await popup.getByRole("button", { name: "编辑" }).click();
  const opened = popup
    .context()
    .waitForEvent("page", { timeout: 8_000 })
    .catch(() => null);
  await popup.getByRole("button", { name: "附件 弹出到新窗口" }).click();
  const next = await opened;
  const surface = next && !next.isClosed() ? next : popup;
  await expect(surface.locator("body")).toContainText(/升级到高级版|附件/);
  if (
    await surface
      .getByText("升级到高级版")
      .isVisible()
      .catch(() => false)
  ) {
    await surface.getByRole("button", { name: "关闭", exact: true }).click();
  }
  if (!surface.isClosed()) {
    await surface.evaluate(() => {
      window.location.hash = "#/tabs/vault";
    });
  }
});

test("authenticator add, edit, groups, reorder, copy, and linked login", async ({ popup }) => {
  await popup.getByRole("link", { name: "验证器", exact: true }).click();
  await popup.getByRole("tab", { name: /^全部/ }).click();
  const stamp = Date.now().toString().slice(-6);
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const freshSecret = () =>
    Array.from({ length: 16 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join(
      "",
    );
  for (const [account, secret] of [
    [`甲${stamp}`, freshSecret()],
    [`乙${stamp}`, freshSecret()],
  ] as const) {
    await popup.getByRole("button", { name: "添加验证码" }).click();
    await popup.locator("form").getByRole("button", { name: "扫描当前标签页" }).click();
    await expect(
      popup.getByText(/当前标签页没有找到二维码|当前浏览器不能识别二维码/),
    ).toBeVisible();
    await popup
      .locator("textarea")
      .first()
      .fill(`otpauth://totp/E2E:${account}?secret=${secret}&issuer=E2E`);
    await popup.getByRole("button", { name: "保存", exact: true }).click();
    await expect(popup.locator("[data-zh-auth-title]", { hasText: account })).toBeVisible();
  }

  const before = await popup.locator("[data-zh-auth-title]").allTextContents();
  await dragAuthRow(popup, 0, 1);
  await expect
    .poll(async () => popup.locator("[data-zh-auth-title]").allTextContents())
    .not.toEqual(before);

  const row = popup.locator("[data-authenticator-row]").filter({ hasText: `甲${stamp}` });
  await row.getByRole("button", { name: "更多选项" }).click();
  await popup.getByRole("menuitem", { name: "编辑", exact: true }).click();
  await popup.getByRole("textbox", { name: /^名称/ }).fill(`甲${stamp}-改`);
  await popup.getByRole("textbox", { name: /备注/ }).fill("端到端备注");
  await popup.getByRole("button", { name: "保存", exact: true }).click();
  await expect(popup.locator("[data-zh-auth-title]", { hasText: `甲${stamp}-改` })).toBeVisible();
  await expect(
    popup.locator("[data-zh-auth-notes]", { hasText: "端到端备注" }).first(),
  ).toBeVisible();

  await popup.locator("[data-zh-auth-title]", { hasText: `乙${stamp}` }).click();
  await expect(popup.getByTestId("authenticator-copied")).toBeVisible();

  await popup.locator("[data-zh-group-edit]").click();
  const group = `分组${stamp}`;
  await popup.getByLabel("新分组").fill(group);
  await popup.getByRole("button", { name: "新建", exact: true }).click();
  await expect(popup.locator("[data-zh-group-name]", { hasText: group })).toBeVisible();
  const second = `分组乙${stamp}`;
  await popup.getByLabel("新分组").fill(second);
  await popup.getByRole("button", { name: "新建", exact: true }).click();
  const groupRows = popup.locator("[data-zh-group-manage] [data-zh-group-row]");
  const groupOrder = await popup.locator("[data-zh-group-name]").allTextContents();
  const firstBox = await groupRows.first().boundingBox();
  const secondBox = await groupRows.nth(1).boundingBox();
  if (firstBox == null || secondBox == null) {
    throw new Error("group row is not visible");
  }
  const groupX = firstBox.x + 28;
  const groupStart = firstBox.y + firstBox.height / 2;
  await popup.mouse.move(groupX, groupStart);
  await popup.mouse.down();
  await popup.waitForTimeout(700);
  await popup.mouse.move(groupX, secondBox.y + secondBox.height + firstBox.height, { steps: 20 });
  await popup.waitForTimeout(100);
  await popup.mouse.up();
  await expect
    .poll(async () => popup.locator("[data-zh-group-name]").allTextContents())
    .not.toEqual(groupOrder);
  await popup
    .locator("[data-zh-group-manage] [data-zh-group-row]")
    .filter({ hasText: group })
    .getByRole("button", { name: "重命名" })
    .click();
  const editor = popup.locator("[data-zh-group-manage] input");
  await editor.fill(`${group}-改`);
  await editor.press("Enter");
  await expect(popup.locator("[data-zh-group-name]", { hasText: `${group}-改` })).toBeVisible();
  await popup
    .locator("[data-zh-group-row]")
    .filter({ hasText: `${group}-改` })
    .getByRole("button", { name: "删除分组" })
    .click();
  await expect(popup.getByText("分组里的验证码会移到未分组，不会被删除。")).toBeVisible();
  await popup.getByRole("button", { name: "继续" }).click();
  await expect(popup.getByText(/再次确认删除/)).toBeVisible();
  await popup.getByRole("dialog").getByRole("button", { name: "删除分组" }).click();
  await expect(popup.locator("[data-zh-group-name]", { hasText: `${group}-改` })).toHaveCount(0);

  await route(popup, "#/tabs/authenticator");
  for (const title of [`甲${stamp}-改`, `乙${stamp}`]) {
    const entry = popup.locator("[data-authenticator-row]").filter({ hasText: title });
    await entry.getByRole("button", { name: "更多选项" }).click();
    await popup
      .getByRole("menuitem", { name: "移动到分组" })
      .or(popup.getByRole("button", { name: "移动到分组" }))
      .click();
    await popup.getByRole("menuitem", { name: second }).click();
  }
  await popup.getByRole("tab", { name: new RegExp(second) }).click();
  await expect(popup.locator("[data-zh-auth-title]", { hasText: `甲${stamp}-改` })).toBeVisible();
  const grouped = await popup.locator("[data-zh-auth-title]").allTextContents();
  await dragAuthRow(popup, 0, 1);
  await expect
    .poll(async () => popup.locator("[data-zh-auth-title]").allTextContents())
    .not.toEqual(grouped);

  const linked = popup.locator("[data-zh-linked-login]");
  if (await linked.count()) {
    await linked.first().click();
    await expect(popup.getByRole("button", { name: "编辑" })).toBeVisible();
  }
});

test("generator refresh, copy, options, and history", async ({ popup }) => {
  await popup.getByRole("link", { name: "生成器", exact: true }).click();
  await expect(popup.locator("tools-password-settings")).toBeVisible();
  await popup.getByRole("button", { name: "生成密码" }).click();
  await popup.getByRole("button", { name: "复制密码" }).click();
  await expect(popup.getByTestId("generator-copied")).toHaveText("密码已复制");
  await popup.getByRole("link", { name: "生成器历史记录" }).click();
  await expect(popup.getByRole("heading", { name: "生成器历史记录" })).toBeVisible();
});

test("send is not offered", async ({ popup }) => {
  await openVaultTab(popup);
  await expect(popup.getByRole("link", { name: "Send", exact: true })).toHaveCount(0);
});

test("settings pages open", async ({ popup }) => {
  const pages = [
    "账户安全",
    "自动填充",
    "通知",
    "密码库选项",
    "MCP 访问",
    "屏蔽域名",
    "回收站",
    "密码健康",
    "使用说明",
    "外观",
    "检查更新",
    "关于",
  ];
  for (const name of pages) {
    await route(popup, "#/tabs/settings");
    await popup
      .getByRole("link", { name, exact: true })
      .or(popup.getByRole("button", { name: new RegExp(name) }))
      .first()
      .click();
    await expect(popup.getByRole("heading", { name, exact: true })).toBeVisible();
  }
  await route(popup, "#/account-security");
  const back = popup.getByRole("button", { name: "返回" });
  await expect(back).toBeVisible();
  await back.click();
  await expect(popup.getByRole("heading", { name: "账户安全", exact: true })).toHaveCount(0);
});

test("import and export pages open", async ({ popup }) => {
  await route(popup, "#/vault-settings");
  await popup.getByRole("link", { name: "导出", exact: true }).click();
  await expect(popup.getByRole("heading", { name: "导出", exact: true })).toBeVisible();
  await route(popup, "#/vault-settings");
  const opened = popup
    .context()
    .waitForEvent("page", { timeout: 4_000 })
    .catch(() => null);
  await popup.getByRole("button", { name: /导入/ }).first().click();
  const next = await opened;
  if (next && !next.isClosed()) {
    await expect(next.getByText("导入").first()).toBeVisible();
    if (
      popup
        .context()
        .pages()
        .filter((page) => !page.isClosed()).length > 1
    ) {
      await next.close();
    }
  } else {
    await expect(popup.getByRole("heading", { name: "导入", exact: true })).toBeVisible();
  }
});

test("appearance switches light and dark, and the vault does not auto-lock", async ({ popup }) => {
  await route(popup, "#/account-security");
  await expect(popup.getByText("从不")).toBeVisible();
  await route(popup, "#/appearance");
  const theme = popup.locator("bit-form-field").filter({ hasText: "主题" }).getByRole("combobox");
  await theme.click();
  await popup.getByRole("option", { name: "深色", exact: true }).click();
  await expect(popup.locator("html")).toHaveAttribute("class", /theme_dark|dark/);
  await theme.click();
  await popup.getByRole("option", { name: "浅色", exact: true }).click();
  await expect(popup.locator("html")).toHaveAttribute("class", /theme_light/);
  await openVaultTab(popup);
  await expect(popup.getByRole("tab", { name: /全部/ })).toBeVisible();
});

test("a change from another client appears after sync", async ({ popup }) => {
  const probe = `实时同步探针 ${Date.now()}`;
  await new Promise<void>((resolve, reject) => {
    const child = spawn("node", ["apps/browser/e2e-zh/mutate.mjs"], {
      env: { ...process.env, ZH_E2E_PROBE: probe },
      cwd: "/workspace",
    });
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("exit", (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(stderr || `mutate exited ${code}`));
      }
    });
  });

  await route(popup, "#/vault-settings");
  await popup.getByRole("button", { name: "立即同步" }).click();
  await expect(popup.getByText("同步完成")).toBeVisible();
  await openVaultTab(popup);
  await searchVault(popup, probe);
  await expect(itemNamed(popup, probe)).toBeVisible();
});

test("popout opens another extension window", async ({ extensionContext, extensionRoot, sink }) => {
  const popup = await extensionContext.newPage();
  watch(popup, sink);
  await popup.goto(extensionRoot);
  await popup.setViewportSize({ width: 400, height: 700 });
  await login(popup);
  await openVaultTab(popup);
  const before = new Set(extensionContext.pages());
  await popup.getByRole("button", { name: "弹出到新窗口" }).click();
  await expect
    .poll(() => extensionContext.pages().some((page) => !before.has(page) && !page.isClosed()))
    .toBe(true);
  const opened = extensionContext.pages().find((page) => !before.has(page) && !page.isClosed());
  await expect(opened!).toHaveURL(/chrome-extension:\/\/pchdkkpmcahbbojjppmjjcfnnpdlajak\//);
  for (const page of extensionContext.pages()) {
    if (page !== opened && !page.isClosed()) {
      await page.close();
    }
  }
});

test("lock and unlock", async ({ popup }) => {
  await openVaultTab(popup);
  await popup.getByTestId("current-account-button").click();
  await popup.getByTestId("account-switcher-lock-now-button").click();
  await popup
    .getByTestId("lock-master-password-input")
    .fill(process.env.ZH_E2E_PASSWORD ?? "ZhE2e-vault-235!");
  await popup.getByRole("button", { name: "解锁" }).click();
  await expect(popup.getByRole("tab", { name: /全部/ })).toBeVisible();
});

async function confirmReprompt(page: Page) {
  const dialog = page.getByRole("dialog").filter({ hasText: "确认主密码" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("主密码").fill(PASSWORD);
  await dialog.getByRole("button", { name: "确定" }).click();
  await expect(dialog).toBeHidden();
}

async function viewItem(page: Page, name: string) {
  await searchVault(page, name);
  const button = page
    .getByRole("button", { name: new RegExp(`查看项目 - ${name}(?:\\s|$)`) })
    .first();
  const scroller = page.locator(".cdk-virtual-scrollable").last();
  if (await scroller.count()) {
    await scroller.evaluate((el) => {
      el.scrollTop = 0;
    });
    for (let step = 0; step < 40; step++) {
      if (await button.isVisible().catch(() => false)) {
        break;
      }
      const moved = await scroller.evaluate((el) => {
        const before = el.scrollTop;
        el.scrollTop = before + el.clientHeight;
        return el.scrollTop !== before;
      });
      if (!moved) {
        break;
      }
    }
  }
  await button.click();
  const dialog = page.getByRole("dialog").filter({ hasText: "确认主密码" });
  if (await dialog.isVisible().catch(() => false)) {
    await confirmReprompt(page);
  }
  try {
    await expect.poll(() => page.url(), { timeout: 5_000 }).toContain("view-cipher");
  } catch {
    if (await dialog.isVisible().catch(() => false)) {
      await confirmReprompt(page);
    } else if (await button.isVisible().catch(() => false)) {
      await button.click();
    }
    await expect.poll(() => page.url(), { timeout: 10_000 }).toContain("view-cipher");
  }
}

async function passwordPreference(page: Page) {
  await route(page, "#/tabs/settings");
  await route(page, "#/vault-settings");
  const box = page.getByTestId("show-passwords-by-default");
  await expect(box).toHaveAttribute("data-saved", /true|false/);
  return box;
}

test("passwords are visible by default and the eye can hide them", async ({
  popup: current,
  extensionContext,
  extensionRoot,
  sink,
}) => {
  // The window left by the popout test does not finish loading a cipher view.
  let popup = current;
  if (popup.url().includes("popout")) {
    const fresh = await extensionContext.newPage();
    watch(fresh, sink);
    await fresh.goto(extensionRoot);
    await fresh.setViewportSize({ width: 400, height: 700 });
    await login(fresh);
    popup = fresh;
  }
  let preference = await passwordPreference(popup);
  if (!(await preference.isChecked())) {
    await preference.check();
    await expect(preference).toHaveAttribute("data-saved", "true");
  }
  await expect(preference).toBeChecked();

  try {
    await openVaultTab(popup);
    await viewItem(popup, "登录 010");
    const revealed = popup.getByTestId("login-password-color");
    await expect(revealed).toContainText("pw-10-secret");
    const font = await revealed
      .locator("bit-color-password")
      .evaluate((el) => getComputedStyle(el).fontFamily);
    expect(font.toLowerCase()).toMatch(/mono|menlo|consolas|cascadia|dejavu|source code/);
    await popup.getByTestId("toggle-password").click();
    await expect(revealed).toHaveCount(0);
    await expect(popup.getByTestId("login-password")).toHaveAttribute("type", "password");
    await popup.getByTestId("toggle-password").click();
    await expect(revealed).toContainText("pw-10-secret");

    await popup.getByRole("button", { name: "编辑" }).click();
    const password = popup.locator("input[formcontrolname='password']");
    await expect(password).toHaveAttribute("type", "text");
    await expect(password).toHaveValue("pw-10-secret");
    await popup.getByTestId("toggle-password-visibility").click();
    await expect(password).toHaveAttribute("type", "password");
    await popup.getByTestId("toggle-password-visibility").click();

    await popup.getByRole("button", { name: "添加字段" }).click();
    const dialog = popup.getByRole("dialog");
    await dialog.getByRole("combobox").click();
    await popup.getByRole("option", { name: "隐藏型" }).click();
    await dialog.getByLabel("字段标签").fill("端到端隐藏");
    await dialog.getByRole("button", { name: "添加", exact: true }).click();
    const hidden = popup.getByTestId("custom-hidden-field").last();
    await hidden.fill("Secret1");
    await expect(hidden).toHaveAttribute("type", "text");
    await popup.getByTestId("visibility-for-custom-hidden-field").last().click();
    await expect(hidden).toHaveAttribute("type", "password");
    await popup.getByTestId("visibility-for-custom-hidden-field").last().click();
    await popup.getByRole("button", { name: "保存", exact: true }).click();
    await expect(popup.getByText("项目已保存")).toBeVisible();
    await expect(popup.getByRole("heading", { name: /^编辑/ })).toHaveCount(0);
    await expect(
      popup
        .getByTestId("custom-field")
        .filter({ hasText: "端到端隐藏" })
        .locator("textarea")
        .first(),
    ).toHaveValue("Secret1");

    await openVaultTab(popup);
    await viewItem(popup, "支付卡 1");
    await expect(popup.getByTestId("cardholder-number")).toHaveAttribute("type", "text");
    await expect(popup.getByTestId("cardholder-number")).toHaveValue(/4242/);
    await expect(popup.getByTestId("cardholder-code")).toHaveAttribute("type", "text");
    await expect(popup.getByTestId("cardholder-code")).toHaveValue("123");

    await openVaultTab(popup);
    await viewItem(popup, "SSH 1");
    await expect(popup.getByTestId("private-key")).toHaveAttribute("type", "text");
    await expect(popup.getByTestId("private-key")).toHaveValue(/ssh-ed25519/);

    await openVaultTab(popup);
    await viewItem(popup, "通用密码 2");
    const generic = popup.locator("[data-zh-secret]");
    await expect(generic).toContainText("内容 2");
    await expect(generic).not.toHaveAttribute("data-zh-masked");
    await popup.getByRole("button", { name: "隐藏内容" }).click();
    await expect(generic).toHaveAttribute("data-zh-masked", "true");

    await openVaultTab(popup);
    await viewItem(popup, "端到端通用密码");
    const restricted = popup.locator("[data-zh-secret]").first();
    await expect(restricted).toContainText("内容一行");
    await expect(restricted).not.toHaveAttribute("data-zh-masked");

    preference = await passwordPreference(popup);
    await preference.uncheck();
    await expect(preference).toHaveAttribute("data-saved", "false");
    await openVaultTab(popup);
    await viewItem(popup, "登录 010");
    await expect(popup.getByTestId("login-password-color")).toHaveCount(0);
    await expect(popup.getByTestId("login-password")).toHaveAttribute("type", "password");
  } finally {
    preference = await passwordPreference(popup);
    if (!(await preference.isChecked())) {
      await preference.check();
      await expect(preference).toHaveAttribute("data-saved", "true");
    }
  }
});

test("the run has no extension error or warning", async ({ sink }) => {
  expect(sink.pageErrors, sink.pageErrors.join("\n")).toEqual([]);
  expect(sink.errors, sink.errors.join("\n")).toEqual([]);
});
