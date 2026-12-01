import { isGroupCatalog } from "./authenticator-groups";
import { AuthenticatorKind, AuthenticatorKinds } from "./authenticator-meta";
import {
  isValidTotpSecret,
  normalizeTotpSecret,
  parseOtpAuthUri,
  toOtpAuthUri,
} from "./authenticator-otpauth";
import {
  AuthenticatorAlgorithm,
  AuthenticatorEntryView,
  DEFAULT_AUTHENTICATOR_DIGITS,
  DEFAULT_AUTHENTICATOR_PERIOD,
} from "./authenticator.models";
import { secretKey } from "./totp-order";

/**
 * Notes-trailer key. The authenticator API has no login column, so a standalone
 * row records the one cipher it is bound to here. See docs/zh-authenticator-link.md.
 */
export const TOTP_LOGIN_LINK = "zh.totp.login";

/** Visible id for a login whose `login.totp` is the authenticator entry. */
export const LOGIN_ENTRY_PREFIX = "cipher-";

export type LoginTotpRecord = {
  cipherId: string;
  /** Cipher name. Used as the issuer when the secret has none, and as the jump-back label. */
  title: string;
  username: string;
  totp: string;
  host: string;
};

export type TotpMaterial = {
  name: string;
  issuer: string;
  secret: string;
  algorithm: AuthenticatorAlgorithm;
  digits: number;
  period: number;
  kind: AuthenticatorKind;
  counter: number;
};

export type LoginTotpCard =
  | { linked: false }
  | {
      linked: true;
      /** Null until the login has been saved and has an id. */
      entryId: string | null;
      name: string;
      issuer: string;
      secret: string;
      period: number;
      algorithm: string;
      digits: number;
      /** Value already stored on the login. Code generation uses this. */
      source: string;
      /** Visible note. Empty until the browser service overlays the stored note. */
      notes: string;
    };

export type LinkStampPlan = {
  entryId: string;
  /** Null removes `zh.totp.login`. A string sets it to that cipher. */
  cipherId: string | null;
  /** Rewrite the standalone secret so it matches the login. The login wins. */
  alignSecret: boolean;
};

export function isLoginBackedId(id: string | null | undefined): boolean {
  return typeof id === "string" && id.startsWith(LOGIN_ENTRY_PREFIX);
}

export function cipherIdFromEntryId(id: string): string {
  return id.slice(LOGIN_ENTRY_PREFIX.length);
}

export function loginEntryId(cipherId: string): string {
  return `${LOGIN_ENTRY_PREFIX}${cipherId}`;
}

/** Copies unknown trailer keys. Pass null to remove the login binding. */
export function notesExtrasWithLogin(
  extras: Record<string, unknown> | null | undefined,
  cipherId: string | null,
): Record<string, unknown> {
  const next: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(extras ?? {})) {
    if (key === "__proto__" || key === "constructor" || key === TOTP_LOGIN_LINK) {
      continue;
    }
    next[key] = value;
  }
  if (cipherId) {
    next[TOTP_LOGIN_LINK] = cipherId;
  }
  return next;
}

export function linkedCipherId(entry: {
  notesExtras?: Record<string, unknown> | null;
}): string | null {
  const value = entry.notesExtras?.[TOTP_LOGIN_LINK];
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed || null;
}

export function hostFromUri(uri: string | null | undefined): string {
  if (!uri?.trim()) {
    return "";
  }
  const trimmed = uri.trim();
  try {
    const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    return new URL(withScheme).hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return "";
  }
}

/** Reads a login totp into the fields the authenticator list shows. */
export function materialFromLogin(login: LoginTotpRecord): TotpMaterial | null {
  const raw = login.totp?.trim() ?? "";
  if (!raw) {
    return null;
  }
  const parsed = parseOtpAuthUri(raw);
  const username = login.username.trim();
  const title = login.title.trim();
  if (parsed) {
    return {
      ...parsed,
      name: parsed.name || username || title || "TOTP",
      issuer: parsed.issuer || title,
    };
  }
  const secret = normalizeTotpSecret(raw);
  if (!isValidTotpSecret(secret)) {
    return null;
  }
  return {
    name: username || title || "TOTP",
    issuer: title,
    secret,
    algorithm: "SHA1",
    digits: DEFAULT_AUTHENTICATOR_DIGITS,
    period: DEFAULT_AUTHENTICATOR_PERIOD,
    kind: AuthenticatorKinds.Totp,
    counter: 0,
  };
}

export function describeLoginTotp(
  totp: string,
  fallback: { username: string; siteName: string; cipherId: string | null },
): LoginTotpCard {
  const material = materialFromLogin({
    cipherId: fallback.cipherId ?? "",
    title: fallback.siteName,
    username: fallback.username,
    totp,
    host: "",
  });
  if (!material) {
    return { linked: false };
  }
  return {
    linked: true,
    entryId: fallback.cipherId ? loginEntryId(fallback.cipherId) : null,
    name: material.name,
    issuer: material.issuer,
    secret: material.secret,
    period: material.period,
    algorithm: material.algorithm,
    digits: material.digits,
    source: totp.trim(),
    notes: "",
  };
}

