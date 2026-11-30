import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { FormBuilder, ReactiveFormsModule } from "@angular/forms";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import {
  UriMatchStrategy,
  UriMatchStrategySetting,
} from "@bitwarden/common/models/domain/domain-service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import {
  ButtonModule,
  DIALOG_DATA,
  DialogConfig,
  DialogModule,
  DialogRef,
  DialogService,
  FormFieldModule,
  SelectModule,
} from "@bitwarden/components";

import {
  URI_MATCH_CHOICES,
  UriMatchChoice,
  uriMatchOptionLabel,
  uriMatchStrategyLabelKey,
} from "./uri-match";

export type UriMatchDialogParams = {
  uris: { uri: string; match: UriMatchChoice }[];
  /** The account's current global match. Shown inside the default option. */
  globalStrategy?: UriMatchStrategySetting;
};

export type UriMatchDialogResult = {
  matches: UriMatchChoice[];
};

/** Small dialog that sets each login URI's match detection. */
@Component({
  selector: "app-uri-match-dialog",
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ButtonModule,
    DialogModule,
    JslibModule,
    ReactiveFormsModule,
    FormFieldModule,
    SelectModule,
  ],
  templateUrl: "./uri-match-dialog.component.html",
})
export class UriMatchDialogComponent {
  private readonly params = inject<UriMatchDialogParams>(DIALOG_DATA);
  private readonly dialogRef = inject<DialogRef<UriMatchDialogResult>>(DialogRef);
  private readonly formBuilder = inject(FormBuilder);
  private readonly i18n = inject(I18nService);
  protected readonly uris = this.params.uris;
  protected readonly globalName = this.i18n.t(
    uriMatchStrategyLabelKey(this.params.globalStrategy ?? UriMatchStrategy.Host),
  );
  protected readonly options = URI_MATCH_CHOICES.map((choice) => ({
    value: choice.value == null ? "" : String(choice.value),
    label: uriMatchOptionLabel(choice, this.globalName, (key, param) => this.i18n.t(key, param)),
  }));
  protected readonly form = this.formBuilder.array(
    this.params.uris.map((uri) =>
      this.formBuilder.nonNullable.control(uri.match == null ? "" : String(uri.match)),
    ),
  );

  protected save(): void {
    const matches = this.form.getRawValue().map((value) => toUriMatchChoice(value));
    void this.dialogRef.close({ matches });
  }

  static open(dialogService: DialogService, config: DialogConfig<UriMatchDialogParams>) {
    return dialogService.open<UriMatchDialogResult>(UriMatchDialogComponent, config);
  }
}

function toUriMatchChoice(value: string): UriMatchChoice {
  if (value === "") {
    return null;
  }
  return Number(value) as UriMatchStrategySetting;
}
