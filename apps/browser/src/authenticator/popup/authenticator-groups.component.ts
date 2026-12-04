import { CdkDragDrop, DragDropModule } from "@angular/cdk/drag-drop";
import { CommonModule } from "@angular/common";
import { ChangeDetectionStrategy, Component, computed, inject, signal } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { FormsModule } from "@angular/forms";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import {
  ButtonModule,
  destructiveDialogOptions,
  DialogService,
  FormFieldModule,
  ToastService,
} from "@bitwarden/components";

import { PopupHeaderComponent } from "../../platform/popup/layout/popup-header.component";
import { PopupPageComponent } from "../../platform/popup/layout/popup-page.component";
import { AuthenticatorGroupRecord, readGroupCatalog } from "../authenticator-groups";
import { AuthenticatorEntryView } from "../authenticator.models";

import { AUTHENTICATOR_DRAG_HOLD_MS } from "./authenticator-list.component";
import { authenticatorSaveErrorKey } from "./authenticator-api.service";
import { AuthenticatorGroupNameError, AuthenticatorService } from "./authenticator.service";

@Component({
  selector: "app-authenticator-groups",
  imports: [
    CommonModule,
    FormsModule,
    JslibModule,
    ButtonModule,
    FormFieldModule,
    DragDropModule,
    PopupPageComponent,
    PopupHeaderComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: "./authenticator-groups.component.html",
})
export class AuthenticatorGroupsComponent {
  protected readonly dragHoldMs = AUTHENTICATOR_DRAG_HOLD_MS;
  private readonly authenticator = inject(AuthenticatorService);
  private readonly dialogService = inject(DialogService);
  private readonly toast = inject(ToastService);
  private readonly i18n = inject(I18nService);

  protected readonly name = signal("");
  protected readonly editingId = signal<string | null>(null);
  protected readonly editingName = signal("");
  protected readonly busy = signal(false);

  private readonly state = toSignal(this.authenticator.state$, {
    initialValue: {
      status: "loading" as const,
      entries: [] as AuthenticatorEntryView[],
      syncedAt: null as string | null,
    },
  });

  protected readonly readOnly = computed(() => this.state().status === "offline");
  protected readonly groups = computed(() => readGroupCatalog(this.state().entries).groups);

  protected async create(): Promise<void> {
    if (this.busy() || this.readOnly()) {
      return;
    }
    this.busy.set(true);
    try {
      await this.authenticator.createGroup(this.name());
      this.name.set("");
    } catch (error) {
      this.fail(error);
    } finally {
      this.busy.set(false);
    }
  }

  protected startRename(group: AuthenticatorGroupRecord): void {
    this.editingId.set(group.id);
    this.editingName.set(group.name);
  }

  protected async saveRename(group: AuthenticatorGroupRecord): Promise<void> {
    if (this.editingId() !== group.id || this.busy()) {
      return;
    }
    const next = this.editingName().trim();
    this.editingId.set(null);
    if (next === group.name) {
      return;
    }
    this.busy.set(true);
    try {
      await this.authenticator.renameGroup(group.id, next);
    } catch (error) {
      this.fail(error);
    } finally {
      this.busy.set(false);
    }
  }

  protected async drop(event: CdkDragDrop<AuthenticatorGroupRecord[]>): Promise<void> {
    if (this.readOnly() || event.previousIndex === event.currentIndex) {
      return;
    }
    const group = this.groups()[event.previousIndex];
    if (group == null) {
      return;
    }
    this.busy.set(true);
    try {
      await this.authenticator.moveGroup(group.id, event.currentIndex);
    } catch (error) {
      this.fail(error);
    } finally {
      this.busy.set(false);
    }
  }

  protected async remove(group: AuthenticatorGroupRecord): Promise<void> {
    if (this.busy() || this.readOnly()) {
      return;
    }
    const first = await this.dialogService.openSimpleDialog(
      destructiveDialogOptions({
        title: group.name,
        content: this.i18n.t("authenticatorGroupDeleteBody"),
        acceptText: this.i18n.t("authenticatorGroupDeleteContinue"),
      }),
    );
    if (!first) {
      return;
    }
    const second = await this.dialogService.openSimpleDialog(
      destructiveDialogOptions({
        title: group.name,
        content: this.i18n.t("authenticatorGroupDeleteAgain", group.name),
        acceptText: this.i18n.t("authenticatorGroupDeleteAccept"),
      }),
    );
    if (!second) {
      return;
    }
    this.busy.set(true);
    try {
      await this.authenticator.deleteGroup(group.id);
    } catch (error) {
      this.fail(error);
    } finally {
      this.busy.set(false);
    }
  }

  private fail(error: unknown): void {
    this.toast.showToast({
      variant: "error",
      title: null,
      message:
        error instanceof AuthenticatorGroupNameError
          ? this.i18n.t("authenticatorGroupNameInvalid")
          : this.i18n.t(authenticatorSaveErrorKey(error)),
    });
  }
}
