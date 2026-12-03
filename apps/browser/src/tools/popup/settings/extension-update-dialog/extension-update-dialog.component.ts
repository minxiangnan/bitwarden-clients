import { ChangeDetectionStrategy, Component, inject, signal } from "@angular/core";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import {
  ButtonModule,
  DIALOG_DATA,
  DialogModule,
  DialogRef,
  DialogService,
} from "@bitwarden/components";

import { BrowserApi } from "../../../../platform/browser/browser-api";
import { consumeRuntimeLastError } from "../../../../platform/browser/runtime-channel";
import {
  HELPER_INSTALL_URL,
  detectBrowserKind,
  type UpdateNotice,
} from "../../../../platform/update/extension-update";
import { downloadExtensionUpdate } from "../../../../platform/update/extension-update-background";
import {
  describeHelperDetail,
  markAppliedVersion,
  probeHelper,
  requestHelperUpdate,
  type HelperState,
} from "../../../../platform/update/extension-update-host";

type UpdatePhase = "checking" | HelperState | "working" | "failed" | "downloaded";

/** Confirm, then let the local helper replace this unpacked folder. */
@Component({
  selector: "app-extension-update-dialog",
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, DialogModule, JslibModule],
  templateUrl: "./extension-update-dialog.component.html",
})
export class ExtensionUpdateDialogComponent {
  private readonly dialogRef = inject(DialogRef);
  private readonly i18n = inject(I18nService);
  protected readonly notice = inject<UpdateNotice>(DIALOG_DATA);
  protected readonly helperUrl = HELPER_INSTALL_URL;
  protected readonly title = `${this.i18n.t("authenticatorUpdateFound")} ${this.notice.version}`;
  protected readonly phase = signal<UpdatePhase>("checking");
  protected readonly detail = signal("");
  protected readonly explainDetail = describeHelperDetail;

  constructor() {
    void this.look();
  }

  private async look(): Promise<void> {
    try {
      const probe = await probeHelper();
      this.detail.set(probe.detail);
      this.phase.set(probe.status);
    } catch (error) {
      this.detail.set(error instanceof Error ? error.message : "");
      this.phase.set("unreachable");
    }
  }

  protected dismiss(): void {
    void this.dialogRef.close();
  }

  protected async install(): Promise<void> {
    if (this.phase() !== "ready") {
      return;
    }
    this.phase.set("working");
    try {
      const result = await requestHelperUpdate(
        this.notice.version,
        detectBrowserKind(navigator.userAgent),
      );
      if (result.ok === false) {
        const code = result.code;
        this.detail.set(code);
        if (code === "missing-path") {
          this.phase.set("needs-path");
        } else if (code === "missing") {
          this.phase.set("missing");
        } else {
          this.phase.set("failed");
        }
        return;
      }
      await markAppliedVersion(result.version);
      chrome.runtime.reload();
    } catch {
      consumeRuntimeLastError();
      this.phase.set("failed");
    }
  }

  protected async download(): Promise<void> {
    await downloadExtensionUpdate(this.notice.downloadUrl);
    this.phase.set("downloaded");
  }

  protected async openHelper(event: Event): Promise<void> {
    event.preventDefault();
    try {
      await BrowserApi.createNewTab(this.helperUrl);
    } catch {
      // The sentence on screen still tells the user where to download it.
    }
  }

  static open(dialogService: DialogService, notice: UpdateNotice) {
    return dialogService.open(ExtensionUpdateDialogComponent, { data: notice });
  }
}
