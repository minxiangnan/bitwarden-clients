import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  effect,
  input,
  signal,
} from "@angular/core";
import { FormsModule } from "@angular/forms";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import {
  ButtonModule,
  CardComponent,
  FormFieldModule,
  IconButtonModule,
  SectionHeaderComponent,
  SelectModule,
} from "@bitwarden/components";

export type GenericPasswordFolder = {
  id: string | null;
  name: string;
};

/** Name, multiline content, and an optional folder. View mode masks the text until it is revealed. */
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
  /** Screenshots start revealed. The product default stays masked. */
  readonly startRevealed = input(false);

  protected readonly name = signal("");
  protected readonly content = signal("");
  protected readonly folderId = signal<string | null>(null);
  protected readonly revealed = signal(false);
  protected readonly copied = signal(false);

  constructor() {
    effect(() => {
      this.name.set(this.initialName());
      this.content.set(this.initialContent());
      this.folderId.set(this.initialFolderId());
      this.revealed.set(this.startRevealed());
    });
  }

  snapshot(): { name: string; content: string; folderId: string | null } {
    return {
      name: this.name().trim(),
      content: this.content(),
      folderId: this.folderId(),
    };
  }

  protected toggleRevealed(): void {
    this.revealed.update((value) => !value);
  }

  protected async copy(): Promise<void> {
    await navigator.clipboard.writeText(this.content());
    this.copied.set(true);
    window.setTimeout(() => this.copied.set(false), 1500);
  }
}
