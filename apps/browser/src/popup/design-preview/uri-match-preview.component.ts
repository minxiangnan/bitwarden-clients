import { ChangeDetectionStrategy, Component } from "@angular/core";

import { UriMatchStrategy } from "@bitwarden/common/models/domain/domain-service";
import { DIALOG_DATA, DialogRef } from "@bitwarden/components";

import { UriMatchDialogComponent } from "../../vault/popup/components/vault/uri-match/uri-match-dialog.component";

/** The real per-website match dialog, with a known global rule, for screenshots. */
@Component({
  selector: "app-uri-match-preview",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [UriMatchDialogComponent],
  providers: [
    {
      provide: DIALOG_DATA,
      useValue: {
        globalStrategy: UriMatchStrategy.Host,
        uris: [
          { uri: "https://github.com/login", match: null },
          { uri: "https://login.example.com/start", match: UriMatchStrategy.Exact },
        ],
      },
    },
    {
      provide: DialogRef,
      useValue: { close: () => Promise.resolve(), disableClose: false, isDrawer: false },
    },
  ],
  template: `<app-uri-match-dialog />`,
})
export class UriMatchPreviewComponent {}
