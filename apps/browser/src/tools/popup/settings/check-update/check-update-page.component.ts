import { NgTemplateOutlet } from "@angular/common";
import { ChangeDetectionStrategy, Component, inject, signal } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { Router } from "@angular/router";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import { ButtonModule, DialogService } from "@bitwarden/components";

import { BrowserApi } from "../../../../platform/browser/browser-api";
import { PopOutComponent } from "../../../../platform/popup/components/pop-out.component";
import { PopupFooterComponent } from "../../../../platform/popup/layout/popup-footer.component";
import { PopupHeaderComponent } from "../../../../platform/popup/layout/popup-header.component";
import { PopupPageComponent } from "../../../../platform/popup/layout/popup-page.component";
import {
  AUTHENTICATOR_RELEASE_VERSION,
  HELPER_INSTALL_URL,
  type UpdateNotice,
} from "../../../../platform/update/extension-update";
import {
  checkForExtensionUpdate,
  watchUpdateNotice,
} from "../../../../platform/update/extension-update-background";
import { probeHelper, type HelperState } from "../../../../platform/update/extension-update-host";
import { ExtensionUpdateDialogComponent } from "../extension-update-dialog/extension-update-dialog.component";

/** Settings subpage for the current build and any newer GitHub release. */
@Component({
  selector: "app-check-update-page",
  templateUrl: "check-update-page.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgTemplateOutlet,
    JslibModule,
    ButtonModule,
    PopupPageComponent,
    PopupHeaderComponent,
    PopupFooterComponent,
    PopOutComponent,
  ],
})
export class CheckUpdatePageComponent {
  private readonly router = inject(Router);
  private readonly dialogService = inject(DialogService);
  protected readonly releaseVersion = AUTHENTICATOR_RELEASE_VERSION;
  protected readonly helperUrl = HELPER_INSTALL_URL;
  protected readonly helper = signal<HelperState | "unknown">("unknown");

  constructor() {
    void this.readHelper();
  }
  protected readonly notice = toSignal(watchUpdateNotice(), { initialValue: null });
  /** Undefined until this page's own check returns. Then it wins over storage. */
  private readonly freshNotice = signal<UpdateNotice | null | undefined>(undefined);
  protected readonly checking = signal(false);
  protected readonly failed = signal(false);
  protected readonly failureKey = signal("authenticatorUpdateFailed");

  /** The release this visit actually found, or the one already stored. */
  protected shown(): UpdateNotice | null {
    const fresh = this.freshNotice();
    if (fresh !== undefined) {
      return fresh;
    }
    return this.notice() ?? null;
  }

  protected async checkNow(): Promise<void> {
    if (this.checking()) {
      return;
    }
    this.checking.set(true);
    this.failed.set(false);
    try {
      const result = await checkForExtensionUpdate({ force: true });
      this.checking.set(false);
      if (result.ok) {
        this.failed.set(false);
        this.freshNotice.set(result.notice);
        return;
      }
      this.failed.set(true);
      this.failureKey.set(
        result.failure === "rate-limit"
          ? "authenticatorUpdateRateLimited"
          : "authenticatorUpdateFailed",
      );
    } catch {
      this.checking.set(false);
      this.failed.set(true);
      this.failureKey.set("authenticatorUpdateFailed");
    }
  }

  protected back(): void {
    void this.router.navigate(["/tabs/settings"]);
  }

  protected confirmUpdate(notice: UpdateNotice): void {
    ExtensionUpdateDialogComponent.open(this.dialogService, notice);
  }

  protected async openRelease(event: Event, url: string): Promise<void> {
    event.preventDefault();
    try {
      await BrowserApi.createNewTab(url);
    } catch {
      // The address stays on screen.
    }
  }

  private async readHelper(): Promise<void> {
    try {
      this.helper.set(await probeHelper());
    } catch {
      this.helper.set("missing");
    }
  }
}
