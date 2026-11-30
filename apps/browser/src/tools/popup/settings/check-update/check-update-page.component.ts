import { ChangeDetectionStrategy, Component, signal } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import { ButtonModule } from "@bitwarden/components";

import { BrowserApi } from "../../../../platform/browser/browser-api";
import { PopOutComponent } from "../../../../platform/popup/components/pop-out.component";
import { PopupHeaderComponent } from "../../../../platform/popup/layout/popup-header.component";
import { PopupPageComponent } from "../../../../platform/popup/layout/popup-page.component";
import { AUTHENTICATOR_RELEASE_VERSION } from "../../../../platform/update/extension-update";
import {
  checkForExtensionUpdate,
  watchUpdateNotice,
} from "../../../../platform/update/extension-update-background";

/** Settings subpage for the current build and any newer GitHub release. */
@Component({
  selector: "app-check-update-page",
  templateUrl: "check-update-page.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [JslibModule, ButtonModule, PopupPageComponent, PopupHeaderComponent, PopOutComponent],
})
export class CheckUpdatePageComponent {
  protected readonly releaseVersion = AUTHENTICATOR_RELEASE_VERSION;
  protected readonly notice = toSignal(watchUpdateNotice(), { initialValue: null });
  protected readonly checking = signal(false);
  protected readonly failed = signal(false);

  protected async checkNow(): Promise<void> {
    if (this.checking()) {
      return;
    }
    this.checking.set(true);
    this.failed.set(false);
    const result = await checkForExtensionUpdate({ force: true });
    this.checking.set(false);
    this.failed.set(!result.ok);
  }

  protected async openRelease(event: Event, url: string): Promise<void> {
    event.preventDefault();
    await BrowserApi.createNewTab(url);
  }
}
