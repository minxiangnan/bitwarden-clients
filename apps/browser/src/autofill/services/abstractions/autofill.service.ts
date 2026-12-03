import { Observable } from "rxjs";

import { UriMatchStrategySetting } from "@bitwarden/common/models/domain/domain-service";
import { CommandDefinition } from "@bitwarden/common/platform/messaging";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";

import { AutofillMessageCommand } from "../../enums/autofill-message.enums";
import { InlineMenuFillType } from "../../enums/autofill-overlay.enum";
import AutofillField from "../../models/autofill-field";
import AutofillForm from "../../models/autofill-form";
import AutofillPageDetails from "../../models/autofill-page-details";
import { FillResult } from "../../types/fill-result";

export interface PageDetail {
  frameId: number;
  tab: chrome.tabs.Tab;
  details: AutofillPageDetails;
}

export interface AutoFillOptions {
  cipher: CipherView;
  pageDetails: PageDetail[];
  doc?: typeof self.document;
  tab: chrome.tabs.Tab;
  skipUsernameOnlyFill?: boolean;
  onlyEmptyFields?: boolean;
  fillNewPassword?: boolean;
  skipLastUsed?: boolean;
  allowUntrustedIframe?: boolean;
  allowTotpAutofill?: boolean;
  autoSubmitLogin?: boolean;
  focusedFieldForm?: string;
  focusedFieldOpid?: string;
  inlineMenuFillType?: InlineMenuFillType;
}

interface FormDataBase {
  form: AutofillForm;
  password: AutofillField;
  passwords: AutofillField[];
}

export interface FormDataWithUsername extends FormDataBase {
  username: AutofillField;
}

export interface FormDataPasswordOnly extends FormDataBase {
  username: null;
}

export type FormData = FormDataWithUsername | FormDataPasswordOnly;

export interface GenerateFillScriptOptions {
  skipUsernameOnlyFill: boolean;
  onlyEmptyFields: boolean;
  fillNewPassword: boolean;
  allowTotpAutofill: boolean;
  autoSubmitLogin: boolean;
  cipher: CipherView;
  /**
   * Whether the account is entitled to TOTP for this cipher. Gates filling the value only,
   * `allowTotpAutofill` gates whether TOTP fields are identified.
   */
  canAccessTotp: boolean;
  tabUrl: string;
  defaultUriMatch: UriMatchStrategySetting;
  focusedFieldOpid?: string;
  inlineMenuFillType?: InlineMenuFillType;
  /**
   * A TOTP already resolved for this fill, including a wait for the next code
   * when the current window is about to roll. When set, the fill script uses
   * these digits and does not ask the TOTP service again.
   */
  resolvedTotpCode?: string;
}

export type CollectPageDetailsResponseMessage = {
  tab: chrome.tabs.Tab;
  details: AutofillPageDetails;
  sender?: string;
};

export const COLLECT_PAGE_DETAILS_RESPONSE_COMMAND =
  new CommandDefinition<CollectPageDetailsResponseMessage>(
    AutofillMessageCommand.collectPageDetailsResponse,
  );

export abstract class AutofillService {
  enableInlineMenuAnimation$!: Observable<boolean>;
  enableNotificationAnimation$!: Observable<boolean>;
  /** Non-null asserted. */
  collectPageDetailsFromTab$!: (tab: chrome.tabs.Tab, frameId?: number) => Observable<PageDetail[]>;
  /** Non-null asserted. */
  loadAutofillScriptsOnInstall!: () => Promise<void>;
  /** Non-null asserted. */
  reloadAutofillScripts!: () => Promise<void>;
  /** Non-null asserted. */
  injectAutofillScripts!: (
    tab: chrome.tabs.Tab,
    frameId?: number,
    triggeringOnPageLoad?: boolean,
  ) => Promise<void>;
  /** Re-injects the collector into every frame after a fill found nothing. */
  reinjectAutofillScripts!: (tab: chrome.tabs.Tab) => Promise<void>;
  /** Non-null asserted. */
  getFormsWithPasswordFields!: (pageDetails: AutofillPageDetails) => FormData[];
  /**
   * Fills a concrete cipher into the instructed tab/frame(s) and reports the
   * outcome. Cipher selection and active-tab verification are the caller's concern.
   *
   * If you're calling this method, you're probably doing it wrong. Use the
   * {@link AutofillOrchestrator} to request an autofill!
   */
  doAutoFill!: (options: AutoFillOptions) => Promise<FillResult>;
  /** Supplies a TOTP seed from the authenticator list when the login has none. */
  setAuthenticatorTotpLookup!: (lookup: (url: string) => Promise<string | null>) => void;
  /** Supplies a TOTP seed from an authenticator row linked to this cipher id. */
  setAuthenticatorCipherLookup!: (lookup: (cipherId: string) => Promise<string | null>) => void;
  /**
   * Login ids that should show the second-factor mark. One call decrypts the
   * authenticator list and checks every cipher, so the menu does not do it per row.
   */
  setSecondFactorLookup!: (
    lookup: (ciphers: CipherView[]) => Promise<ReadonlySet<string>>,
  ) => void;
  secondFactorCipherIds!: (ciphers: CipherView[]) => Promise<ReadonlySet<string>>;
  /**
   * The seed for this login: its own TOTP, then a linked authenticator row,
   * then the URL lookup when `url` is given.
   */
  seedForCipher!: (cipher: CipherView, url?: string) => Promise<string | null>;
  /** Non-null asserted. */
  setAutoFillOnPageLoadOrgPolicy!: () => Promise<void>;
  /** Non-null asserted. */
  isPasswordRepromptRequired!: (
    cipher: CipherView,
    tab: chrome.tabs.Tab,
    action?: string,
  ) => Promise<boolean>;
}
