import { CipherType } from "../enums/cipher-type";

import { CipherViewLike, CipherViewLikeUtils } from "./cipher-view-like-utils";

/**
 * Generic passwords are Secure Notes (type 2). The content is the notes text.
 * The trailer is the same `[[bwmeta:1]]` object the authenticator already round-trips,
 * with `zh.kind` set to `generic`. Official clients keep the note and ignore the key.
 * See docs/zh-generic-password.md.
 */
export const GENERIC_PASSWORD_SENTINEL = "[[bwmeta:1]]";
export const GENERIC_KIND_FIELD = "zh.kind";
export const GENERIC_KIND = "generic";

/**
 * Hidden authenticator group catalog. The same trailer key the authenticator
 * already hides. A vault cipher that carries it is not an item and must not
 * be counted. See docs/zh-authenticator-groups.md.
 */
export const GROUP_CATALOG_FIELD = "zh.totp.catalog";
export const GROUP_CATALOG_VALUE = "groups";

/** Chip / route value. Not a CipherType, so a stock client never sees a new item type. */
export const GENERIC_PASSWORD_FILTER = "generic" as const;

export type PopupTypeFilter = CipherType | typeof GENERIC_PASSWORD_FILTER;

export type NotesTrailer = {
  text: string;
  extras: Record<string, unknown>;
};

const SKIPPED_EXTRA_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export function splitNotesTrailer(notes: string | null | undefined): NotesTrailer {
  // A non-string notes value must not throw: one bad cipher was taking down the whole list.
  const source = typeof notes === "string" ? notes : "";
  const index = source.indexOf(GENERIC_PASSWORD_SENTINEL);
  if (index < 0) {
    return { text: source, extras: {} };
  }
  const text = source.slice(0, index).replace(/\s+$/u, "");
  try {
    const parsed = JSON.parse(source.slice(index + GENERIC_PASSWORD_SENTINEL.length)) as unknown;
    if (parsed == null || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { text: source, extras: {} };
    }
    return { text, extras: extrasFrom(parsed) };
  } catch {
    return { text: source, extras: {} };
  }
}

export function joinNotesTrailer(
  text: string,
  extras: Record<string, unknown> | null | undefined,
): string {
  const body = text.replace(/\s+$/u, "").replace(/^\s+/u, "");
  const compact = extrasFrom(extras);
  if (Object.keys(compact).length === 0) {
    return body;
  }
  const trailer = `${GENERIC_PASSWORD_SENTINEL}${JSON.stringify(compact)}`;
  return body ? `${body}\n${trailer}` : trailer;
}

/** Writes `zh.kind=generic` and keeps every other trailer key, including `zh.totp.*`. */
export function genericPasswordNotes(content: string, previous?: string | null): string {
  const extras = splitNotesTrailer(previous).extras;
  extras[GENERIC_KIND_FIELD] = GENERIC_KIND;
  return joinNotesTrailer(content, extras);
}

export function genericPasswordContent(notes: string | null | undefined): string {
  return splitNotesTrailer(notes).text;
}

export function isGenericPassword(cipher: CipherViewLike): boolean {
  return (
    CipherViewLikeUtils.getType(cipher) === CipherType.SecureNote &&
    splitNotesTrailer(CipherViewLikeUtils.getNotes(cipher)).extras[GENERIC_KIND_FIELD] ===
      GENERIC_KIND
  );
}

/** True when the notes trailer marks the hidden group catalog. */
export function isGroupCatalogCipher(cipher: CipherViewLike): boolean {
  return (
    splitNotesTrailer(CipherViewLikeUtils.getNotes(cipher)).extras[GROUP_CATALOG_FIELD] ===
    GROUP_CATALOG_VALUE
  );
}

/** First non-empty line, capped so a vault row stays one line. */
export function genericPasswordSummary(content: string): string {
  const line = content
    .split(/\r?\n/u)
    .map((part) => part.trim())
    .find((part) => part.length > 0);
  if (line == null) {
    return "";
  }
  return line.length > 80 ? `${line.slice(0, 80)}…` : line;
}

/**
 * Vault chip filter. `generic` matches only marked notes. The secure-note chip
 * matches the other notes, so the two lists do not overlap.
 */
export function matchesPopupCipherType(
  cipher: CipherViewLike,
  type: PopupTypeFilter | null | undefined,
): boolean {
  if (type == null) {
    return true;
  }
  if (type === GENERIC_PASSWORD_FILTER) {
    return isGenericPassword(cipher);
  }
  if (type === CipherType.SecureNote) {
    return (
      CipherViewLikeUtils.getType(cipher) === CipherType.SecureNote && !isGenericPassword(cipher)
    );
  }
  return CipherViewLikeUtils.getType(cipher) === type;
}

function extrasFrom(value: unknown): Record<string, unknown> {
  if (value == null || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }
  const extras: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (SKIPPED_EXTRA_KEYS.has(key)) {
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