/**
 * A login with a totp is the visible entry. A standalone row is hidden when its
 * secret matches one of those logins, or when `zh.totp.login` points at one.
 * Nothing is deleted. Catalog and undecryptable rows stay.
 */
/** Stable key for the rows the list renders. Countdown ticks are not part of it. */
export function authenticatorRowsKey(entries: readonly AuthenticatorEntryView[]): string {
  let key = "";
  for (const entry of entries) {
    key += [
      entry.id,
      entry.loginCipherId ?? "",
      entry.loginTitle ?? "",
      entry.name,
      entry.issuer,
      entry.secret,
      entry.notes,
      entry.sortOrder,
      entry.deletedAt ?? "",
      entry.undecryptable ? "1" : "0",
    ].join("\u001f");
    key += "\u001e";
  }
  return key;
}

export function composeAuthenticatorEntries(
  apiEntries: readonly AuthenticatorEntryView[],
  logins: readonly LoginTotpRecord[],
): AuthenticatorEntryView[] {
  const projected: AuthenticatorEntryView[] = [];
  const loginIds = new Set<string>();
  const secrets = new Set<string>();
  for (const login of logins) {
    const entry = projectLogin(login, apiEntries);
    if (!entry) {
      continue;
    }
    projected.push(entry);
    loginIds.add(login.cipherId);
    secrets.add(secretKey(entry.secret));
  }
  const visibleApi = apiEntries.filter((entry) => !hiddenByLogin(entry, loginIds, secrets));
  return [...visibleApi, ...projected];
}

export function planLinkStamps(
  apiEntries: readonly AuthenticatorEntryView[],
  logins: readonly LoginTotpRecord[],
): LinkStampPlan[] {
  const materials = new Map<string, TotpMaterial>();
  const bySecret = new Map<string, string[]>();
  for (const login of logins) {
    const material = materialFromLogin(login);
    if (!material || !login.cipherId) {
      continue;
    }
    materials.set(login.cipherId, material);
    const key = secretKey(material.secret);
    const ids = bySecret.get(key) ?? [];
    ids.push(login.cipherId);
    bySecret.set(key, ids);
  }
  const plans: LinkStampPlan[] = [];
  for (const entry of apiEntries) {
    if (isGroupCatalog(entry) || entry.undecryptable || entry.deletedAt || !entry.id) {
      continue;
    }
    const linked = linkedCipherId(entry);
    if (linked) {
      const material = materials.get(linked);
      if (!material) {
        plans.push({ entryId: entry.id, cipherId: null, alignSecret: false });
        continue;
      }
      if (secretKey(entry.secret) !== secretKey(material.secret)) {
        plans.push({ entryId: entry.id, cipherId: linked, alignSecret: true });
      }
      continue;
    }
    const matches = bySecret.get(secretKey(entry.secret)) ?? [];
    if (matches.length === 1) {
      plans.push({ entryId: entry.id, cipherId: matches[0], alignSecret: false });
    }
  }
  return plans;
}

export function adoptAuthenticator(
  entry: Pick<
    AuthenticatorEntryView,
    | "name"
    | "issuer"
    | "secret"
    | "algorithm"
    | "digits"
    | "period"
    | "kind"
    | "counter"
    | "loginCipherId"
    | "loginTitle"
  >,
  cipherId: string | null,
): { otpauth: string } | { blockedTitle: string } {
  if (entry.loginCipherId && entry.loginCipherId !== cipherId) {
    return { blockedTitle: entry.loginTitle || entry.name };
  }
  return { otpauth: toOtpAuthUri(entry) };
}

/**
 * New secrets become an otpauth URI. The account defaults to the login username
 * and the issuer defaults to the website name. An otpauth that already names
 * an account keeps that name.
 */
export function createLinkedTotp(
  input: string,
  username: string,
  siteName: string,
): { otpauth: string } | { error: "invalid" } {
  const parsed = parseOtpAuthUri(input);
  if (parsed) {
    const account = accountLabel(input);
    const name = account ? parsed.name : username.trim() || parsed.name;
    return {
      otpauth: toOtpAuthUri({
        ...parsed,
        name: name || siteName.trim() || "TOTP",
        issuer: parsed.issuer || siteName.trim(),
      }),
    };
  }
  const secret = normalizeTotpSecret(input);
  if (!isValidTotpSecret(secret)) {
    return { error: "invalid" };
  }
  return {
    otpauth: toOtpAuthUri({
      name: username.trim() || siteName.trim() || "TOTP",
      issuer: siteName.trim(),
      secret,
      algorithm: "SHA1",
      digits: DEFAULT_AUTHENTICATOR_DIGITS,
      period: DEFAULT_AUTHENTICATOR_PERIOD,
      kind: AuthenticatorKinds.Totp,
      counter: 0,
    }),
  };
}

