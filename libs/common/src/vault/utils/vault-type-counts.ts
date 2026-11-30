import { CipherType } from "../enums/cipher-type";

import { CipherViewLike } from "./cipher-view-like-utils";
import {
  GENERIC_PASSWORD_FILTER,
  isGroupCatalogCipher,
  matchesPopupCipherType,
  PopupTypeFilter,
} from "./generic-password";

/** Order of the vault type chips. Types with a zero count are omitted. */
export const VAULT_TYPE_ORDER: readonly PopupTypeFilter[] = [
  CipherType.Login,
  GENERIC_PASSWORD_FILTER,
  CipherType.Card,
  CipherType.Identity,
  CipherType.SecureNote,
  CipherType.SshKey,
];

export type VaultTypeCount = {
  id: PopupTypeFilter;
  count: number;
};

/** i18n key for a type row. Generic passwords are not labeled as secure notes. */
export function vaultTypeLabelKey(id: PopupTypeFilter): string {
  switch (id) {
    case CipherType.Login:
      return "typeLogin";
    case GENERIC_PASSWORD_FILTER:
      return "typeGenericPassword";
    case CipherType.Card:
      return "typeCard";
    case CipherType.Identity:
      return "typeIdentity";
    case CipherType.SecureNote:
      return "typeSecureNote";
    case CipherType.SshKey:
      return "typeSshKey";
    default:
      return "type";
  }
}

/**
 * Counts for the type chips. The group catalog is hidden and is not a type.
 * A generic password is not also a secure note. A type with no items is omitted,
 * so a vault of only logins has a single row.
 */
export function vaultTypeCounts(ciphers: readonly CipherViewLike[]): VaultTypeCount[] {
  const visible = ciphers.filter((cipher) => !isGroupCatalogCipher(cipher));
  return VAULT_TYPE_ORDER.map((id) => ({
    id,
    count: visible.filter((cipher) => matchesPopupCipherType(cipher, id)).length,
  })).filter((row) => row.count > 0);
}

/** Sum of the visible type rows. This is the 全部 chip. */
export function vaultTypeTotal(counts: readonly VaultTypeCount[]): number {
  return counts.reduce((sum, row) => sum + row.count, 0);
}

/**
 * The filter the list should use. One type is the whole vault, so the chip row
 * stays hidden and the selection is 全部. A remembered type with no items falls
 * back to 全部 as well.
 */
export function appliedVaultType(
  selected: PopupTypeFilter | null,
  counts: readonly VaultTypeCount[],
): PopupTypeFilter | null {
  if (counts.length <= 1 || selected == null) {
    return null;
  }
  return counts.some((row) => row.id === selected) ? selected : null;
}

const VAULT_TYPE_STORAGE_KEY = "zhVaultTypeFilter";

/** `*` and empty mean 全部. Anything else must be a known type id. */
export function parseVaultTypeFilter(raw: string | null | undefined): PopupTypeFilter | null {
  if (raw == null || raw === "" || raw === "*") {
    return null;
  }
  if (raw === GENERIC_PASSWORD_FILTER) {
    return GENERIC_PASSWORD_FILTER;
  }
  const numeric = Number(raw);
  return VAULT_TYPE_ORDER.some((id) => id === numeric) ? (numeric as PopupTypeFilter) : null;
}

export function readVaultTypeFilter(
  storage: Pick<Storage, "getItem"> | null,
): PopupTypeFilter | null {
  if (storage == null) {
    return null;
  }
  try {
    return parseVaultTypeFilter(storage.getItem(VAULT_TYPE_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function writeVaultTypeFilter(
  storage: Pick<Storage, "setItem"> | null,
  selected: PopupTypeFilter | null,
): void {
  storage?.setItem(VAULT_TYPE_STORAGE_KEY, selected == null ? "*" : String(selected));
}
