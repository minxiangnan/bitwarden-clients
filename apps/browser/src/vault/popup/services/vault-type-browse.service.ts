import { Injectable, signal } from "@angular/core";

import { PopupTypeFilter } from "@bitwarden/common/vault/utils/generic-password";

/** The type list the vault is narrowed to. Null is the full vault, with the type section shown. */
@Injectable({
  providedIn: "root",
})
export class VaultTypeBrowseService {
  readonly selected = signal<PopupTypeFilter | null>(null);

  open(type: PopupTypeFilter): void {
    this.selected.set(type);
  }

  clear(): void {
    this.selected.set(null);
  }
}
