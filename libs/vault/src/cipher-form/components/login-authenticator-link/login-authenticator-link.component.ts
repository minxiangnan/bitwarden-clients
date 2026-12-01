import { CommonModule } from "@angular/common";
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  inject,
  input,
  signal,
} from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { FormControl, ReactiveFormsModule } from "@angular/forms";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { TotpService } from "@bitwarden/common/vault/abstractions/totp.service";
import { cipherSaveErrorText } from "@bitwarden/common/vault/utils/cipher-save-error";
import { ButtonModule, DialogService, FormFieldModule, ToastService } from "@bitwarden/components";

import {
  LoginTotpLinkService,
  TotpLinkCandidate,
} from "../../abstractions/login-totp-link.service";
import { TotpCaptureService } from "../../abstractions/totp-capture.service";
import { CipherFormContainer } from "../../cipher-form-container";

@Component({
  selector: "vault-login-authenticator-link",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, ReactiveFormsModule, JslibModule, ButtonModule, FormFieldModule],
  templateUrl: "./login-authenticator-link.component.html",
  styles: [
    `
      :host {
        display: block;
      }
      [data-zh-link-card] {
        background: var(--zh-surface, #fffdf9);
        border: 1px solid var(--zh-line, #eadfd3);
        border-radius: 12px;
        color: var(--zh-ink, #3b2a22);
        padding: 12px;
      }
      [data-zh-link-kicker] {
        color: var(--zh-muted, #7a675b);
        font-size: 12px;
        letter-spacing: 0.04em;
      }
      [data-zh-link-name] {
        color: var(--zh-ink-deep, #2b1e19);
        font-size: 14px;
        font-weight: 600;
        line-height: 20px;
      }
      [data-zh-link-code] {
        color: var(--zh-code, #ba4e29);
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 28px;
        font-variant-numeric: tabular-nums;
        font-weight: 650;
        letter-spacing: 0.06em;
        line-height: 32px;
      }
      [data-zh-link-bar] {
        background: var(--zh-primary-soft, #f3dfd4);
        border-radius: 999px;
        height: 4px;
        overflow: hidden;
      }
      [data-zh-link-bar] > span {
        background: var(--zh-primary, #c2552d);
        display: block;
        height: 100%;
      }
      [data-zh-link-bar][data-low] > span {
        background: var(--zh-urgent, #c2412d);
      }
      [data-zh-link-seconds] {
        color: var(--zh-muted, #7a675b);
        font-size: 12px;
        font-variant-numeric: tabular-nums;
      }
      [data-zh-link-list] {
        background: var(--zh-canvas, #fbf6ef);
        border: 1px solid var(--zh-line, #eadfd3);
        border-radius: 12px;
        margin-top: 8px;
        max-height: 240px;
        overflow: auto;
      }
      [data-zh-link-option] {
        background: transparent;
        border: 0;
        border-bottom: 1px solid var(--zh-line, #eadfd3);
        color: var(--zh-ink, #3b2a22);
        display: block;
        padding: 8px 12px;
        text-align: left;
        width: 100%;
      }
      [data-zh-link-option]:last-child {
        border-bottom: 0;
      }
      [data-zh-link-option][data-bound] {
        color: var(--zh-muted, #7a675b);
      }
      [data-zh-link-empty] {
        color: var(--zh-muted, #7a675b);
        font-size: 13px;
        padding: 12px;
      }
    `,
  ],
})
export class LoginAuthenticatorLinkComponent {
  readonly totpControl = input.required<FormControl<string | null>>();
  readonly username = input("");
  readonly siteName = input("");
  readonly website = input("");
  readonly cipherId = input<string | null>(null);
  readonly disabled = input(false);

  private readonly destroyRef = inject(DestroyRef);
  private readonly link = inject(LoginTotpLinkService);
  private readonly totpService = inject(TotpService);
  private readonly dialog = inject(DialogService);
  private readonly toast = inject(ToastService);
  private readonly i18n = inject(I18nService);
  private readonly capture = inject(TotpCaptureService, { optional: true });
  private readonly form = inject(CipherFormContainer);

