import {
  AfterContentInit,
  booleanAttribute,
  Directive,
  effect,
  inject,
  input,
  model,
  OnChanges,
} from "@angular/core";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { BitIconButtonComponent } from "../icon-button/icon-button.component";

import { BitFormFieldComponent } from "./form-field.component";
import { showPasswordsByDefault } from "./password-visibility";

@Directive({
  selector: "[bitPasswordInputToggle]",
  host: {
    "[attr.aria-pressed]": "toggled()",
    "[attr.title]": "label",
    "[attr.aria-label]": "label",
    "(click)": "onClick()",
  },
})
export class BitPasswordInputToggleDirective implements AfterContentInit, OnChanges {
  private readonly button = inject(BitIconButtonComponent, { host: true });
  private readonly formField = inject(BitFormFieldComponent);
  private readonly i18nService = inject(I18nService);

  /**
   * Whether the input is toggled to show the password.
   */
  readonly toggled = model(false);

  /**
   * Follow the vault "show passwords by default" preference for this field.
   * The eye still hides and shows it. Fields without this attribute stay masked,
   * including the master-password prompt.
   */
  readonly revealWithVaultSetting = input(false, { transform: booleanAttribute });

  /** The eye owns the field after the first click, so a late preference emit cannot undo it. */
  private userChose = false;
  private readonly passwordsVisible = showPasswordsByDefault();

  protected readonly label = this.i18nService.t("toggleVisibility");

  constructor() {
    effect(() => {
      if (!this.revealWithVaultSetting() || this.userChose) {
        return;
      }
      this.toggled.set(this.passwordsVisible());
      this.update();
    });
  }

  /**
   * Click handler to toggle the state of the input type.
   */
  onClick() {
    this.userChose = true;
    this.toggled.update((toggled) => !toggled);

    this.update();
  }

  private get icon() {
    return this.toggled() ? "bwi-eye-slash" : "bwi-eye";
  }

  ngOnChanges(): void {
    this.update();
  }

  ngAfterContentInit(): void {
    const input = this.formField.input();
    if (this.revealWithVaultSetting() && !this.userChose) {
      this.toggled.set(this.passwordsVisible());
    } else if (input?.type && !this.toggled()) {
      this.toggled.set(input.type() !== "password");
    }
    this.update();
  }

  private update() {
    this.button.icon.set(this.icon);
    const input = this.formField.input();
    if (input?.type != null) {
      input.type.set(this.toggled() ? "text" : "password");
      input?.spellcheck?.set(this.toggled() ? false : undefined);
    }
  }
}
