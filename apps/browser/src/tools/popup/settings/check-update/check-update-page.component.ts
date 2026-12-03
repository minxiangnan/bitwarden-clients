import { NgTemplateOutlet } from "@angular/common";
import { ChangeDetectionStrategy, Component, inject, signal } from "@angular/core";
import { takeUntilDestroyed, toSignal } from "@angular/core/rxjs-interop";
import { Router } from "@angular/router";
import { fromEvent } from "rxjs";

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
  downloadExtensionUpdate,
  watchUpdateNotice,
} from "../../../../platform/update/extension-update-background";
import {
  describeHelperDetail,
  probeHelper,
  type HelperProbe,
  type HelperStatus,
} from "../../../../platform/update/extension-update-host";
import { ExtensionUpdateDialogComponent } from "../extension-update-dialog/extension-update-dialog.component";

type ShownHelper = {
  status: HelperStatus | "unknown";
  detail: string;
};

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
  protected readonly explainDetail = describeHelperDetail;
  private readonly router = inject(Router);
  private readonly dialogService = inject(DialogService);
  protected readonly releaseVersion = AUTHENTICATOR_RELEASE_VERSION;
  protected readonly helperUrl = HELPER_INSTALL_URL;
  protected readonly helper = signal<ShownHelper>({ status: "unknown", detail: "" });
  protected readonly manualSteps = signal(false);

  constructor() {
    void this.readHelper();
    fromEvent(window, "focus")
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        void this.readHelper();
      });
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

  /** Re-reads the helper so a popup that was already open does not keep the old result. */
  protected async updateNow(notice: UpdateNotice): Promise<void> {
    const probe = await this.readHelper();
    if (probe.status === "ready") {
      this.manualSteps.set(false);
      this.confirmUpdate(notice);
      return;
    }
    await downloadExtensionUpdate(notice.downloadUrl);
    this.manualSteps.set(true);
  }

  protected async openRelease(event: Event, url: string): Promise<void> {
    event.preventDefault();
    try {
      await BrowserApi.createNewTab(url);
    } catch {
      // The address stays on screen.
    }
  }

  private async readHelper(): Promise<HelperProbe> {
    try {
      const probe = await probeHelper();
      this.helper.set(probe);
      return probe;
    } catch (error) {
      const detail = error instanceof Error ? error.message : "";
      const probe: HelperProbe = { status: "unreachable", detail };
      this.helper.set(probe);
      return probe;
    }
  }
}
