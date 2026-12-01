import { Injectable, Optional } from "@angular/core";
import { Router } from "@angular/router";
import { firstValueFrom, map, Observable } from "rxjs";

import { AutofillSettingsServiceAbstraction } from "@bitwarden/common/autofill/services/autofill-settings.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { ToastService } from "@bitwarden/components";
import { LoginTotpCard, LoginTotpLinkService, TotpLinkCandidate } from "@bitwarden/vault";

import {
  adoptAuthenticator,
  createLinkedTotp,
  describeLoginTotp,
  hostFromUri,
  rankLinkCandidates,
} from "../../../authenticator/authenticator-link";
import { AuthenticatorEntryView } from "../../../authenticator/authenticator.models";
import { clipboardClearMs } from "../../../authenticator/clipboard-delay";
import { AuthenticatorService } from "../../../authenticator/popup/authenticator.service";

@Injectable()
export class BrowserLoginTotpLinkService implements LoginTotpLinkService {
  constructor(
    private authenticator: AuthenticatorService,
    private router: Router,
    private platformUtils: PlatformUtilsService,
    private toast: ToastService,
    private i18n: I18nService,
    @Optional() private autofillSettings?: AutofillSettingsServiceAbstraction,
  ) {}

  card(
    totp: string,
    fallback: { username: string; siteName: string; cipherId: string | null },
  ): LoginTotpCard {
    const described = describeLoginTotp(totp, fallback);
    if (!described.linked) {
      return described;
    }
    return {
      ...described,
      notes: notesForCipher(this.authenticator.currentEntries(), fallback.cipherId),
    };
  }

  notesFor(cipherId: string | null): Observable<string> {
    return this.authenticator.state$.pipe(
      map((state) => notesForCipher(state.entries, cipherId)),
    );
  }

  async search(
    query: string,
    hint: { website: string; username: string },
  ): Promise<TotpLinkCandidate[]> {
    const state = await firstValueFrom(this.authenticator.state$);
    return rankLinkCandidates(state.entries, query, {
      host: hostFromUri(hint.website),
      username: hint.username,
    }).map(toCandidate);
  }

  adopt(
    candidate: TotpLinkCandidate,
    cipherId: string | null,
  ): { otpauth: string } | { blockedTitle: string } {
    return adoptAuthenticator(toEntry(candidate), cipherId);
  }

  create(
    input: string,
    username: string,
    siteName: string,
  ): { otpauth: string } | { error: "invalid" } {
    return createLinkedTotp(input, username, siteName);
  }

  async apply(otpauth: string, cipherId: string, notes?: string): Promise<Date | null> {
    return await this.authenticator.setLoginTotp(cipherId, otpauth, notes);
  }

  async detach(
    totp: string,
    cipherId: string | null,
    label: { name: string; issuer: string },
  ): Promise<Date | null> {
    return await this.authenticator.detachLoginTotp(totp, cipherId, label);
  }

  openAuthenticator(entryId: string): void {
    void this.router.navigate(["/authenticator", entryId]);
  }

  async copy(code: string): Promise<void> {
    const clearMs = this.autofillSettings
      ? clipboardClearMs(await firstValueFrom(this.autofillSettings.clearClipboardDelay$))
      : undefined;
    this.platformUtils.copyToClipboard(code, clearMs ? { clearMs } : undefined);
    this.toast.showToast({
      variant: "success",
      title: null,
      message: this.i18n.t("linkAuthenticatorCopied"),
    });
  }
}

function notesForCipher(
  entries: readonly AuthenticatorEntryView[],
  cipherId: string | null,
): string {
  if (!cipherId) {
    return "";
  }
  return entries.find((entry) => entry.loginCipherId === cipherId)?.notes ?? "";
}

function toCandidate(entry: AuthenticatorEntryView): TotpLinkCandidate {
  return {
    id: entry.id,
    name: entry.name,
    issuer: entry.issuer,
    secret: entry.secret,
    algorithm: entry.algorithm,
    digits: entry.digits,
    period: entry.period,
    kind: entry.kind,
    counter: entry.counter,
    loginCipherId: entry.loginCipherId,
    loginTitle: entry.loginTitle,
    host: entry.host,
    notes: entry.notes,
  };
}

function toEntry(candidate: TotpLinkCandidate): AuthenticatorEntryView {
  return {
    id: candidate.id,
    name: candidate.name,
    issuer: candidate.issuer,
    secret: candidate.secret,
    algorithm:
      candidate.algorithm === "SHA256" || candidate.algorithm === "SHA512"
        ? candidate.algorithm
        : "SHA1",
    digits: candidate.digits,
    period: candidate.period,
    notes: candidate.notes ?? "",
    favorite: false,
    sortOrder: 0,
    revisionDate: "",
    creationDate: "",
    undecryptable: false,
    kind: candidate.kind === "steam" || candidate.kind === "hotp" ? candidate.kind : "totp",
    counter: candidate.counter,
    loginCipherId: candidate.loginCipherId,
    loginTitle: candidate.loginTitle,
    host: candidate.host,
  };
}
