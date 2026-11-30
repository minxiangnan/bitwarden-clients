// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { CommonModule } from "@angular/common";
import {
  ChangeDetectorRef,
  Component,
  effect,
  inject,
  Input,
  OnChanges,
  SimpleChanges,
} from "@angular/core";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import { SshKeyView } from "@bitwarden/common/vault/models/view/ssh-key.view";
import {
  SectionHeaderComponent,
  TypographyModule,
  FormFieldModule,
  IconButtonModule,
  showPasswordsByDefault,
} from "@bitwarden/components";

import { ReadOnlyCipherCardComponent } from "../read-only-cipher-card/read-only-cipher-card.component";

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  selector: "app-sshkey-view",
  templateUrl: "sshkey-view.component.html",
  imports: [
    CommonModule,
    JslibModule,
    SectionHeaderComponent,
    ReadOnlyCipherCardComponent,
    TypographyModule,
    FormFieldModule,
    IconButtonModule,
  ],
})
export class SshKeyViewComponent implements OnChanges {
  // FIXME(https://bitwarden.atlassian.net/browse/CL-903): Migrate to Signals
  // eslint-disable-next-line @angular-eslint/prefer-signals
  @Input() sshKey: SshKeyView;

  revealSshKey = false;
  private keyTouched = false;
  private readonly passwordsVisible = showPasswordsByDefault();
  private readonly changeDetector = inject(ChangeDetectorRef);

  constructor() {
    effect(() => {
      if (!this.keyTouched) {
        this.revealSshKey = this.passwordsVisible();
        this.changeDetector.markForCheck();
      }
    });
  }

  setRevealed(visible: boolean): void {
    this.keyTouched = true;
    this.revealSshKey = visible;
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes["sshKey"]) {
      this.keyTouched = false;
      this.revealSshKey = this.passwordsVisible();
    }
  }
}
