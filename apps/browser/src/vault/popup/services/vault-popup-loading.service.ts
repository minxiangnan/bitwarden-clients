import { inject, Injectable } from "@angular/core";
import {
  catchError,
  combineLatest,
  distinctUntilChanged,
  map,
  of,
  shareReplay,
  startWith,
  switchMap,
} from "rxjs";

import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { VaultCopyButtonsService } from "@bitwarden/vault";

import { VaultPopupItemsService } from "./vault-popup-items.service";
import { VaultPopupListFiltersService } from "./vault-popup-list-filters.service";
import { VaultPopupListTableFiltersService } from "./vault-popup-list-table-filters.service";

@Injectable({
  providedIn: "root",
})
export class VaultPopupLoadingService {
  private vaultPopupItemsService = inject(VaultPopupItemsService);
  private vaultPopupListFiltersService = inject(VaultPopupListFiltersService);
  private vaultPopupListTableFiltersService = inject(VaultPopupListTableFiltersService);
  private vaultCopyButtonsService = inject(VaultCopyButtonsService);
  private configService = inject(ConfigService);
  private logService = inject(LogService);
  private vfo1Flag$ = this.configService
    .getFeatureFlag$(FeatureFlag.VFO1Foundation)
    .pipe(startWith(false));

  private readonly listFiltersPopulated$ = this.vfo1Flag$.pipe(
    switchMap((vfo1Enabled) =>
      vfo1Enabled
        ? combineLatest([
            this.vaultPopupListTableFiltersService.organizations$,
            this.vaultPopupListTableFiltersService.collections$,
            this.vaultPopupListTableFiltersService.folders$,
          ])
        : this.vaultPopupListFiltersService.allFilters$,
    ),
  );

  /**
   * Loading state of the vault.
   *
   * The skeleton follows the cipher list only. Folder filters and the copy-button setting used to
   * sit in the same combineLatest, so a filter stream that never emitted left the popup on the
   * skeleton after the items themselves were ready.
   */
  loading$ = combineLatest([
    this.vaultPopupItemsService.loading$.pipe(
      catchError((error: unknown) => {
        this.logService.error("Vault items failed to load", error);
        return of(false);
      }),
    ),
    this.listFiltersPopulated$.pipe(
      startWith(undefined),
      catchError((error: unknown) => {
        this.logService.error("Vault filters failed to load", error);
        return of(null);
      }),
    ),
    this.vaultCopyButtonsService.showQuickCopyActions$.pipe(
      startWith(false),
      catchError((error: unknown) => {
        this.logService.error("Vault copy actions failed to load", error);
        return of(false);
      }),
    ),
  ]).pipe(
    map(([itemsLoading]) => itemsLoading),
    distinctUntilChanged(),
    shareReplay({ bufferSize: 1, refCount: true }),
    startWith(true),
  );
}
