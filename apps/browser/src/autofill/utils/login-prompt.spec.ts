import { readFileSync } from "fs";
import { join } from "path";

import { CipherType } from "@bitwarden/common/vault/enums";
import { genericPasswordNotes } from "@bitwarden/common/vault/utils/generic-password";

import {
  claimLoginPrompt,
  decideLoginPrompt,
  eventCommitsLogin,
  LoginPromptCipher,
  loginPromptKey,
  readCapturedLogin,
  resolveCapturedPasswords,
  usernamesMatch,
} from "./login-prompt";

function login(id: string, username: string, password: string): LoginPromptCipher {
  return { id, type: CipherType.Login, login: { username, password } };
}

describe("usernamesMatch", () => {
  it("trims spaces and keeps non-email case", () => {
    expect(usernamesMatch("  Admin  ", "Admin")).toBe(true);
    expect(usernamesMatch("Admin", "admin")).toBe(false);
  });

  it("compares email usernames without case", () => {
    expect(usernamesMatch(" Ada@Example.com ", "ada@example.com")).toBe(true);
    expect(usernamesMatch("ada@example.com", "ada@other.com")).toBe(false);
  });
});

describe("decideLoginPrompt", () => {
  const ada = login("ada", "ada@example.com", "old-pass");
  const bob = login("bob", "Bob", "other-pass");

  it("saves a new login when the username is not stored for the url", () => {
    expect(
      decideLoginPrompt({
        ciphers: [bob],
        username: "Ada@Example.com",
        password: "fresh-pass",
      }),
    ).toEqual({ action: "save", username: "Ada@Example.com", password: "fresh-pass" });
  });

  it("saves a new login when the same site has another account with the same password", () => {
    expect(
      decideLoginPrompt({
        ciphers: [login("other", "other", "shared-pass")],
        username: "ada",
        password: "shared-pass",
      }),
    ).toEqual({ action: "save", username: "ada", password: "shared-pass" });
  });

  it("updates the matching username when the password differs", () => {
    expect(
      decideLoginPrompt({
        ciphers: [ada, bob],
        username: "ADA@example.com",
        password: "new-pass",
      }),
    ).toEqual({ action: "update", cipherIds: ["ada"], password: "new-pass" });
  });

  it("does not save when the sub-user box matches the saved user@owner and the password matches", () => {
    expect(
      decideLoginPrompt({
        ciphers: [login("tencent", "probe@100048904276", "saved-pass")],
        username: "probe",
        password: "saved-pass",
      }),
    ).toEqual({ action: "none" });
    expect(
      decideLoginPrompt({
        ciphers: [login("tencent", "probe@100048904276", "saved-pass")],
        username: "100048904276",
        password: "saved-pass",
      }),
    ).toEqual({ action: "none" });
  });

  it("does not prompt when that username already has the password", () => {
    expect(
      decideLoginPrompt({
        ciphers: [ada, login("ada-2", "ada@example.com", "different")],
        username: "ada@example.com",
        password: "old-pass",
      }),
    ).toEqual({ action: "none" });
  });

  it("does not update a different account when the typed username is new but the old password matches", () => {
    expect(
      decideLoginPrompt({
        ciphers: [login("other", "other", "old-pass")],
        username: "ada",
        password: "old-pass",
        newPassword: "new-pass",
      }),
    ).toEqual({ action: "save", username: "ada", password: "new-pass" });
  });

  it("updates the same username from a change-password form", () => {
    expect(
      decideLoginPrompt({
        ciphers: [ada, bob],
        username: "ada@example.com",
        password: "old-pass",
        newPassword: "new-pass",
      }),
    ).toEqual({ action: "update", cipherIds: ["ada"], password: "new-pass" });
  });

  it("does not prompt when the new password is already stored for that username", () => {
    expect(
      decideLoginPrompt({
        ciphers: [ada],
        username: "ada@example.com",
        password: "previous",
        newPassword: "old-pass",
      }),
    ).toEqual({ action: "none" });
  });

  it("does not prompt when the current and new passwords are the same", () => {
    expect(
      decideLoginPrompt({
        ciphers: [ada],
        username: "ada@example.com",
        password: "same",
        newPassword: "same",
      }),
    ).toEqual({ action: "none" });
  });

  it("does not update every login when a change form has no username", () => {
    expect(
      decideLoginPrompt({
        ciphers: [ada, bob],
        username: "",
        password: "unrelated-old",
        newPassword: "new-pass",
      }),
    ).toEqual({ action: "none" });
  });

  it("does not update the login that still has the old password when the form has no username", () => {
    expect(
      decideLoginPrompt({
        ciphers: [ada, bob],
        username: "   ",
        password: "old-pass",
        newPassword: "new-pass",
      }),
    ).toEqual({ action: "none" });
  });

  it("does not prompt a password-only login that is already stored", () => {
    expect(
      decideLoginPrompt({
        ciphers: [ada, bob],
        username: "",
        password: "old-pass",
      }),
    ).toEqual({ action: "none" });
  });

  it("does not update every login when a password has no username", () => {
    expect(
      decideLoginPrompt({
        ciphers: [ada, bob],
        username: "",
        password: "brand-new",
      }),
    ).toEqual({ action: "none" });
  });

  it("does not save a password that has no username", () => {
    expect(
      decideLoginPrompt({
        ciphers: [],
        username: "",
        password: "only-pass",
      }),
    ).toEqual({ action: "none" });
  });

  it("treats surrounding spaces as the same password", () => {
    expect(
      decideLoginPrompt({
        ciphers: [ada],
        username: "ada@example.com",
        password: "  old-pass  ",
      }),
    ).toEqual({ action: "none" });
    expect(
      decideLoginPrompt({
        ciphers: [ada],
        username: "ada@example.com",
        password: "old-pass",
        newPassword: "\u3000new-pass ",
      }),
    ).toEqual({ action: "update", cipherIds: ["ada"], password: "new-pass" });
  });

  it("does not update when the stored password only differs by surrounding spaces", () => {
    expect(
      decideLoginPrompt({
        ciphers: [login("ada", "ada@example.com", "  old-pass ")],
        username: "ada@example.com",
        password: "old-pass",
      }),
    ).toEqual({ action: "none" });
  });

  it("ignores a generic password note on the same site", () => {
    const generic: LoginPromptCipher = {
      id: "note",
      type: CipherType.SecureNote,
      notes: genericPasswordNotes("site secret"),
      login: { username: "ada", password: "old-pass" },
    };
    expect(
      decideLoginPrompt({
        ciphers: [generic],
        username: "ada",
        password: "new-pass",
      }),
    ).toEqual({ action: "save", username: "ada", password: "new-pass" });
  });
});

