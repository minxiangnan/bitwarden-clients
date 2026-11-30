import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  signal,
} from "@angular/core";
import { FormsModule } from "@angular/forms";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import {
  ButtonModule,
  CardComponent,
  CheckboxModule,
  FormFieldModule,
  IconButtonModule,
  SectionHeaderComponent,
  SelectModule,
  showPasswordsByDefault,
} from "@bitwarden/components";
import { PasswordRepromptService } from "@bitwarden/vault";

export type GenericPasswordFolder = {
  id: string | null;
  name: string;
};

/** Name, multiline content, and an optional folder. The eye hides text that starts visible. */
@Component({
  selector: "app-generic-password-panel",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    JslibModule,
    FormFieldModule,
    SelectModule,
    IconButtonModule,
    ButtonModule,
    CardComponent,
    CheckboxModule,
    SectionHeaderComponent,
  ],
  templateUrl: "./generic-password-panel.component.html",
})
export class GenericPasswordPanelComponent {
  readonly viewOnly = input(false, { transform: booleanAttribute });
  readonly initialName = input("");
  readonly initialContent = input("");
  readonly initialFolderId = input<string | null>(null);
  readonly folders = input<GenericPasswordFolder[]>([]);
  /** Screenshots can force the secret open. The vault setting otherwise decides. */
  readonly startRevealed = input(false);
  /** Saved cipher.reprompt. Reveal and copy ask before showing the secret. */
  readonly repromptRequired = input(false, { transform: booleanAttribute });
  /** Initial checkbox value. A new item starts off. */
  readonly initialReprompt = input(false, { transform: booleanAttribute });

  private readonly passwordRepromptService = inject(PasswordRepromptService);
  private readonly passwordsVisible = showPasswordsByDefault();
  /** The eye owns visibility after the first click. */
  private userToggled = false;

  protected readonly name = signal("");
  protected readonly content = signal("");
  protected readonly folderId = signal<string | null>(null);
  protected readonly reprompt = signal(false);
  protected readonly revealed = signal(false);
  protected readonly copied = signal(false);

  constructor() {
    effect(() => {
      this.name.set(this.initialName());
      this.content.set(this.initialContent());
      this.folderId.set(this.initialFolderId());
      this.reprompt.set(this.initialReprompt());
      const show = this.startRevealed() || this.passwordsVisible();
      if (!this.userToggled) {
        this.revealed.set(show);
      }
    });
  }

  snapshot(): { name: string; content: string; folderId: string | null; reprompt: boolean } {
    return {
      name: this.name().trim(),
      content: this.content(),
      folderId: this.folderId(),
      reprompt: this.reprompt(),
    };
  }

  protected async toggleRevealed(): Promise<void> {
    if (!this.revealed() && !(await this.allowSensitive())) {
      return;
    }
    this.userToggled = true;
    this.revealed.update((value) => !value);
  }

  protected async copy(): Promise<void> {
    if (!(await this.allowSensitive())) {
      return;
    }
    await navigator.clipboard.writeText(this.content());
    this.copied.set(true);
    window.setTimeout(() => this.copied.set(false), 1500);
  }

  /** Hiding the text does not ask again. An account with no master password skips the dialog. */
  private async allowSensitive(): Promise<boolean> {
    if (!this.repromptRequired()) {
      return true;
    }
    return this.passwordRepromptService.showPasswordPrompt();
  }
}
