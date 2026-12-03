import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherViewLike } from "@bitwarden/common/vault/utils/cipher-view-like-utils";
import { isGenericPassword } from "@bitwarden/common/vault/utils/generic-password";

import { usernameMatches } from "./qualification";

/**
 * A login the save prompt may match. Generic passwords are secure notes and never qualify.
 */
export type LoginPromptCipher = {
  id?: string | null;
  type?: CipherType;
  notes?: string | null;
  login?: {
    username?: string | null;
    password?: string | null;
  } | null;
};

export type LoginPromptDecision =
  | { action: "none" }
  | { action: "save"; username: string; password: string }
  | { action: "update"; cipherIds: string[]; password: string };

const EMAIL_USERNAME = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;

/** Trim ordinary and ideographic spaces. */
export function trimUsername(value: string | null | undefined): string {
  return (value ?? "").replace(/^[\s\u3000]+|[\s\u3000]+$/gu, "");
}

/**
 * Trim only the ends of a password. The comparison treats " secret " and
 * "secret" as the same password. Characters in the middle stay as typed.
 */
function trimSecret(value: string | null | undefined): string {
  return (value ?? "").replace(/^[\s\u3000]+|[\s\u3000]+$/gu, "");
}

export function looksLikeEmail(value: string): boolean {
  return EMAIL_USERNAME.test(trimUsername(value));
}

/**
 * Emails compare case-insensitively. Any other username keeps its case, so
 * `Admin` and `admin` stay different accounts. Both sides are trimmed.
 */
export function usernamesMatch(
  stored: string | null | undefined,
  entered: string | null | undefined,
): boolean {
  const left = trimUsername(stored);
  const right = trimUsername(entered);
  if (!left || !right) {
    return false;
  }
  if (looksLikeEmail(left) && looksLikeEmail(right)) {
    return left.toLowerCase() === right.toLowerCase();
  }
  return left === right;
}

function participates(cipher: LoginPromptCipher): boolean {
  // Unset type still counts as a login. Jest mocks leave it as a function, and
  // only a real non-login cipher type should be left out of the prompt.
  if (typeof cipher.type === "number" && cipher.type !== CipherType.Login) {
    return false;
  }
  if (typeof cipher.notes !== "string") {
    return true;
  }
  return !isGenericPassword(cipher as CipherViewLike);
}

function storedPassword(cipher: LoginPromptCipher): string {
  return trimSecret(cipher.login?.password);
}

/**
 * The password a prompt would write. A new-password field wins. When the
 * current and new values are both present and equal, nothing changed.
 */
export function passwordToStore(
  password: string | null | undefined,
  newPassword: string | null | undefined,
): string | null {
  const current = trimSecret(password);
  const next = trimSecret(newPassword);
  const hasCurrent = current.length > 0;
  const hasNext = next.length > 0;
  if (!hasCurrent && !hasNext) {
    return null;
  }
  if (hasCurrent && hasNext && current === next) {
    return null;
  }
  return hasNext ? next : current;
}

/**
 * Save or update decision for one page URL.
 *
 * With a username, only logins for that username are candidates. A different
 * account on the same site is a new save, even when the passwords coincide.
 * A password with no username is never a save and never an update. A change
 * form updates only the saved login for that username, and never creates one.
 */
export function decideLoginPrompt(input: {
  ciphers: LoginPromptCipher[];
  username?: string | null;
  password?: string | null;
  newPassword?: string | null;
  /** True only for the three-box change form. A miss does not become a save. */
  changeForm?: boolean;
}): LoginPromptDecision {
  const next = passwordToStore(input.password, input.newPassword);
  if (next == null) {
    return { action: "none" };
  }

  const logins = input.ciphers.filter(participates);
  const entered = trimUsername(input.username);
  if (!entered) {
    return { action: "none" };
  }

  const sameUser = logins.filter(
    (cipher) =>
      usernamesMatch(cipher.login?.username, entered) ||
      usernameMatches(cipher.login?.username, entered),
  );
  if (sameUser.length === 0) {
    if (input.changeForm) {
      return { action: "none" };
    }
    return { action: "save", username: entered, password: next };
  }
  if (sameUser.some((cipher) => storedPassword(cipher) === next)) {
    return { action: "none" };
  }
  return {
    action: "update",
    cipherIds: sameUser.map((cipher) => cipher.id).filter((id): id is string => !!id),
    password: next,
  };
}