describe("resolveCapturedPasswords", () => {
  it("treats the repeated value as the new password on an unlabeled change form", () => {
    expect(
      resolveCapturedPasswords([
        { value: "old-pass" },
        { value: "new-pass" },
        { value: "new-pass" },
      ]),
    ).toEqual({ password: "old-pass", newPassword: "new-pass" });
  });

  it("reads Chinese old and new password labels", () => {
    expect(
      resolveCapturedPasswords([
        { value: "old-pass", hint: "旧密码" },
        { value: "new-pass", hint: "新密码" },
        { value: "new-pass", hint: "确认密码" },
      ]),
    ).toEqual({ password: "old-pass", newPassword: "new-pass" });
  });

  it("keeps a single password field as the login password", () => {
    expect(
      resolveCapturedPasswords([{ value: "login-pass", autocomplete: "current-password" }]),
    ).toEqual({ password: "login-pass", newPassword: "" });
  });

  it("reads a three-box change page and does not update when the form has no username", () => {
    const holder = document.createElement("form");
    holder.innerHTML = `
      <input type="password" name="old" autocomplete="current-password" placeholder="旧密码">
      <input type="password" name="next" autocomplete="new-password" placeholder="新密码">
      <input type="password" name="confirm" autocomplete="new-password" placeholder="确认密码">
    `;
    document.body.append(holder);
    const [oldPassword, newPassword, confirm] = holder.querySelectorAll("input");
    oldPassword.value = "old-pass";
    newPassword.value = "new-pass";
    confirm.value = "new-pass";

    const captured = readCapturedLogin(holder);
    holder.remove();
    expect(captured).toEqual({ username: "", password: "old-pass", newPassword: "new-pass" });
    expect(
      decideLoginPrompt({
        ciphers: [login("ada", "ada", "old-pass"), login("bob", "bob", "other-pass")],
        password: captured.password,
        newPassword: captured.newPassword,
      }),
    ).toEqual({ action: "none" });
    expect(
      decideLoginPrompt({
        ciphers: [login("ada", "ada", "kept"), login("bob", "bob", "other")],
        password: captured.password,
        newPassword: captured.newPassword,
        changeForm: true,
      }),
    ).toEqual({ action: "none" });
  });

  it("still has the login after the form is removed, and a button outside the form commits it", () => {
    const holder = document.createElement("div");
    holder.innerHTML = `
      <form><input name="username" placeholder="用户名"><input type="password" name="password"></form>
      <button type="button">登录</button>
    `;
    document.body.append(holder);
    const [username, password] = holder.querySelectorAll("input");
    username.value = "ada";
    password.value = "secret";
    const captured = readCapturedLogin(document);
    const enter = new KeyboardEvent("keydown", { key: "Enter" });
    Object.defineProperty(enter, "target", { value: password });
    expect(eventCommitsLogin(enter)).toBe(true);
    holder.querySelector("form")?.remove();
    expect(readCapturedLogin(document)).toEqual({ username: "", password: "", newPassword: "" });
    expect(
      decideLoginPrompt({ ciphers: [], username: captured.username, password: captured.password }),
    ).toEqual({ action: "save", username: "ada", password: "secret" });
    expect(
      decideLoginPrompt({
        ciphers: [login("ada-id", "ada", "previous")],
        username: captured.username,
        password: captured.password,
      }),
    ).toEqual({ action: "update", cipherIds: ["ada-id"], password: "secret" });

    const button = holder.querySelector("button");
    const click = new MouseEvent("click", { bubbles: true });
    Object.defineProperty(click, "target", { value: button });
    expect(eventCommitsLogin(click)).toBe(true);
    const buttonEnter = new KeyboardEvent("keydown", { key: "Enter" });
    Object.defineProperty(buttonEnter, "target", { value: button });
    expect(eventCommitsLogin(buttonEnter)).toBe(true);
    const typing = new KeyboardEvent("keydown", { key: "a" });
    expect(eventCommitsLogin(typing)).toBe(false);
    holder.remove();
  });

  it("ignores an instance password and its confirmation on a purchase page", () => {
    const parsed = new DOMParser().parseFromString(
      readFileSync(join(__dirname, "../spec/cloud-purchase.html"), "utf8"),
      "text/html",
    );
    const holder = document.createElement("div");
    holder.innerHTML = parsed.body.innerHTML;
    document.body.append(holder);
    const instance = holder.querySelector<HTMLInputElement>("[name='instance_password']");
    const confirm = holder.querySelector<HTMLInputElement>("[name='instance_password_confirm']");
    const search = holder.querySelector<HTMLInputElement>("[name='q']");
    const coupon = holder.querySelector<HTMLInputElement>("[name='coupon']");
    const sms = holder.querySelector<HTMLInputElement>("[name='sms']");
    const quantity = holder.querySelector<HTMLInputElement>("[name='quantity']");
    if (!instance || !confirm || !search || !coupon || !sms || !quantity) {
      throw new Error("purchase fixture is missing a field");
    }
    instance.value = "root-secret";
    confirm.value = "root-secret";
    search.value = "云服务器";
    coupon.value = "SAVE10";
    sms.value = "123456";
    quantity.value = "2";

    expect(readCapturedLogin(document)).toEqual({
      username: "",
      password: "",
      newPassword: "",
      blocked: true,
    });
    expect(
      decideLoginPrompt({
        ciphers: [login("phone", "15952081586", "account-secret")],
        username: "15952081586",
        password: "",
      }),
    ).toEqual({ action: "none" });

    const tab = holder.querySelector("button");
    const click = new MouseEvent("click", { bubbles: true });
    Object.defineProperty(click, "target", { value: tab });
    expect(eventCommitsLogin(click)).toBe(false);
    const enter = new KeyboardEvent("keydown", { key: "Enter" });
    Object.defineProperty(enter, "target", { value: search });
    expect(eventCommitsLogin(enter)).toBe(false);
    holder.remove();
  });

  it("ignores root, database, ssh, remote, and wi-fi password fields", () => {
    for (const label of ["Root Password", "数据库密码", "SSH 密码", "远程登录密码", "Wi-Fi 密码"]) {
      const holder = document.createElement("form");
      holder.innerHTML = `<label>${label}<input type="password"></label>`;
      document.body.append(holder);
      const field = holder.querySelector("input");
      if (!field) {
        throw new Error("missing password field");
      }
      field.value = "machine-secret";
      expect(readCapturedLogin(holder).blocked).toBe(true);
      expect(readCapturedLogin(holder).password).toBe("");
      holder.remove();
    }
  });

  it("does not read a hidden password or an autocomplete=off field with no login signal", () => {
    const holder = document.createElement("div");
    holder.innerHTML = `
      <input type="hidden" name="password" value="hidden-secret">
      <input type="password" autocomplete="off" value="off-secret">
    `;
    document.body.append(holder);
    expect(readCapturedLogin(holder)).toEqual({
      username: "",
      password: "",
      newPassword: "",
      blocked: true,
    });
    holder.remove();
  });

  it("still reads a login form that has a username and a password", () => {
    const holder = document.createElement("form");
    holder.innerHTML = `
      <label>手机号<input name="phone" type="tel"></label>
      <label>密码<input type="password" name="password" autocomplete="current-password"></label>
      <button type="submit">登录</button>
    `;
    document.body.append(holder);
    const [phone, password] = holder.querySelectorAll("input");
    phone.value = "15952081586";
    password.value = "account-secret";
    expect(readCapturedLogin(holder)).toEqual({
      username: "15952081586",
      password: "account-secret",
      newPassword: "",
    });
    const button = holder.querySelector("button");
    const click = new MouseEvent("click", { bubbles: true });
    Object.defineProperty(click, "target", { value: button });
    expect(eventCommitsLogin(click)).toBe(true);
    holder.remove();
  });

  it("offers a capture once, then allows a different password", () => {
    const seen = new Set<string>();
    const first = loginPromptKey("Ada", " secret ", "update");
    const again = loginPromptKey("ada", "secret", "update");
    const next = loginPromptKey("ada", "other", "update");
    expect(claimLoginPrompt(seen, first)).toBe(true);
    expect(claimLoginPrompt(seen, again)).toBe(false);
    expect(claimLoginPrompt(seen, next)).toBe(true);
    expect(claimLoginPrompt(seen, again)).toBe(false);
  });

  it("uses autocomplete when the confirm field is still empty", () => {
    expect(
      resolveCapturedPasswords([
        { value: "old-pass", autocomplete: "current-password" },
        { value: "new-pass", autocomplete: "new-password" },
        { value: "", autocomplete: "new-password", hint: "确认密码" },
      ]),
    ).toEqual({ password: "old-pass", newPassword: "new-pass" });
  });
});
