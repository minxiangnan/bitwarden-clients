import {
  accountPromptIsCooling,
  ACCOUNT_PROMPT_COOLDOWN_MS,
  captureCanPrompt,
  decideLoginPrompt,
  eventCommitsLogin,
  LOGIN_SUCCESS_WINDOW_MS,
  loginFormGone,
  readCapturedLogin,
  readLoginSurface,
} from "./login-prompt";

/**
 * The save bar opens only when three things are true: the page is a login or
 * an explicit change-password form, the user submitted it, and the form then
 * went away or the page moved. Logged-in pages do not qualify.
 */

function page(html: string, url: string, title = "") {
  const holder = document.createElement("div");
  holder.innerHTML = html;
  document.body.append(holder);
  return {
    holder,
    surface: () => readLoginSurface(holder, { url, title }),
    capture: () => readCapturedLogin(holder),
  };
}

function click(target: Element | null): boolean {
  const event = new MouseEvent("pointerdown", { bubbles: true });
  Object.defineProperty(event, "target", { value: target });
  return eventCommitsLogin(event);
}

function enter(target: Element | null): boolean {
  const event = new KeyboardEvent("keydown", { key: "Enter" });
  Object.defineProperty(event, "target", { value: target });
  return eventCommitsLogin(event);
}

describe("login prompt gate", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("saves a GitHub login after Sign in and the form is gone", () => {
    const github = page(
      `<form action="/session">
        <input name="login" placeholder="Username or email address" value="ada">
        <input type="password" name="password" value="secret">
        <button type="submit">Sign in</button>
      </form>`,
      "https://github.com/login",
      "Sign in to GitHub",
    );
    const button = github.holder.querySelector("button");
    expect(captureCanPrompt(github.surface(), github.capture())).toBe("login");
    expect(click(button)).toBe(true);
    expect(enter(github.holder.querySelector("input[type='password']"))).toBe(true);
    github.holder.querySelector("form")?.remove();
    expect(loginFormGone(document)).toBe(true);
    expect(decideLoginPrompt({ ciphers: [], username: "ada", password: "secret" })).toEqual({
      action: "save",
      username: "ada",
      password: "secret",
    });
  });

  it("saves a Tencent Cloud sub-account login, including Enter and a two-step form", () => {
    const usernameStep = page(
      `<form>
        <input id="input-with-guide" name="username" placeholder="子用户名@主账号" value="alice@1000">
        <button type="button">下一步</button>
      </form>`,
      "https://cloud.tencent.com/login/subAccount",
    );
    expect(captureCanPrompt(usernameStep.surface(), usernameStep.capture())).toBeNull();
    expect(click(usernameStep.holder.querySelector("button"))).toBe(true);
    usernameStep.holder.remove();

    const passwordStep = page(
      `<form>
        <input type="password" name="password" placeholder="请输入登录密码" value="secret">
        <button type="button">登录</button>
      </form>`,
      "https://cloud.tencent.com/login/subAccount",
    );
    expect(captureCanPrompt(passwordStep.surface(), passwordStep.capture())).toBe("login");
    expect(enter(passwordStep.holder.querySelector("input"))).toBe(true);
    passwordStep.holder.remove();
    expect(loginFormGone(document)).toBe(true);
    expect(
      decideLoginPrompt({
        ciphers: [],
        username: "alice@1000",
        password: "secret",
      }),
    ).toEqual({ action: "save", username: "alice@1000", password: "secret" });
  });

  it("saves claude.ai after the password step and ignores the settings search", () => {
    const login = page(
      `<form>
        <input type="email" name="email" placeholder="Email" value="ada@example.com">
        <input type="password" name="password" value="secret">
        <button type="submit">Continue</button>
      </form>`,
      "https://claude.ai/login",
    );
    expect(captureCanPrompt(login.surface(), login.capture())).toBe("login");
    expect(click(login.holder.querySelector("button"))).toBe(true);
    login.holder.remove();

    const settings = page(
      `<div role="search"><input type="text" placeholder="搜索" aria-label="搜索"></div>
       <button type="button">保存</button>`,
      "https://claude.ai/settings",
      "Settings",
    );
    expect(captureCanPrompt(settings.surface(), settings.capture())).toBeNull();
    expect(loginFormGone(document)).toBe(true);
  });

  it("does not prompt for meidecloud actions after login", () => {
    const consolePage = page(
      `<button type="button">控制台</button>
       <button type="button">创建实例</button>
       <div role="dialog" aria-modal="true">
         <label>实例密码<input type="password" name="instance_password" value="root-secret"></label>
         <label>确认密码<input type="password" name="instance_password_confirm" value="root-secret"></label>
         <button type="button">确定</button>
       </div>`,
      "https://www.meidecloud.com/console",
      "控制台",
    );
    expect(consolePage.surface().blocked).toBe(true);
    expect(consolePage.capture().password).toBe("");
    expect(captureCanPrompt(consolePage.surface(), consolePage.capture())).toBeNull();
    expect(click(consolePage.holder.querySelector("button"))).toBe(false);
    expect(loginFormGone(document)).toBe(false);
    expect(
      decideLoginPrompt({
        ciphers: [{ id: "ada", login: { username: "ada", password: "old" } }],
        username: "ada",
        password: consolePage.capture().password,
      }),
    ).toEqual({ action: "none" });
  });

  it("ignores database, ssh, and wi-fi fields on a page the user is already using", () => {
    for (const label of ["数据库密码", "SSH 密码", "Wi-Fi 密码"]) {
      const secret = page(
        `<div role="dialog"><label>${label}<input type="password" value="machine"></label>
         <button type="button">保存</button></div>`,
        "https://console.example.com/app",
        "控制台",
      );
      expect(captureCanPrompt(secret.surface(), secret.capture())).toBeNull();
      secret.holder.remove();
    }
  });

  it("does not prompt when the login form stays after submit", () => {
    const failed = page(
      `<form>
        <input name="username" placeholder="用户名" value="ada">
        <input type="password" name="password" value="wrong">
        <button type="submit">登录</button>
      </form>`,
      "https://example.com/login",
    );
    expect(captureCanPrompt(failed.surface(), failed.capture())).toBe("login");
    expect(click(failed.holder.querySelector("button"))).toBe(true);
    expect(loginFormGone(document)).toBe(false);
  });

  it("prompts for a change-password form and not for a confirm box", () => {
    const change = page(
      `<form>
        <label>当前密码<input type="password" autocomplete="current-password" value="old-pass"></label>
        <label>新密码<input type="password" autocomplete="new-password" value="new-pass"></label>
        <button type="submit">修改密码</button>
      </form>`,
      "https://github.com/settings/security",
      "Password",
    );
    expect(captureCanPrompt(change.surface(), change.capture())).toBe("change");
    expect(
      decideLoginPrompt({
        ciphers: [{ id: "ada", login: { username: "ada", password: "old-pass" } }],
        password: "old-pass",
        newPassword: "new-pass",
      }),
    ).toEqual({ action: "update", cipherIds: ["ada"], password: "new-pass" });
    change.holder.remove();

    const confirm = page(
      `<div role="dialog">
        <label>确认密码<input type="password" placeholder="确认密码" value="new-pass"></label>
        <button type="button">确定</button>
      </div>`,
      "https://www.meidecloud.com/console",
    );
    expect(captureCanPrompt(confirm.surface(), confirm.capture())).toBeNull();
  });

  it("does not offer the same account again until the cooldown ends", () => {
    const now = 1_000_000;
    expect(accountPromptIsCooling(now + ACCOUNT_PROMPT_COOLDOWN_MS, now + 1_000)).toBe(true);
    expect(
      accountPromptIsCooling(now + ACCOUNT_PROMPT_COOLDOWN_MS, now + ACCOUNT_PROMPT_COOLDOWN_MS),
    ).toBe(false);
    expect(LOGIN_SUCCESS_WINDOW_MS).toBeLessThan(ACCOUNT_PROMPT_COOLDOWN_MS);
  });

  it("does not save when the typed password is already stored", () => {
    expect(
      decideLoginPrompt({
        ciphers: [{ id: "ada", login: { username: "ada", password: "secret" } }],
        username: "ada",
        password: "secret",
      }),
    ).toEqual({ action: "none" });
  });
});
