import { Injectable, signal } from "@angular/core";
import { BehaviorSubject } from "rxjs";

import { PopupTypeFilter } from "@bitwarden/common/vault/utils/generic-password";
import {
  readVaultTypeFilter,
  writeVaultTypeFilter,
} from "@bitwarden/common/vault/utils/vault-type-counts";

/**
 * The type chip selected on this device. `applied` is what the list uses:
 * 全部, or null when the vault has only one type and the chips are hidden.
 */
@Injectable({
  providedIn: "root",
})
export class VaultTypeBrowseService {
  private readonly storage = typeof localStorage === "undefined" ? null : localStorage;

  readonly selected = signal<PopupTypeFilter | null>(readVaultTypeFilter(this.storage));
  readonly applied = signal<PopupTypeFilter | null>(null);
  private readonly appliedSubject = new BehaviorSubject<PopupTypeFilter | null>(null);

  /** Same value as `applied`, for the list streams. Updates in the same turn as `setApplied`. */
  readonly applied$ = this.appliedSubject.asObservable();

  select(type: PopupTypeFilter | null): void {
    this.selected.set(type);
    writeVaultTypeFilter(this.storage, type);
  }

  setApplied(type: PopupTypeFilter | null): void {
    this.applied.set(type);
    this.appliedSubject.next(type);
  }
}