export function rankLinkCandidates<T extends AuthenticatorEntryView>(
  entries: readonly T[],
  query: string,
  hint: { host: string; username: string },
): T[] {
  const term = query.trim().toLowerCase();
  const host = hint.host.trim().toLowerCase();
  const username = hint.username.trim().toLowerCase();
  return entries
    .filter((entry) => !isGroupCatalog(entry) && !entry.undecryptable && !entry.deletedAt)
    .filter((entry) => {
      if (!term) {
        return true;
      }
      return [entry.name, entry.issuer, entry.loginTitle, entry.host, entry.notes]
        .join(" ")
        .toLowerCase()
        .includes(term);
    })
    .map((entry) => ({ entry, score: linkScore(entry, host, username) }))
    .sort((left, right) => {
      if (left.score !== right.score) {
        return right.score - left.score;
      }
      return left.entry.name.localeCompare(right.entry.name);
    })
    .map((item) => item.entry);
}

function projectLogin(
  login: LoginTotpRecord,
  apiEntries: readonly AuthenticatorEntryView[],
): AuthenticatorEntryView | null {
  const material = materialFromLogin(login);
  if (!material || !login.cipherId) {
    return null;
  }
  const donor = shadowDonor(apiEntries, login.cipherId, material.secret);
  const entry: AuthenticatorEntryView = {
    id: loginEntryId(login.cipherId),
    name: material.name,
    issuer: material.issuer,
    secret: material.secret,
    algorithm: material.algorithm,
    digits: material.digits,
    period: material.period,
    notes: donor?.notes ?? "",
    favorite: donor?.favorite ?? false,
    sortOrder: donor?.sortOrder ?? 0,
    revisionDate: donor?.revisionDate ?? "",
    creationDate: donor?.creationDate ?? "",
    undecryptable: false,
    kind: material.kind,
    host: login.host || donor?.host || "",
    tags: donor?.tags ?? [],
    counter: material.counter,
    deletedAt: null,
    notesExtras: donor?.notesExtras,
    loginCipherId: login.cipherId,
    loginTitle: login.title || login.username,
  };
  return entry;
}

function shadowDonor(
  apiEntries: readonly AuthenticatorEntryView[],
  cipherId: string,
  secret: string,
): AuthenticatorEntryView | null {
  const donors = apiEntries.filter(
    (entry) => !isGroupCatalog(entry) && !entry.undecryptable && !entry.deletedAt,
  );
  const linked = donors.find((entry) => linkedCipherId(entry) === cipherId);
  if (linked) {
    return linked;
  }
  const key = secretKey(secret);
  const sameSecret = donors
    .filter((entry) => secretKey(entry.secret) === key && linkedCipherId(entry) == null)
    .sort((left, right) => {
      if (left.revisionDate !== right.revisionDate) {
        return left.revisionDate < right.revisionDate ? 1 : -1;
      }
      return left.id < right.id ? -1 : 1;
    });
  return sameSecret[0] ?? null;
}

function hiddenByLogin(
  entry: AuthenticatorEntryView,
  loginIds: ReadonlySet<string>,
  secrets: ReadonlySet<string>,
): boolean {
  if (isGroupCatalog(entry) || entry.undecryptable) {
    return false;
  }
  const linked = linkedCipherId(entry);
  if (linked && loginIds.has(linked)) {
    return true;
  }
  return !!entry.secret && secrets.has(secretKey(entry.secret));
}

function linkScore(entry: AuthenticatorEntryView, host: string, username: string): number {
  let score = 0;
  if (host && hostMatches(entry, host)) {
    score += 4;
  }
  if (username && usernameMatches(entry, username)) {
    score += 4;
  }
  return score;
}

function hostMatches(entry: AuthenticatorEntryView, host: string): boolean {
  const fields = [entry.host, entry.issuer, entry.name, entry.loginTitle];
  return fields.some((field) => {
    const value = (field ?? "").trim().toLowerCase();
    if (!value) {
      return false;
    }
    if (value === host) {
      return true;
    }
    if (value.length < 4) {
      return false;
    }
    return value.includes(host) || host.includes(value);
  });
}

function usernameMatches(entry: AuthenticatorEntryView, username: string): boolean {
  return (
    entry.name.trim().toLowerCase() === username ||
    (entry.loginTitle ?? "").trim().toLowerCase() === username
  );
}

function accountLabel(input: string): string {
  try {
    const url = new URL(input.trim());
    const label = decodeURIComponent(url.pathname.replace(/^\//, ""));
    const separator = label.indexOf(":");
    return (separator >= 0 ? label.slice(separator + 1) : label).trim();
  } catch {
    return "";
  }
}
