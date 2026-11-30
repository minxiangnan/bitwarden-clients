import { CipherType } from "../enums/cipher-type";

import { CipherViewLike } from "./cipher-view-like-utils";
import {
  GENERIC_PASSWORD_FILTER,
  isGroupCatalogCipher,
  matchesPopupCipherType,
  PopupTypeFilter,
} from "./generic-password";

/** Order of the vault 「类型」 section. Types with a zero count are omitted. */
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
 * Counts for the type section. The group catalog is hidden and is not a type.
 * A generic password is not also a secure note.
 */
export function vaultTypeCounts(ciphers: readonly CipherViewLike[]): VaultTypeCount[] {
  const visible = ciphers.filter((cipher) => !isGroupCatalogCipher(cipher));
  return VAULT_TYPE_ORDER.map((id) => ({
    id,
    count: visible.filter((cipher) => matchesPopupCipherType(cipher, id)).length,
  })).filter((row) => row.count > 0);
}
