import { ChangeDetectionStrategy, Component, input, output, signal } from "@angular/core";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import { PopupTypeFilter } from "@bitwarden/common/vault/utils/generic-password";
import {
  VaultTypeCount,
  vaultTypeLabelKey,
} from "@bitwarden/common/vault/utils/vault-type-counts";
import { IconComponent, SectionComponent, TypographyModule } from "@bitwarden/components";

/**
 * Collapsible 「类型」 block. It sits above the item list so a long 所有项目
 * section does not have to be scrolled past to reach it.
 */
@Component({
  selector: "app-vault-type-section",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [JslibModule, SectionComponent, TypographyModule, IconComponent],
  templateUrl: "./vault-type-section.component.html",
})
export class VaultTypeSectionComponent {
  readonly counts = input.required<readonly VaultTypeCount[]>();
  readonly picked = output<PopupTypeFilter>();

  /** Open on first paint so the types are visible without an extra tap. */
  protected readonly open = signal(true);

  protected label(id: PopupTypeFilter): string {
    return vaultTypeLabelKey(id);
  }

  protected toggle(): void {
    this.open.update((value) => !value);
  }
}
