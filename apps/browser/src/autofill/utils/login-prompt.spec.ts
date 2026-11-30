import { CipherType } from "@bitwarden/common/vault/enums";
import { genericPasswordNotes } from "@bitwarden/common/vault/utils/generic-password";

import {
  decideLoginPrompt,
  LoginPromptCipher,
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

  it("lists every login whose password differs when a change form has no username", () => {
    expect(
      decideLoginPrompt({
        ciphers: [ada, bob],
        username: "",
        password: "unrelated-old",
        newPassword: "new-pass",
      }),
    ).toEqual({ action: "update", cipherIds: ["ada", "bob"], password: "new-pass" });
  });

  it("limits a no-username change to logins that still have the old password", () => {
    expect(
      decideLoginPrompt({
        ciphers: [ada, bob],
        username: "   ",
        password: "old-pass",
        newPassword: "new-pass",
      }),
    ).toEqual({ action: "update", cipherIds: ["ada"], password: "new-pass" });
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

  it("lists every login when a password-only login matches none of them", () => {
    expect(
      decideLoginPrompt({
        ciphers: [ada, bob],
        username: "",
        password: "brand-new",
      }),
    ).toEqual({ action: "update", cipherIds: ["ada", "bob"], password: "brand-new" });
  });

  it("saves when the url has no logins", () => {
    expect(
      decideLoginPrompt({
        ciphers: [],
        username: "",
        password: "only-pass",
      }),
    ).toEqual({ action: "save", username: "", password: "only-pass" });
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