  protected readonly mode = signal<"idle" | "pick" | "create">("idle");
  protected readonly query = signal("");
  protected readonly candidates = signal<TotpLinkCandidate[]>([]);
  protected readonly draft = signal("");
  protected readonly draftNotes = signal("");
  protected readonly linkedNotes = signal("");
  private linkedNotesDirty = false;
  protected readonly busy = signal(false);
  private readonly totp = signal("");
  protected readonly code = signal("");
  protected readonly seconds = signal(0);
  protected readonly period = signal(30);

  constructor() {
    effect((onCleanup) => {
      const control = this.totpControl();
      this.totp.set(control.value ?? "");
      const sub = control.valueChanges
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((value) => this.totp.set(value ?? ""));
      onCleanup(() => sub.unsubscribe());
    });

    effect((onCleanup) => {
      const cipherId = this.cipherId();
      const sub = this.link
        .notesFor(cipherId)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((notes) => {
          if (!this.linkedNotesDirty) {
            this.linkedNotes.set(notes);
          }
        });
      onCleanup(() => sub.unsubscribe());
    });

    effect((onCleanup) => {
      const card = this.card();
      if (!card.linked) {
        this.code.set("");
        return;
      }
      const sub = this.totpService
        .getCode$(card.source)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((response) => {
          const step = response.period || card.period || 30;
          const epoch = Math.round(Date.now() / 1000);
          this.period.set(step);
          this.seconds.set(step - (epoch % step));
          this.code.set(formatCode(response.code));
        });
      onCleanup(() => sub.unsubscribe());
    });
  }

  protected card() {
    return this.link.card(this.totp(), {
      username: this.username(),
      siteName: this.siteName(),
      cipherId: this.cipherId(),
    });
  }

  protected barWidth(): number {
    const step = this.period() || 30;
    return Math.max(0, Math.min(100, (this.seconds() / step) * 100));
  }

  protected showScan(): boolean {
    return !!this.capture?.canCaptureTotp(window) && !this.disabled();
  }

  protected onQuery(event: Event): void {
    this.query.set(event.target instanceof HTMLInputElement ? event.target.value : "");
    void this.reload();
  }

  protected onDraft(event: Event): void {
    this.draft.set(event.target instanceof HTMLTextAreaElement ? event.target.value : "");
  }

  protected onDraftNotes(event: Event): void {
    this.draftNotes.set(event.target instanceof HTMLTextAreaElement ? event.target.value : "");
  }

  protected onLinkedNotes(event: Event): void {
    this.linkedNotesDirty = true;
    this.linkedNotes.set(event.target instanceof HTMLTextAreaElement ? event.target.value : "");
  }

  protected async openPicker(): Promise<void> {
    this.mode.set("pick");
    await this.reload();
  }

  protected openCreate(): void {
    this.mode.set("create");
    this.draft.set("");
    this.draftNotes.set("");
  }

  protected closePanel(): void {
    this.mode.set("idle");
  }

  protected async reload(): Promise<void> {
    this.candidates.set(
      await this.link.search(this.query(), {
        website: this.website(),
        username: this.username(),
      }),
    );
  }

  protected choose(candidate: TotpLinkCandidate): void {
    const result = this.link.adopt(candidate, this.cipherId());
    if ("blockedTitle" in result) {
      this.toast.showToast({
        variant: "info",
        title: null,
        message: this.i18n.t("linkAuthenticatorBound", result.blockedTitle),
      });
      return;
    }
    void this.commit(result.otpauth);
  }

  protected confirmCreate(): void {
    const result = this.link.create(this.draft(), this.username(), this.siteName());
    if ("error" in result) {
      this.toast.showToast({
        variant: "error",
        title: null,
        message: this.i18n.t("linkAuthenticatorInvalid"),
      });
      return;
    }
    void this.commit(result.otpauth, this.draftNotes());
  }

