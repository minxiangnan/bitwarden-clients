import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherViewLike } from "@bitwarden/common/vault/utils/cipher-view-like-utils";
import { isGenericPassword } from "@bitwarden/common/vault/utils/generic-password";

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

/** Trim ordinary and ideographic spaces. Passwords are never passed through this. */
export function trimUsername(value: string | null | undefined): string {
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
  return cipher.login?.password ?? "";
}

/**
 * The password a prompt would write. A new-password field wins. When the
 * current and new values are both present and equal, nothing changed.
 */
export function passwordToStore(
  password: string | null | undefined,
  newPassword: string | null | undefined,
): string | null {
  const current = password ?? "";
  const next = newPassword ?? "";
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
 * Without a username, a change-password form (old plus new) prefers logins
 * whose current password is the old one; otherwise every login whose password
 * differs is listed so the user can pick. A single password that is already
 * stored is not a prompt.
 */
export function decideLoginPrompt(input: {
  ciphers: LoginPromptCipher[];
  username?: string | null;
  password?: string | null;
  newPassword?: string | null;
}): LoginPromptDecision {
  const next = passwordToStore(input.password, input.newPassword);
  if (next == null) {
    return { action: "none" };
  }

  const logins = input.ciphers.filter(participates);
  const entered = trimUsername(input.username);
  if (entered) {
    const sameUser = logins.filter((cipher) => usernamesMatch(cipher.login?.username, entered));
    if (sameUser.length === 0) {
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

  if (logins.length === 0) {
    return { action: "save", username: "", password: next };
  }

  const current = input.password ?? "";
  const distinctNewPassword =
    (input.newPassword ?? "").length > 0 && input.newPassword !== input.password;
  if (!distinctNewPassword) {
    if (logins.some((cipher) => storedPassword(cipher) === next)) {
      return { action: "none" };
    }
    return {
      action: "update",
      cipherIds: logins.map((cipher) => cipher.id).filter((id): id is string => !!id),
      password: next,
    };
  }

  let candidates = logins.filter((cipher) => storedPassword(cipher) !== next);
  if (current.length > 0) {
    const oldMatches = candidates.filter((cipher) => storedPassword(cipher) === current);
    if (oldMatches.length > 0) {
      candidates = oldMatches;
    }
  }
  if (candidates.length === 0) {
    return { action: "none" };
  }
  return {
    action: "update",
    cipherIds: candidates.map((cipher) => cipher.id).filter((id): id is string => !!id),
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
