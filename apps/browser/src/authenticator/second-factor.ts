import { CipherType } from "@bitwarden/common/vault/enums";

import { isGroupCatalog } from "./authenticator-groups";
import { hostFromUri, linkedCipherId } from "./authenticator-link";
import { entryMatchesHost } from "./authenticator-match";
import { AuthenticatorEntryView } from "./authenticator.models";

/** 14px shield and clock. Stroke is the terracotta primary, not black or system blue. */
export const SECOND_FACTOR_MARK_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path fill="none" stroke="#C2552D" stroke-width="1.4" stroke-linejoin="round" d="M8 1.6 13 3.6v3.8c0 3-2 4.9-5 6-3-1.1-5-3-5-6V3.6L8 1.6z"/><circle cx="8" cy="8.1" r="2.15" fill="#FFFDF9" stroke="#C2552D" stroke-width="1.2"/><path fill="none" stroke="#C2552D" stroke-width="1.2" stroke-linecap="round" d="M8 6.8V8.1l1 .7"/></svg>';

type SecondFactorLogin = {
  totp?: string | null;
  username?: string | null;
  uris?: readonly ({ uri?: string | null } | null)[] | null;
};

/**
 * A full cipher keeps login on `login` and a numeric type. A vault list row
 * keeps the same fields on `type.login`. Other list types are ignored.
 */
type SecondFactorCipher = {
  id?: unknown;
  type?: unknown;
  login?: unknown;
};

/**
 * Login ids that have a TOTP secret, a linked authenticator row, or one
 * authenticator whose account and host match this login.
 * Call once per list update. A row then checks the set.
 */
export function secondFactorCipherIds(
  ciphers: readonly SecondFactorCipher[],
  entries: readonly AuthenticatorEntryView[],
): ReadonlySet<string> {
  const live = entries.filter(
    (entry) =>
      entry.deletedAt == null &&
      !entry.undecryptable &&
      !isGroupCatalog(entry) &&
      !!entry.secret?.trim(),
  );
  const linked = new Set<string>();
  for (const entry of live) {
    const id = entry.loginCipherId || linkedCipherId(entry);
    if (id) {
      linked.add(id);
    }
  }
  const ids = new Set<string>();
  for (const cipher of ciphers) {
    const id = cipher.id == null ? "" : String(cipher.id);
    const login = loginOf(cipher);
    if (login == null || id === "") {
      continue;
    }
    if (login.totp?.trim() || linked.has(id) || matchesAccount(cipher, login, live)) {
      ids.add(id);
    }
  }
  return ids;
}

/** Login fields from either a full cipher or a vault list row. */
function loginOf(cipher: SecondFactorCipher): SecondFactorLogin | null {
  const type = cipher.type;
  if (typeof type === "number") {
    return type === CipherType.Login ? asLogin(cipher.login) : null;
  }
  if (type != null && typeof type === "object" && "login" in type) {
    return asLogin(type.login);
  }
  return null;
}

function asLogin(value: unknown): SecondFactorLogin {
  if (value == null || typeof value !== "object") {
    return {};
  }
  return value as SecondFactorLogin;
}

function matchesAccount(
  cipher: SecondFactorCipher,
  login: SecondFactorLogin,
  entries: readonly AuthenticatorEntryView[],
): boolean {
  const username = login.username?.trim().toLowerCase() ?? "";
  if (username.length < 2) {
    return false;
  }
  const hosts = hostsOf(login);
  if (hosts.length === 0) {
    return false;
  }
  return entries.some((entry) => {
    const bound = entry.loginCipherId || linkedCipherId(entry);
    if (bound && bound !== String(cipher.id)) {
      return false;
    }
    const name = entry.name.trim().toLowerCase();
    const title = (entry.loginTitle ?? "").trim().toLowerCase();
    if (name !== username && title !== username) {
      return false;
    }
    return hosts.some((host) => entryMatchesHost(entry, host));
  });
}

function hostsOf(login: SecondFactorLogin): string[] {
  const hosts: string[] = [];
  for (const item of login.uris ?? []) {
    const host = hostFromUri(item?.uri);
    if (host && !hosts.includes(host)) {
      hosts.push(host);
    }
  }
  return hosts;
}
