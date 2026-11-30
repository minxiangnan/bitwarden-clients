import { ChangeDetectionStrategy, Component, computed, effect, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import { PopupTypeFilter } from "@bitwarden/common/vault/utils/generic-password";
import {
  appliedVaultType,
  vaultTypeCounts,
  vaultTypeLabelKey,
  vaultTypeTotal,
} from "@bitwarden/common/vault/utils/vault-type-counts";

import { VaultPopupItemsService } from "../../../services/vault-popup-items.service";
import { VaultTypeBrowseService } from "../../../services/vault-type-browse.service";

/**
 * One horizontal row of type chips under the vault search field.
 * Hidden when the vault has fewer than two types.
 */
@Component({
  selector: "app-vault-type-chips",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [JslibModule],
  templateUrl: "./vault-type-chips.component.html",
})
export class VaultTypeChipsComponent {
  private readonly browse = inject(VaultTypeBrowseService);
  private readonly ciphers = toSignal(inject(VaultPopupItemsService).activeCiphers$, {
    initialValue: [],
  });

  protected readonly counts = computed(() => vaultTypeCounts(this.ciphers()));
  protected readonly total = computed(() => vaultTypeTotal(this.counts()));
  protected readonly applied = computed(() =>
    appliedVaultType(this.browse.selected(), this.counts()),
  );

  constructor() {
    effect(() => {
      this.browse.setApplied(this.applied());
    });
  }

  protected label(id: PopupTypeFilter): string {
    return vaultTypeLabelKey(id);
  }

  protected choose(type: PopupTypeFilter | null): void {
    this.browse.select(type);
  }
}
