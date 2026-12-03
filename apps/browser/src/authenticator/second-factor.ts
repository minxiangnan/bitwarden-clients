import { CipherType } from "@bitwarden/common/vault/enums";

import { isGroupCatalog } from "./authenticator-groups";
import { hostFromUri, linkedCipherId } from "./authenticator-link";
import { entryMatchesHost } from "./authenticator-match";
import { AuthenticatorEntryView } from "./authenticator.models";

/** 14px shield and clock. Stroke is the terracotta primary, not black or system blue. */
export const SECOND_FACTOR_MARK_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path fill="none" stroke="#C2552D" stroke-width="1.4" stroke-linejoin="round" d="M8 1.6 13 3.6v3.8c0 3-2 4.9-5 6-3-1.1-5-3-5-6V3.6L8 1.6z"/><circle cx="8" cy="8.1" r="2.15" fill="#FFFDF9" stroke="#C2552D" stroke-width="1.2"/><path fill="none" stroke="#C2552D" stroke-width="1.2" stroke-linecap="round" d="M8 6.8V8.1l1 .7"/></svg>';

type SecondFactorCipher = {
  id?: unknown;
  type: number;
  login?: {
    totp?: string | null;
    username?: string | null;
    uris?: readonly ({ uri?: string | null } | null)[] | null;
  } | null;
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
    if (cipher.type !== CipherType.Login || id === "") {
      continue;
    }
    if (cipher.login?.totp?.trim() || linked.has(id) || matchesAccount(cipher, live)) {
      ids.add(id);
    }
  }
  return ids;
}

function matchesAccount(
  cipher: SecondFactorCipher,
  entries: readonly AuthenticatorEntryView[],
): boolean {
  const username = cipher.login?.username?.trim().toLowerCase() ?? "";
  if (username.length < 2) {
    return false;
  }
  const hosts = hostsOf(cipher);
  if (hosts.length === 0) {
    return false;
  }
  return entries.some((entry) => {
    const bound = entry.loginCipherId || linkedCipherId(entry);
    if (bound && bound !== cipher.id) {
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

function hostsOf(cipher: SecondFactorCipher): string[] {
  const hosts: string[] = [];
  for (const item of cipher.login?.uris ?? []) {
    const host = hostFromUri(item?.uri);
    if (host && !hosts.includes(host)) {
      hosts.push(host);
    }
  }
  return hosts;
}
