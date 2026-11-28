import {
  formatTotpOrder,
  parseTotpOrder,
  TOTP_ORDER_FIELD,
} from "@bitwarden/common/vault/utils/totp-order-field";

export const AuthenticatorKinds = Object.freeze({
  Totp: "totp",
  Hotp: "hotp",
  Steam: "steam",
} as const);

export type AuthenticatorKind = (typeof AuthenticatorKinds)[keyof typeof AuthenticatorKinds];

/** Extra fields stored in the encrypted notes so they round-trip without a server schema change. */
export type AuthenticatorMeta = {
  kind: AuthenticatorKind;
  host: string;
  tags: string[];
  counter: number;
  /** Set when the entry is in the trash. Null means it is in the live list. */
  deletedAt: string | null;
};

const SENTINEL = "[[bwmeta:1]]";

/** Form fields. Anything else in the trailer, including zh.totp.order, is preserved. */
const KNOWN_META_KEYS = new Set(["kind", "host", "tags", "counter", "deletedAt"]);

export type AuthenticatorNotesExtras = Record<string, unknown>;

export function defaultAuthenticatorMeta(): AuthenticatorMeta {
  return { kind: AuthenticatorKinds.Totp, host: "", tags: [], counter: 0, deletedAt: null };
}

export function parseTagList(value: string): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const part of value.split(/[,，]/)) {
    const tag = part.trim();
    const key = tag.toLowerCase();
    if (!tag || seen.has(key)) {
      continue;
    }
    seen.add(key);
    tags.push(tag);
  }
  return tags;
}

/**
 * A 5-digit TOTP must keep an explicit trailer. Older Steam entries used digits === 5
 * with no trailer, and a missing trailer is still read as Steam.
 */
export function shouldPersistMeta(meta: AuthenticatorMeta, digits: number): boolean {
  return (
    meta.kind !== AuthenticatorKinds.Totp ||
    digits === 5 ||
    meta.host !== "" ||
    meta.tags.length > 0 ||
    meta.counter > 0 ||
    meta.deletedAt != null
  );
}

export function splitAuthenticatorNotes(notes: string): {
  text: string;
  meta: AuthenticatorMeta;
  hasTrailer: boolean;
  /** Trailer keys the notes field does not edit. Never render these in the notes UI. */
  extras: AuthenticatorNotesExtras;
} {
  const empty = { text: notes, meta: defaultAuthenticatorMeta(), hasTrailer: false, extras: {} };
  const index = notes.indexOf(SENTINEL);
  if (index < 0) {
    return empty;
  }
  const text = notes.slice(0, index).trim();
  try {
    const parsed = JSON.parse(notes.slice(index + SENTINEL.length)) as unknown;
    if (parsed == null || typeof parsed !== "object" || Array.isArray(parsed)) {
      return empty;
    }
    return { text, meta: sanitizeMeta(parsed), hasTrailer: true, extras: extrasFrom(parsed) };
  } catch {
    return empty;
  }
}

export function joinAuthenticatorNotes(
  text: string,
  meta: AuthenticatorMeta,
  digits: number,
  extras?: AuthenticatorNotesExtras,
): string {
  const body = text.trim();
  const compact = { ...compactMeta(meta), ...extrasFrom(extras) };
  if (Object.keys(compact).length === 0 && !shouldPersistMeta(meta, digits)) {
    return body;
  }
  const trailer = `${SENTINEL}${JSON.stringify(compact)}`;
  return body ? `${body}\n${trailer}` : trailer;
}

/** Decimal order stored in the notes trailer, the value Android sorts by. */
export function orderFromNotesExtras(
  extras: AuthenticatorNotesExtras | null | undefined,
): number | null {
  const raw = extras?.[TOTP_ORDER_FIELD];
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return raw;
  }
  if (typeof raw === "string") {
    return parseTotpOrder(raw);
  }
  return null;
}

/** Copies preserved trailer keys and sets zh.totp.order to the shared decimal form. */
export function notesExtrasWithOrder(
  extras: AuthenticatorNotesExtras | null | undefined,
  order: number,
): AuthenticatorNotesExtras {
  return { ...extrasFrom(extras), [TOTP_ORDER_FIELD]: formatTotpOrder(order) };
}

/** Digits === 5 with no trailer is the Steam entry this form used to save. */
export function kindFromStored(
  meta: AuthenticatorMeta,
  hasTrailer: boolean,
  digits: number,
): AuthenticatorKind {
  if (!hasTrailer && digits === 5) {
    return AuthenticatorKinds.Steam;
  }
  return meta.kind;
}

function extrasFrom(value: unknown): AuthenticatorNotesExtras {
  if (value == null || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }
  const extras: AuthenticatorNotesExtras = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (KNOWN_META_KEYS.has(key) || key === "__proto__" || key === "constructor") {
      continue;
    }
    const safe = jsonClone(raw);
    if (safe !== undefined) {
      extras[key] = safe;
    }
  }
  return extras;
}

function jsonClone(value: unknown): unknown | undefined {
  if (value === undefined || typeof value === "function" || typeof value === "symbol") {
    return undefined;
  }
  try {
    return JSON.parse(JSON.stringify(value)) as unknown;
  } catch {
    return undefined;
  }
}

function compactMeta(meta: AuthenticatorMeta): Record<string, unknown> {
  const compact: Record<string, unknown> = {};
  if (meta.kind !== AuthenticatorKinds.Totp) {
    compact.kind = meta.kind;
  }
  if (meta.host) {
    compact.host = meta.host;
  }
  if (meta.tags.length > 0) {
    compact.tags = meta.tags;
  }
  if (meta.counter > 0) {
    compact.counter = meta.counter;
  }
  if (meta.deletedAt) {
    compact.deletedAt = meta.deletedAt;
  }
  return compact;
}

function sanitizeMeta(value: unknown): AuthenticatorMeta {
  const meta = defaultAuthenticatorMeta();
  if (value == null || typeof value !== "object") {
    return meta;
  }
  const record = value as Record<string, unknown>;
  if (record.kind === AuthenticatorKinds.Hotp || record.kind === AuthenticatorKinds.Steam) {
    meta.kind = record.kind;
  }
  if (typeof record.host === "string") {
    meta.host = record.host.trim().toLowerCase();
  }
  if (Array.isArray(record.tags)) {
    meta.tags = parseTagList(record.tags.filter((tag) => typeof tag === "string").join(","));
  }
  if (
    typeof record.counter === "number" &&
    Number.isInteger(record.counter) &&
    record.counter > 0
  ) {
    meta.counter = record.counter;
  }
  if (typeof record.deletedAt === "string" && !Number.isNaN(Date.parse(record.deletedAt))) {
    meta.deletedAt = record.deletedAt;
  }
  return meta;
}