export type CapturedPasswordField = {
  value: string;
  autocomplete?: string | null;
  hint?: string | null;
};

const NEW_PASSWORD_HINT =
  /new[-_\s]?password|confirm[-_\s]?password|pwdcheck|新密码|确认密码|确认新密码|重复密码|再次输入/i;
const CURRENT_PASSWORD_HINT =
  /current[-_\s]?password|old[-_\s]?password|change[-_\s]?password|update[-_\s]?password|旧密码|当前密码|原密码|现密码/i;

/**
 * A password for a machine, database, or network, not for the account that is
 * signed in. Setting one must not update the stored login.
 */
const NON_ACCOUNT_SECRET =
  /实例|云主机|主机密码|服务器密码|机器密码|面板密码|数据库|远程密码|远程登录|instance[-_\s]?pass|root[-_\s]?pass|server[-_\s]?pass|database[-_\s]?pass|os[-_\s]?pass|ssh[-_\s]?pass|wi-?fi|wlan|vnc[-_\s]?pass|rdp[-_\s]?pass/i;

export function isNonAccountSecretHint(hint: string | null | undefined): boolean {
  const text = hint ?? "";
  if (NON_ACCOUNT_SECRET.test(text)) {
    return true;
  }
  // "SSH 密码" and "Root Password" put the machine word and the password word
  // next to each other without a single token.
  return /ssh|root|vnc|rdp|wifi|wi-fi|wlan/i.test(text) && /pass|密码|密碼/i.test(text);
}

/** One prompt per username, password, and kind. A later different password can still show. */
export function loginPromptKey(
  username: string,
  password: string,
  kind: "save" | "update",
): string {
  return `${trimUsername(username).toLowerCase()}|${trimSecret(password)}|${kind}`;
}

/** Returns false when this capture was already offered. */
export function claimLoginPrompt(seen: Set<string>, key: string): boolean {
  if (seen.has(key)) {
    return false;
  }
  seen.add(key);
  return true;
}

function passwordRole(field: CapturedPasswordField): "new" | "current" | "unknown" {
  const autocomplete = (field.autocomplete ?? "").toLowerCase();
  const hint = `${autocomplete} ${field.hint ?? ""}`;
  if (autocomplete.includes("new-password") || NEW_PASSWORD_HINT.test(hint)) {
    return "new";
  }
  if (autocomplete.includes("current-password") || CURRENT_PASSWORD_HINT.test(hint)) {
    return "current";
  }
  return "unknown";
}