  protected async saveLinkedNotes(): Promise<void> {
    const card = this.card();
    if (!card.linked || this.disabled() || this.busy()) {
      return;
    }
    const notes = this.linkedNotes().trim();
    if (notes === card.notes.trim()) {
      this.linkedNotesDirty = false;
      return;
    }
    const cipherId = this.cipherId();
    if (!cipherId) {
      return;
    }
    this.busy.set(true);
    try {
      this.rememberRevision(await this.link.apply(card.source, cipherId, notes));
      this.linkedNotesDirty = false;
      this.linkedNotes.set(notes);
    } catch (error) {
      this.toast.showToast({
        variant: "error",
        title: null,
        message: cipherSaveErrorText(error) ?? this.i18n.t("serverSaveFailed"),
      });
    } finally {
      this.busy.set(false);
    }
  }

  private rememberRevision(revisionDate: Date | null): void {
    rememberOn(this.form, revisionDate);
  }

  private async commit(otpauth: string, notes?: string): Promise<void> {
    this.totpControl().setValue(otpauth);
    this.totpControl().markAsDirty();
    const cipherId = this.cipherId();
    if (!cipherId) {
      this.mode.set("idle");
      return;
    }
    this.busy.set(true);
    try {
      this.rememberRevision(await this.link.apply(otpauth, cipherId, notes));
      if (notes !== undefined) {
        this.linkedNotes.set(notes.trim());
        this.linkedNotesDirty = false;
      }
      this.mode.set("idle");
    } catch (error) {
      this.toast.showToast({
        variant: "error",
        title: null,
        message: cipherSaveErrorText(error) ?? this.i18n.t("serverSaveFailed"),
      });
    } finally {
      this.busy.set(false);
    }
  }

  protected async scan(): Promise<void> {
    if (!this.capture) {
      return;
    }
    this.busy.set(true);
    try {
      const secret = await Promise.race([
        this.capture.captureTotpSecret(),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 8000)),
      ]);
      if (secret) {
        this.draft.set(secret);
        this.confirmCreate();
        return;
      }
      this.toast.showToast({
        variant: "error",
        title: null,
        message: this.i18n.t("authenticatorScanEmpty"),
      });
    } catch {
      this.toast.showToast({
        variant: "error",
        title: null,
        message: this.i18n.t("totpCaptureError"),
      });
    } finally {
      this.busy.set(false);
    }
  }

  protected async copyCode(): Promise<void> {
    const raw = this.code().replace(/\s/g, "");
    if (!raw) {
      return;
    }
    await this.link.copy(raw);
  }

  protected openAuthenticator(): void {
    const card = this.card();
    if (!card.linked || !card.entryId) {
      return;
    }
    this.link.openAuthenticator(card.entryId);
  }

  protected async unlink(): Promise<void> {
    const card = this.card();
    if (!card.linked || this.busy()) {
      return;
    }
    const confirmed = await this.dialog.openSimpleDialog({
      title: { key: "linkAuthenticatorUnlinkTitle" },
      content: { key: "linkAuthenticatorUnlinkBody" },
      type: "warning",
      acceptButtonText: { key: "linkAuthenticatorUnlink" },
      cancelButtonText: { key: "cancel" },
    });
    if (!confirmed) {
      return;
    }
    this.busy.set(true);
    try {
      this.rememberRevision(
        await this.link.detach(card.source, this.cipherId(), {
          name: card.name,
          issuer: card.issuer,
        }),
      );
      this.totpControl().setValue("");
      this.totpControl().markAsDirty();
      this.mode.set("idle");
    } catch (error) {
      this.toast.showToast({
        variant: "error",
        title: null,
        message: cipherSaveErrorText(error) ?? this.i18n.t("serverSaveFailed"),
      });
    } finally {
      this.busy.set(false);
    }
  }
}

function rememberOn(form: CipherFormContainer, revisionDate: Date | null): void {
  if (revisionDate == null) {
    return;
  }
  form.patchCipher((cipher) => {
    cipher.revisionDate = revisionDate;
    return cipher;
  });
}

function formatCode(code: string): string {
  if (code.length > 4) {
    const half = Math.floor(code.length / 2);
    return `${code.slice(0, half)} ${code.slice(half)}`;
  }
  return code;
}