function repeatedValue(values: string[]): string {
  const counts = new Map<string, number>();
  for (const value of values) {
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  let chosen = values[0] ?? "";
  let best = 0;
  for (const value of values) {
    const count = counts.get(value) ?? 0;
    if (count > best) {
      best = count;
      chosen = value;
    }
  }
  return best >= 2 ? chosen : (values[0] ?? "");
}

/**
 * Reads old/new/confirm password fields. A value typed twice is the new
 * password and the one typed once is the current password. Labeled fields
 * win over that pattern. A single password field stays a login password.
 */
export function resolveCapturedPasswords(fields: CapturedPasswordField[]): {
  password: string;
  newPassword: string;
} {
  const filled = fields.filter((field) => (field.value ?? "").length > 0);
  const tagged = filled.map((field) => ({ ...field, role: passwordRole(field) }));
  const newFields = tagged.filter((field) => field.role === "new");
  const currentFields = tagged.filter((field) => field.role === "current");

  if (newFields.length > 0) {
    return {
      password: currentFields[0]?.value ?? "",
      newPassword: repeatedValue(newFields.map((field) => field.value)),
    };
  }

  const counts = new Map<string, number>();
  for (const field of tagged) {
    counts.set(field.value, (counts.get(field.value) ?? 0) + 1);
  }
  const duplicated = [...counts.entries()]
    .filter(([, count]) => count >= 2)
    .map(([value]) => value);
  const singles = [...counts.entries()].filter(([, count]) => count === 1).map(([value]) => value);
  if (duplicated.length === 1 && singles.length === 1) {
    return { password: singles[0], newPassword: duplicated[0] };
  }
  return { password: tagged[0]?.value ?? "", newPassword: "" };
}

export type CapturedLogin = {
  username: string;
  password: string;
  newPassword: string;
  /**
   * Password fields were on the page, and none of them belong to an account
   * login. Callers must not reuse a login captured earlier.
   */
  blocked?: boolean;
};

const PASSWORD_HINT = /password|passwd|密码|密碼/i;
const USERNAME_HINT =
  /user|email|e-mail|login|account|identifier|loginfmt|phone|mobile|tel|手机|邮箱|邮件|账号|帐号|账户|用户名|用户/i;
const SEARCH_HINT = /search|query|\bq\b|find|filter|搜索|查找/i;
const COMMENT_HINT = /评论|留言|comment/i;
const CODE_HINT = /captcha|otp|one-time|totp|验证码|校验码|短信码|动态码|短信|sms/i;
const COUPON_HINT = /coupon|promo|voucher|优惠|折扣码|兑换码|兑换券/i;
const SKIPPED_USERNAME_TYPES = new Set([
  "hidden",
  "submit",
  "button",
  "checkbox",
  "radio",
  "file",
  "image",
  "search",
  "range",
  "date",
  "time",
  "color",
  "url",
]);

function nearbyLabel(field: HTMLInputElement): string {
  const previous = field.previousElementSibling?.textContent ?? "";
  const parent = field.parentElement;
  const parentText = parent && parent.childElementCount <= 4 ? (parent.textContent ?? "") : "";
  return `${previous} ${parentText}`.replace(/\s+/g, " ").trim().slice(0, 80);
}

function fieldHint(field: HTMLInputElement): string {
  const labelText = Array.from(field.labels ?? [])
    .map((node) => node.textContent ?? "")
    .join(" ");
  return `${field.name} ${field.id} ${field.placeholder} ${field.getAttribute("autocomplete") ?? ""} ${field.getAttribute("aria-label") ?? ""} ${labelText} ${nearbyLabel(field)}`;
}

function fieldValue(field: HTMLInputElement): string {
  return field.value || field.dataset?.zhLastValue || "";
}

function isSearchOrCode(field: HTMLInputElement): boolean {
  const hint = fieldHint(field);
  if (
    field.type === "search" ||
    (field.type === "number" && !USERNAME_HINT.test(hint)) ||
    SEARCH_HINT.test(hint) ||
    COMMENT_HINT.test(hint) ||
    CODE_HINT.test(hint) ||
    COUPON_HINT.test(hint)
  ) {
    return true;
  }
  let current: Element | null = field;
  while (current) {
    const role = (current.getAttribute("role") || "").toLowerCase();
    if (role === "search" || role === "searchbox") {
      return true;
    }
    current = current.parentElement;
  }
  return false;
}

function isPasswordLike(field: HTMLInputElement): boolean {
  if (field.type === "hidden" || field.disabled) {
    return false;
  }
  if (field.type === "password") {
    return true;
  }
  if (field.type !== "text" && field.type !== "") {
    return false;
  }
  return PASSWORD_HINT.test(fieldHint(field));
}

/**
 * Reads a login from the live DOM. It does not wait for field qualification or
 * the autofill poll. A password that is still `type="text"` counts. A phone or
 * numeric account box counts as the username. Old, new, and confirm boxes are
 * split into the current password and the password to store.
 */
function emptyCapture(blocked = false): CapturedLogin {
  return blocked
    ? { username: "", password: "", newPassword: "", blocked: true }
    : { username: "", password: "", newPassword: "" };
}

/**
 * `autocomplete="off"` with no login label and no account username is not a
 * login password. A field named `password` still is.
 */
function isIgnorableOffPassword(field: HTMLInputElement, pageHasUsername: boolean): boolean {
  const autocomplete = (field.getAttribute("autocomplete") ?? "").toLowerCase();
  if (autocomplete !== "off" || pageHasUsername) {
    return false;
  }
  const hint = fieldHint(field);
  return (
    !PASSWORD_HINT.test(hint) && !CURRENT_PASSWORD_HINT.test(hint) && !NEW_PASSWORD_HINT.test(hint)
  );
}

export function readCapturedLogin(root: ParentNode): CapturedLogin {
  const inputs = Array.from(root.querySelectorAll<HTMLInputElement>("input"));
  const passwordFields = inputs.filter(isPasswordLike);
  if (passwordFields.some((field) => isNonAccountSecretHint(fieldHint(field)))) {
    return emptyCapture(true);
  }
  const passwordFieldSet = new Set(passwordFields);
  const candidates = inputs.filter(
    (field) =>
      !passwordFieldSet.has(field) &&
      !field.disabled &&
      !SKIPPED_USERNAME_TYPES.has(field.type) &&
      !isSearchOrCode(field),
  );

  const looksLikeUsername = (field: HTMLInputElement) => {
    const autocomplete = (field.getAttribute("autocomplete") ?? "").toLowerCase();
    return (
      field.type === "email" ||
      field.type === "tel" ||
      autocomplete.includes("username") ||
      autocomplete.includes("email") ||
      autocomplete.includes("tel") ||
      USERNAME_HINT.test(fieldHint(field))
    );
  };
  const firstPassword = inputs.find(isPasswordLike);
  const beforePassword = firstPassword
    ? candidates.filter(
        (field) =>
          (field.compareDocumentPosition(firstPassword) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
      )
    : candidates;
  const pool = beforePassword.length > 0 ? beforePassword : candidates;
  const hinted = pool.filter(looksLikeUsername);
  const chosen =
    hinted.length > 0 ? hinted[hinted.length - 1] : pool.length === 1 ? pool[0] : undefined;
  let username = chosen ? fieldValue(chosen) : "";
  if (!username) {
    const hidden = inputs.find(
      (field) =>
        field.type === "hidden" && USERNAME_HINT.test(fieldHint(field)) && fieldValue(field),
    );
    if (hidden) {
      username = fieldValue(hidden);
    }
  }

  const accountPasswords = passwordFields.filter(
    (field) => !isIgnorableOffPassword(field, username.length > 0),
  );
  if (passwordFields.length > 0 && accountPasswords.length === 0) {
    return emptyCapture(true);
  }
  const resolved = resolveCapturedPasswords(
    accountPasswords.map((field) => ({
      value: fieldValue(field),
      autocomplete: field.getAttribute("autocomplete"),
      hint: fieldHint(field),
    })),
  );

  return { username, password: resolved.password, newPassword: resolved.newPassword };
}

const LOGIN_CONTROL =
  /登录|登陆|登入|sign[\s-]*in|log[\s-]*in|submit|continue|next|change[\s-]*password|修改密码|更新密码|重置密码|下一步|继续/i;

const LOGIN_PAGE = /登录|登陆|登入|sign[\s-]*in|log[\s-]*in/i;
const SETTINGS_PAGE = /设置|偏好|settings|preferences/i;
const REGISTER_PAGE = /注册|登記|sign[\s-]*up|register|signup|create[\s-]*account/i;
const POST_LOGIN_PAGE = /控制台|仪表盘|概览|工作台|dashboard|console|workspace|overview/i;
const CONFIRM_PASSWORD_HINT =
  /确认密码|确认新密码|重复密码|再次输入|confirm[-_\s]*password|retype|repeat[-_\s]*password|pwdcheck/i;

/** How long after a real submit a navigation or a vanished form still counts as success. */
export const LOGIN_SUCCESS_WINDOW_MS = 2500;

/** Same site and account stay quiet after one prompt. */
export const ACCOUNT_PROMPT_COOLDOWN_MS = 120_000;

export type LoginSurface = {
  url: string;
  title: string;
  buttonText: string;
  hasUsernameField: boolean;
  hasPasswordField: boolean;
  hasCurrentPassword: boolean;
  hasNewPassword: boolean;
  hasConfirmPassword: boolean;
  passwordCount: number;
  blocked: boolean;
  inDialog: boolean;
  /** False inside an iframe. A change-password prompt requires the top page. */
  topLevel: boolean;
};

export function isSettingsPage(url: string, title: string): boolean {
  const text = `${url} ${title}`;
  return SETTINGS_PAGE.test(text) && !LOGIN_PAGE.test(text);
}

/**
 * A login is one password field on a login page, or one password field next
 * to a username, and not a dialog, a settings page, or a page the user is
 * already using. Registration and password-change forms are not logins.
 */
export function isLoginSurface(surface: LoginSurface): boolean {
  if (
    surface.blocked ||
    surface.inDialog ||
    surface.passwordCount !== 1 ||
    !surface.hasPasswordField ||
    isSettingsPage(surface.url, surface.title) ||
    isRegistrationSurface(surface) ||
    isAmbiguousPasswordChange(surface)
  ) {
    return false;
  }
  const pageText = `${surface.url} ${surface.title}`;
  if (POST_LOGIN_PAGE.test(pageText) && !LOGIN_PAGE.test(pageText)) {
    return false;
  }
  if (surface.hasUsernameField) {
    return true;
  }
  return LOGIN_PAGE.test(`${pageText} ${surface.buttonText}`);
}

/**
 * Current password, new password, and confirm password, with a username, on
 * the top-level page. Two boxes, a dialog, or an iframe is not explicit.
 */
export function isChangePasswordSurface(surface: LoginSurface): boolean {
  return (
    surface.topLevel &&
    !surface.blocked &&
    !surface.inDialog &&
    surface.hasUsernameField &&
    surface.passwordCount === 3 &&
    surface.hasCurrentPassword &&
    surface.hasNewPassword &&
    surface.hasConfirmPassword
  );
}

function isRegistrationSurface(surface: LoginSurface): boolean {
  const text = `${surface.url} ${surface.title} ${surface.buttonText}`;
  if (REGISTER_PAGE.test(text) && !LOGIN_PAGE.test(text)) {
    return true;
  }
  return surface.passwordCount >= 2 && !surface.hasCurrentPassword;
}

function isAmbiguousPasswordChange(surface: LoginSurface): boolean {
  if (isChangePasswordSurface(surface)) {
    return false;
  }
  return (
    surface.passwordCount >= 2 && (surface.hasCurrentPassword || surface.hasNewPassword)
  );
}

export function captureCanPrompt(
  surface: LoginSurface,
  capture: { password?: string | null; newPassword?: string | null },
): "login" | "change" | null {
  const current = trimSecret(capture.password);
  const next = trimSecret(capture.newPassword);
  if (isChangePasswordSurface(surface)) {
    if (current.length > 0 && next.length > 0 && current !== next) {
      return "change";
    }
    return null;
  }
  if (
    isRegistrationSurface(surface) ||
    isAmbiguousPasswordChange(surface) ||
    !isLoginSurface(surface) ||
    (current.length === 0 && next.length === 0)
  ) {
    return null;
  }
  return "login";
}

export function accountPromptKey(origin: string, username: string): string {
  return `${origin}|${trimUsername(username).toLowerCase()}`;
}

export function accountPromptIsCooling(until: number | undefined, now: number): boolean {
  return until != null && until > now;
}

/**
 * Submit, Enter in a field, or a login button. Page hide and in-page
 * navigation are not a submit; they are only a success signal after one.
 */
export function eventCommitsLogin(event: Event): boolean {
  if (event.type === "submit") {
    return true;
  }
  if (event.type === "keydown" && (event as KeyboardEvent).key === "Enter") {
    const target = event.target;
    if (target instanceof HTMLInputElement) {
      if (target.type === "search" || target.type === "number" || isSearchOrCode(target)) {
        return false;
      }
      return true;
    }
  } else if (event.type !== "click" && event.type !== "pointerdown") {
    return false;
  }
  const target = event.target;
  if (!(target instanceof Element)) {
    return false;
  }
  const control = target.closest("button, [type='submit'], [role='button']");
  if (!control) {
    return false;
  }
  const label = `${control.textContent ?? ""} ${(control as HTMLInputElement).value ?? ""} ${
    control.getAttribute("aria-label") ?? ""
  }`
    .replace(/\s+/g, " ")
    .trim();
  // An icon-only submit is the form's own button. A labeled button commits
  // only when the label is a login or a password change. Save, confirm, and
  // a generic button inside a password form do not.
  if (control.getAttribute("type") === "submit" && label.length === 0) {
    return true;
  }
  return LOGIN_CONTROL.test(label);
}

function looksLikeUsernameField(field: HTMLInputElement): boolean {
  if (isPasswordLike(field) || field.disabled || SKIPPED_USERNAME_TYPES.has(field.type)) {
    return false;
  }
  if (isSearchOrCode(field)) {
    return false;
  }
  const autocomplete = (field.getAttribute("autocomplete") ?? "").toLowerCase();
  return (
    field.type === "email" ||
    field.type === "tel" ||
    autocomplete.includes("username") ||
    autocomplete.includes("email") ||
    autocomplete.includes("tel") ||
    USERNAME_HINT.test(fieldHint(field))
  );
}

function passwordFieldRole(field: HTMLInputElement): "new" | "current" | "unknown" {
  return passwordRole({
    value: field.value,
    autocomplete: field.getAttribute("autocomplete"),
    hint: fieldHint(field),
  });
}

/** What kind of secret the page is showing, before any decision to prompt. */
export function readLoginSurface(
  root: ParentNode,
  page: { url?: string | null; title?: string | null; topLevel?: boolean } = {},
): LoginSurface {
  const captured = readCapturedLogin(root);
  const inputs = Array.from(root.querySelectorAll<HTMLInputElement>("input"));
  const passwords = inputs.filter((field) => isPasswordLike(field) && !field.disabled);
  const accountPasswords = passwords.filter(
    (field) => !isNonAccountSecretHint(fieldHint(field)) && !isIgnorableOffPassword(field, false),
  );
  const roles = accountPasswords.map(passwordFieldRole);
  const passwordFlags = passwordChangeFlags(accountPasswords, roles);
  const inDialog =
    passwords.length > 0 &&
    passwords.every(
      (field) =>
        field.closest("[role='dialog'], [role='alertdialog'], [aria-modal='true']") != null,
    );
  const buttonText = Array.from(root.querySelectorAll("button, [type='submit'], [role='button']"))
    .map((node) => node.textContent || (node as HTMLInputElement).value || "")
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
  return {
    url: page.url ?? "",
    title: page.title ?? "",
    buttonText,
    hasUsernameField: inputs.some(looksLikeUsernameField),
    hasPasswordField: !captured.blocked && accountPasswords.length > 0,
    hasCurrentPassword: passwordFlags.hasCurrentPassword,
    hasNewPassword: passwordFlags.hasNewPassword,
    hasConfirmPassword: passwordFlags.hasConfirmPassword,
    passwordCount: accountPasswords.length,
    blocked: captured.blocked === true,
    inDialog,
    topLevel: page.topLevel !== false,
  };
}

function passwordChangeFlags(
  fields: HTMLInputElement[],
  roles: Array<"new" | "current" | "unknown">,
): { hasCurrentPassword: boolean; hasNewPassword: boolean; hasConfirmPassword: boolean } {
  const newCount = roles.filter((role) => role === "new").length;
  let hasCurrentPassword = roles.includes("current");
  let hasNewPassword = newCount > 0;
  let hasConfirmPassword =
    fields.some((field) => CONFIRM_PASSWORD_HINT.test(fieldHint(field))) ||
    (hasCurrentPassword && newCount >= 2);

  const values = fields.map((field) => fieldValue(field)).filter((value) => value.length > 0);
  if (fields.length === 3 && values.length === 3) {
    const counts = new Map<string, number>();
    for (const value of values) {
      counts.set(value, (counts.get(value) ?? 0) + 1);
    }
    const tallies = [...counts.values()];
    if (counts.size === 2 && tallies.includes(1) && tallies.includes(2)) {
      hasCurrentPassword = true;
      hasNewPassword = true;
      hasConfirmPassword = true;
    }
  }

  return { hasCurrentPassword, hasNewPassword, hasConfirmPassword };
}

/** The login form is gone. A blocked secret that replaced it is not success. */
export function loginFormGone(root: ParentNode): boolean {
  const surface = readLoginSurface(root);
  if (surface.blocked) {
    return false;
  }
  return !surface.hasPasswordField;
}
