import AutofillField from "../models/autofill-field";
import AutofillForm from "../models/autofill-form";
import AutofillPageDetails from "../models/autofill-page-details";
import { AutoFillConstants } from "../services/autofill-constants";

export const KeywordMatchMode = Object.freeze({
  AppearsWithin: "appearsWithin",
  MatchesToken: "matchesToken",
} as const);
export type KeywordMatchMode = (typeof KeywordMatchMode)[keyof typeof KeywordMatchMode];

// Module-level cache
const autofillFieldKeywordsCache: WeakMap<
  AutofillField,
  { keywordsSet: Set<string>; stringValue: string }
> = new WeakMap();

const autofillFormKeywordsCache: WeakMap<
  AutofillForm,
  { keywordsSet: Set<string>; stringValue: string }
> = new WeakMap();

/**
 * Normalizes and tokenizes a single attribute value string into a set of keyword tokens.
 * Produces the full lowercased value, tokens split on non-alphanumeric characters (after
 * hyphen removal), and tokens split after additional space removal (e.g. "user id" → "userid").
 */
function tokenizeValue(value: string): Set<string> {
  const keywordsSet = new Set<string>();
  let keywordEl = value.toLowerCase();
  keywordsSet.add(keywordEl);
  keywordEl = keywordEl.replace(/-/g, "");
  keywordEl.split(/[^\p{L}\d]+/gu).forEach((k) => {
    if (k) {
      keywordsSet.add(k);
    }
  });
  keywordEl
    .replace(/\s/g, "")
    .split(/[^\p{L}\d]+/gu)
    .forEach((k) => {
      if (k) {
        keywordsSet.add(k);
      }
    });
  return keywordsSet;
}

/**
 * Collects and tokenizes all qualifying attribute values from a field into a unified
 * keyword set and a comma-joined string value. Results are cached per field reference
 * in {@link autofillFieldKeywordsCache} to avoid redundant computation across repeated calls.
 */
function buildAutofillFieldKeywords(field: AutofillField) {
  if (autofillFieldKeywordsCache.has(field)) {
    return autofillFieldKeywordsCache.get(field)!;
  }
  const attributeValues = [
    field.htmlID,
    field.htmlName,
    field.htmlClass,
    field.type,
    field.title,
    field.placeholder,
    field.autoCompleteType,
    field.dataSetValues,
    field["label-data"],
    field["label-aria"],
    field["label-left"],
    field["label-right"],
    field["label-tag"],
    field["label-top"],
    field["aria-describedby"],
  ];
  const keywordsSet = new Set<string>();
  for (const attributeValue of attributeValues) {
    if (!attributeValue || typeof attributeValue !== "string") {
      continue;
    }
    tokenizeValue(attributeValue).forEach((k) => keywordsSet.add(k));
  }
  const result = { keywordsSet, stringValue: Array.from(keywordsSet).join(",") };
  autofillFieldKeywordsCache.set(field, result);
  return result;
}

/**
 * True if any keyword matches a token from the field. With `appearsWithin` (default), the
 * keyword may appear as a substring of any token; `matchesToken` requires an exact token.
 * Hyphens are stripped from keywords before matching.
 */
export function fieldContainsKeyword(
  field: AutofillField,
  keywords: readonly string[],
  mode: KeywordMatchMode = KeywordMatchMode.AppearsWithin,
): boolean {
  const parsedKeywords = keywords.map((k) => k.replace(/-/g, ""));
  const { keywordsSet, stringValue } = buildAutofillFieldKeywords(field);
  if (mode === KeywordMatchMode.AppearsWithin) {
    return parsedKeywords.some((k) => stringValue.indexOf(k) > -1);
  }
  return parsedKeywords.some((k) => keywordsSet.has(k));
}

/**
 * True if any keyword matches a token from the form. With `appearsWithin` (default), the
 * keyword may appear as a substring of any token; `matchesToken` requires an exact token.
 * Hyphens are stripped from keywords before matching.
 */
export function formContainsKeyword(
  form: AutofillForm,
  keywords: readonly string[],
  mode: KeywordMatchMode = KeywordMatchMode.AppearsWithin,
): boolean {
  const parsedKeywords = keywords.map((k) => k.replace(/-/g, ""));
  const { keywordsSet, stringValue } = buildAutofillFormKeywords(form);
  if (mode === KeywordMatchMode.AppearsWithin) {
    return parsedKeywords.some((k) => stringValue.indexOf(k) > -1);
  }
  return parsedKeywords.some((k) => keywordsSet.has(k));
}

/**
 * Tokenizes form attrs only — heading text is handled by classifyHeadings.
 */
function buildAutofillFormKeywords(form: AutofillForm) {
  if (autofillFormKeywordsCache.has(form)) {
    return autofillFormKeywordsCache.get(form)!;
  }
  const stringAttributes = [form.htmlID, form.htmlName, form.htmlAction, form.htmlClass];
  const keywordsSet = new Set<string>();
  for (const attributeValue of stringAttributes) {
    if (!attributeValue || typeof attributeValue !== "string") {
      continue;
    }
    tokenizeValue(attributeValue).forEach((k) => keywordsSet.add(k));
  }
  const result = { keywordsSet, stringValue: Array.from(keywordsSet).join(",") };
  autofillFormKeywordsCache.set(form, result);
  return result;
}

/**
 * Walks headings closest-first; first match against the login or identity keyword
 * lists wins, silent headings skipped. Returns a context signal, not a verdict.
 */
export function classifyHeadings(
  headings: readonly string[] | undefined,
  loginKeywords: readonly string[],
  identityKeywords: readonly string[],
): "login" | "identity" | "ambiguous" {
  if (!headings?.length) {
    return "ambiguous";
  }
  const loginTokens = loginKeywords.map((k) => k.replace(/-/g, "").toLowerCase());
  const identityTokens = identityKeywords.map((k) => k.replace(/-/g, "").toLowerCase());
  for (const heading of headings) {
    if (!heading) {
      continue;
    }
    const stringValue = Array.from(tokenizeValue(heading)).join(",");
    if (loginTokens.some((k) => stringValue.indexOf(k) > -1)) {
      return "login";
    }
    if (identityTokens.some((k) => stringValue.indexOf(k) > -1)) {
      return "identity";
    }
  }
  return "ambiguous";
}

/**
 * Gathers and normalizes keywords from a potential submit button element. Used
 * to verify if the element submits a login or change password form.
 *
 * @param element - The element to gather keywords from.
 */
export function getSubmitButtonKeywordsSet(element: HTMLElement): Set<string> {
  const keywords = [
    element.textContent,
    element.getAttribute("type"),
    element.getAttribute("value"),
    element.getAttribute("aria-label"),
    element.getAttribute("aria-labelledby"),
    element.getAttribute("aria-describedby"),
    element.getAttribute("title"),
    element.getAttribute("id"),
    element.getAttribute("name"),
    element.getAttribute("class"),
  ];

  const keywordsSet = new Set<string>();
  for (const keyword of keywords) {
    if (typeof keyword === "string") {
      // Iterate over all keywords metadata and split them by non-letter characters.
      // This ensures we check against individual words and not the entire string.
      keyword
        .toLowerCase()
        .replace(/[-\s]/g, "")
        .split(/[^\p{L}]+/gu)
        .forEach((splitKeyword) => {
          if (splitKeyword) {
            keywordsSet.add(splitKeyword);
          }
        });
    }
  }

  return keywordsSet;
}

/**
 * True if the field's parent form carries a non-login signal, scanned against
 * {@link AutoFillConstants.StrongNonLoginKeywords}.
 */
function isNonLoginFormContext(field: AutofillField, pageDetails: AutofillPageDetails): boolean {
  const fieldForm = field.form;
  if (!fieldForm) {
    return false;
  }

  const parentForm = pageDetails.forms?.[fieldForm];
  if (!parentForm) {
    return false;
  }

  return formContainsKeyword(parentForm, AutoFillConstants.StrongNonLoginKeywords);
}

/**
 * True if the field or any same-form sibling matches a keyword.
 * Returns false when the field has no form to scope siblings against.
 */
function anyFieldInFormMatches(
  field: AutofillField,
  pageDetails: AutofillPageDetails,
  keywords: readonly string[],
): boolean {
  if (fieldContainsKeyword(field, keywords)) {
    return true;
  }

  if (!field.form) {
    return false;
  }

  return pageDetails.fields.some(
    (sibling) =>
      sibling !== field && sibling.form === field.form && fieldContainsKeyword(sibling, keywords),
  );
}

/**
 * Checks form context plus field/siblings for non-login keywords. Headings are
 * deferred to isAmbiguousFieldNonLogin pending a confidence-weighting system.
 */
export function isNonLoginUsernameField(
  field: AutofillField,
  pageDetails: AutofillPageDetails,
): boolean {
  if (isNonLoginFormContext(field, pageDetails)) {
    return true;
  }

  return anyFieldInFormMatches(field, pageDetails, AutoFillConstants.StrongNonLoginKeywords);
}

function fieldOrder(field: AutofillField, index: number): number {
  return typeof field.elementNumber === "number" ? field.elementNumber : index;
}

function fieldsInDocumentOrder(pageDetails: AutofillPageDetails) {
  return (pageDetails.fields ?? [])
    .map((candidate, index) => ({ candidate, index, order: fieldOrder(candidate, index) }))
    .sort((a, b) => a.order - b.order || a.index - b.index);
}

function sameField(left: AutofillField, right: AutofillField): boolean {
  return left === right || (left.opid != null && left.opid === right.opid);
}

const SEARCH_PHRASE = /搜索|查找|search|filter|query/i;
const COMMENT_PHRASE = /评论|留言|comment/i;

function fieldTextValues(field: AutofillField): string[] {
  return [
    field.htmlName,
    field.htmlID,
    field.placeholder,
    field["label-aria"],
    field["label-tag"],
    field["label-left"],
    field["label-top"],
    field.title,
  ].filter((value): value is string => typeof value === "string" && value.length > 0);
}

function fieldTokens(value: string): string[] {
  return value
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 0);
}

/**
 * Search boxes never get a login key. `q` counts only as a whole token, so a
 * QQ number or a field named `request` is not a search box. An ancestor
 * `role=search` is recorded on the field as `searchContext` while collecting.
 */
export function isSearchLikeField(field: AutofillField): boolean {
  if (field.type === "search" || field.searchContext === true) {
    return true;
  }
  for (const value of fieldTextValues(field)) {
    if (SEARCH_PHRASE.test(value)) {
      return true;
    }
    if (fieldTokens(value).includes("q")) {
      return true;
    }
  }
  return false;
}

/** A comment box is not a login, even when it is the only text field on the page. */
export function isCommentLikeField(field: AutofillField): boolean {
  return fieldTextValues(field).some((value) => COMMENT_PHRASE.test(value));
}

/**
 * A visible text, email, or tel input that can hold a login name. TOTP boxes
 * are skipped so a code field sitting between the name and the password does
 * not take the name's place.
 */
function isVisibleLoginTextField(field: AutofillField): boolean {
  if (
    field.viewable !== true ||
    field.disabled ||
    isSearchLikeField(field) ||
    isCommentLikeField(field)
  ) {
    return false;
  }
  if (
    field.type !== "text" &&
    field.type !== "email" &&
    field.type !== "tel" &&
    field.type !== "number"
  ) {
    return false;
  }
  if (field.autoCompleteType === "one-time-code") {
    return false;
  }
  // One digit per box. Those are a code, not a username, even when the
  // heading says 登录.
  if (field.maxLength === 1) {
    return false;
  }
  if (
    fieldContainsKeyword(field, [
      ...AutoFillConstants.TotpFieldNames,
      ...AutoFillConstants.RecoveryCodeFieldNames,
    ])
  ) {
    return false;
  }
  if (
    fieldContainsKeyword(
      field,
      AutoFillConstants.AbbreviatedTotpFieldNames,
      KeywordMatchMode.MatchesToken,
    )
  ) {
    return false;
  }
  return true;
}

function fieldHintMatchesPasswordToken(field: AutofillField): boolean {
  const hint = [
    field.htmlID,
    field.htmlName,
    field.placeholder,
    field["label-aria"],
    field["label-tag"],
  ]
    .filter((value): value is string => typeof value === "string" && value.length > 0)
    .join("");
  const cleaned = hint.toLowerCase().replace(/[\s_-]/g, "");
  return AutoFillConstants.PasswordFieldNameTokens.some((token) =>
    cleaned.includes(token.toLowerCase()),
  );
}

function isVisibleLoginPasswordField(field: AutofillField): boolean {
  const passwordTyped = field.type === "password";
  const passwordLikeText = field.type === "text" && fieldHintMatchesPasswordToken(field);
  if (field.viewable !== true || (!passwordTyped && !passwordLikeText)) {
    return false;
  }
  if (field.autoCompleteType === "new-password") {
    return false;
  }
  return !fieldContainsKeyword(field, AutoFillConstants.AccountCreationFieldKeywords);
}

/**
 * True when `field` is the closest visible text input before a login password.
 *
 * Login pages often leave the account box without `autocomplete`, without a
 * shared `<form>`, and with a placeholder that keyword lists do not contain
 * (for example `<子用户名>@<主账号 ID>`). The password box is still obvious.
 * The text input directly above it is the account name.
 */
export function isNearestVisibleTextFieldBeforePassword(
  field: AutofillField,
  pageDetails: AutofillPageDetails,
): boolean {
  if (!isVisibleLoginTextField(field) || isNonLoginUsernameField(field, pageDetails)) {
    return false;
  }

  const ordered = fieldsInDocumentOrder(pageDetails);
  const fieldPos = ordered.findIndex((entry) => sameField(entry.candidate, field));
  if (fieldPos < 0) {
    return false;
  }

  let passwordPos = -1;
  for (let i = fieldPos + 1; i < ordered.length; i++) {
    if (isVisibleLoginPasswordField(ordered[i].candidate)) {
      passwordPos = i;
      break;
    }
  }
  if (passwordPos < 0) {
    return false;
  }

  for (let i = passwordPos - 1; i > fieldPos; i--) {
    const between = ordered[i].candidate;
    if (isVisibleLoginTextField(between) && !isNonLoginUsernameField(between, pageDetails)) {
      return false;
    }
  }
  return true;
}

const ACCOUNT_ID_HINT = /账号|帐号|账户|租户|account\s*id|root\s*account/iu;

/**
 * Hints that a text box is the account name on a page that has not shown a
 * password yet (Google `identifier`, Microsoft `loginfmt`, Apple
 * `account_name`, or a Chinese phone / 账号 step).
 */
const STANDALONE_LOGIN_HINT =
  /邮箱|邮件|手机|账号|帐号|账户|用户名|loginfmt|identifier|account_name|session_key|userid|user_login/iu;

function pageHasVisibleLoginPassword(pageDetails: AutofillPageDetails): boolean {
  return (pageDetails.fields ?? []).some((candidate) => isVisibleLoginPasswordField(candidate));
}

/**
 * True for the only account box on a username step. It is not used once a
 * password is on the page, so an extra 账号 box cannot look like a second
 * username and hide the password key.
 */
export function isStandaloneLoginIdentifier(
  field: AutofillField,
  pageDetails: AutofillPageDetails,
): boolean {
  if (!isVisibleLoginTextField(field) || pageHasVisibleLoginPassword(pageDetails)) {
    return false;
  }
  if (field.type === "tel") {
    return true;
  }
  const hint = [
    field.htmlID,
    field.htmlName,
    field.placeholder,
    field["label-aria"],
    field["label-tag"],
  ]
    .filter((value): value is string => typeof value === "string" && value.length > 0)
    .join(" ");
  return STANDALONE_LOGIN_HINT.test(hint);
}

const LOGIN_TEXT = /邮箱|邮件|手机|账号|帐号|账户|用户名/;

function tokenHasLoginWord(token: string): boolean {
  return (
    token.includes("user") ||
    token.includes("login") ||
    token.includes("email") ||
    token === "account" ||
    token === "phone" ||
    token === "mobile" ||
    token === "identifier" ||
    token === "loginfmt" ||
    token === "userid"
  );
}

/**
 * A password-less text box is a login only with a positive signal. A lone
 * unlabeled box (a settings field, a comment, a search the page did not mark)
 * is not enough: when the evidence is thin, the key stays hidden.
 */
function hasExplicitLoginSignal(field: AutofillField): boolean {
  const autocomplete = (field.autoCompleteType ?? "").toLowerCase();
  if (
    autocomplete.includes("username") ||
    autocomplete.includes("email") ||
    autocomplete.includes("tel")
  ) {
    return true;
  }
  if (field.type === "email" || field.type === "tel") {
    return true;
  }
  return fieldTextValues(field).some(
    (value) => LOGIN_TEXT.test(value) || fieldTokens(value).some(tokenHasLoginWord),
  );
}

/**
 * The only account box on a page that has no password yet. It still needs a
 * login signal (autocomplete, 账号/手机/邮箱, user/login/email). Search boxes
 * are not counted, so a tenancy name next to a site search still gets the key.
 */
export function isLoneLoginIdentifier(
  field: AutofillField,
  pageDetails: AutofillPageDetails,
): boolean {
  if (
    !isVisibleLoginTextField(field) ||
    !hasExplicitLoginSignal(field) ||
    pageHasVisibleLoginPassword(pageDetails)
  ) {
    return false;
  }
  const visible = (pageDetails.fields ?? []).filter((candidate) =>
    isVisibleLoginTextField(candidate),
  );
  return visible.length === 1 && visible[0] === field;
}

const LOGIN_FORM_HINT =
  /登录|注册|sign[\s-]?in|log[\s-]?in|signup|sign[\s-]?up|register|create[\s-]?account/i;

/**
 * A text box inside a login or registration form. The form's id, name,
 * action, class, or heading has to say so. A search box in that form does
 * not qualify, because search is excluded before this runs.
 */
export function isLoginFormTextField(
  field: AutofillField,
  pageDetails: AutofillPageDetails,
): boolean {
  if (!isVisibleLoginTextField(field)) {
    return false;
  }
  const form = field.form ? pageDetails.forms?.[field.form] : undefined;
  if (!form) {
    return false;
  }
  const headings = Array.isArray(form.htmlAncestorHeadings) ? form.htmlAncestorHeadings : [];
  const blob = [form.htmlID, form.htmlName, form.htmlAction, form.htmlClass, ...headings]
    .filter((value): value is string => typeof value === "string" && value.length > 0)
    .join(" ");
  return LOGIN_FORM_HINT.test(blob);
}

/**
 * True for an account-id box that sits before the password on a sub-user login
 * (主账号, 租户名). It is not the fill target when a closer username exists, but
 * it still gets the inline icon. A search box does not match this hint.
 */
export function isAccountIdFieldBeforePassword(
  field: AutofillField,
  pageDetails: AutofillPageDetails,
): boolean {
  if (!isVisibleLoginTextField(field)) {
    return false;
  }
  const hint = [field.htmlID, field.htmlName, field.placeholder].filter(Boolean).join(" ");
  if (!ACCOUNT_ID_HINT.test(hint)) {
    return false;
  }
  const ordered = fieldsInDocumentOrder(pageDetails);
  const fieldPos = ordered.findIndex((entry) => sameField(entry.candidate, field));
  if (fieldPos < 0) {
    return false;
  }
  return ordered.slice(fieldPos + 1).some((entry) => isVisibleLoginPasswordField(entry.candidate));
}

const SUB_USER_HINT = /子用户|子账号|子帐号|用户名|username|user\s*name|ram\s*用户/iu;

export type SubAccountFieldValues = {
  account: AutofillField;
  user: AutofillField;
  accountValue: string;
  userValue: string;
};

/**
 * A stored `子用户名@主账号` (or `user@tenant`) split across two boxes.
 *
 * The split runs only when the page has both an account-id box and a separate
 * sub-user box before the password. One combined box keeps the whole username,
 * including a Tencent placeholder that mentions both parts.
 */
export function subAccountFieldValues(
  pageDetails: AutofillPageDetails,
  passwordField: AutofillField,
  username: string,
): SubAccountFieldValues | null {
  const at = username.indexOf("@");
  if (at <= 0 || at >= username.length - 1) {
    return null;
  }
  const userValue = username.slice(0, at).trim();
  const accountValue = username.slice(at + 1).trim();
  if (!userValue || !accountValue) {
    return null;
  }

  const ordered = fieldsInDocumentOrder(pageDetails);
  const passwordPos = ordered.findIndex((entry) => sameField(entry.candidate, passwordField));
  if (passwordPos < 0) {
    return null;
  }
  const preceding = ordered
    .slice(0, passwordPos)
    .map((entry) => entry.candidate)
    .filter((field) => isVisibleLoginTextField(field));
  const account = preceding.find((field) => isAccountIdFieldBeforePassword(field, pageDetails));
  if (!account) {
    return null;
  }
  const user = preceding.find(
    (field) => !sameField(field, account) && SUB_USER_HINT.test(fieldTextValues(field).join(" ")),
  );
  if (!user) {
    return null;
  }
  return { account, user, accountValue, userValue };
}

/**
 * The visible text, email, or tel input that sits closest before `passwordField`.
 * Readonly is ignored: some login pages keep the account box readonly until the
 * first click, and the fill path clears that flag before writing.
 */
export function nearestVisibleTextFieldBeforePassword(
  pageDetails: AutofillPageDetails,
  passwordField: AutofillField,
): AutofillField | null {
  const ordered = fieldsInDocumentOrder(pageDetails);
  const passwordPos = ordered.findIndex((entry) => sameField(entry.candidate, passwordField));
  if (passwordPos < 0) {
    return null;
  }

  for (let i = passwordPos - 1; i >= 0; i--) {
    const candidate = ordered[i].candidate;
    if (isVisibleLoginTextField(candidate) && !isNonLoginUsernameField(candidate, pageDetails)) {
      return candidate;
    }
  }
  return null;
}

/**
 * Tie-break for an ambiguously structured login input (lone username, no password).
 * Headings go through classifyHeadings; a closer login signal short-circuits.
 */
export function isAmbiguousFieldNonLogin(
  field: AutofillField,
  pageDetails: AutofillPageDetails,
): boolean {
  const keywords = AutoFillConstants.ComprehensiveNonLoginKeywords;
  const parentForm = field.form ? pageDetails.forms?.[field.form] : undefined;

  if (parentForm) {
    const headingClassification = classifyHeadings(
      parentForm.htmlAncestorHeadings,
      AutoFillConstants.StrongLoginHeadingKeywords,
      keywords,
    );
    if (headingClassification === "login") {
      return false;
    }
    if (headingClassification === "identity") {
      return true;
    }
    if (formContainsKeyword(parentForm, keywords)) {
      return true;
    }
  }

  return anyFieldInFormMatches(field, pageDetails, keywords);
}

const SECOND_FACTOR_TEXT =
  /二次验证|两步验证|登录保护|虚拟\s*mfa|动态口令|authenticator|two[-\s]?factor|one[-\s]?time|\b2fa\b|\bmfa\b/i;

const OTP_WORD = /验证码|动态口令|校验码|动态码/;

function isOtpInputType(field: AutofillField): boolean {
  return (
    field.type === "text" ||
    field.type === "tel" ||
    field.type === "number" ||
    field.type === "hidden"
  );
}

function hasBoundedLength(field: AutofillField, min: number, max: number): boolean {
  const length = field.maxLength;
  return typeof length === "number" && length >= min && length <= max && length !== 999;
}

/** A field that says it wants a one-time code, by autocomplete or by name. */
export function isExplicitOtpField(field: AutofillField): boolean {
  if (field.autoCompleteType === "one-time-code") {
    return true;
  }
  // `username` with a stray `2fa` label is still the account name.
  if (fieldContainsKeyword(field, AutoFillConstants.UnambiguousUsernameFieldNames)) {
    return false;
  }
  if (fieldContainsKeyword(field, AutoFillConstants.RecoveryCodeFieldNames)) {
    return false;
  }
  if (fieldContainsKeyword(field, AutoFillConstants.TotpFieldNames)) {
    return true;
  }
  return fieldContainsKeyword(
    field,
    AutoFillConstants.AbbreviatedTotpFieldNames,
    KeywordMatchMode.MatchesToken,
  );
}

function pageMentionsSecondFactor(pageDetails: AutofillPageDetails): boolean {
  const text = `${pageDetails.title ?? ""} ${pageDetails.visibleText ?? ""}`;
  return SECOND_FACTOR_TEXT.test(text);
}

function pageMentionsCode(pageDetails: AutofillPageDetails): boolean {
  const text = `${pageDetails.title ?? ""} ${pageDetails.visibleText ?? ""}`;
  return pageMentionsSecondFactor(pageDetails) || OTP_WORD.test(text);
}

function byElementNumber(left: AutofillField, right: AutofillField): number {
  return (left.elementNumber ?? 0) - (right.elementNumber ?? 0);
}

/**
 * Fields that should receive a TOTP on this page. A login password wins: digit
 * boxes beside a password are a captcha, not a second factor. `autocomplete=
 * one-time-code` and an explicit TOTP name still count.
 */
export function otpTargets(pageDetails: AutofillPageDetails): AutofillField[] {
  const fields = (pageDetails.fields ?? []).filter(
    (field) => !field.disabled && isOtpInputType(field),
  );
  const passwordPresent = pageHasVisibleLoginPassword(pageDetails);
  const explicit = fields.filter((field) => field.viewable === true && isExplicitOtpField(field));
  if (explicit.length === 1) {
    return explicit;
  }
  const explicitDigits = explicit.filter((field) => field.maxLength === 1).sort(byElementNumber);
  if (explicitDigits.length >= 4 && explicitDigits.length <= 8) {
    return explicitDigits;
  }
  if (explicit.length > 1) {
    return [explicit[0]];
  }
  if (passwordPresent) {
    return [];
  }

  const digits = fields
    .filter((field) => field.viewable === true && field.maxLength === 1)
    .sort(byElementNumber);
  if (digits.length >= 4 && digits.length <= 8) {
    return digits;
  }

  const single = fields.filter((field) => field.viewable === true && hasBoundedLength(field, 4, 8));
  if (single.length === 1 && pageMentionsCode(pageDetails)) {
    return single;
  }

  if (!pageMentionsCode(pageDetails) || digits.length > 0) {
    return [];
  }
  const hidden = fields.filter(
    (field) =>
      field.viewable !== true &&
      (hasBoundedLength(field, 4, 8) ||
        field.autoCompleteType === "one-time-code" ||
        isExplicitOtpField(field)),
  );
  return hidden.length === 1 ? hidden : [];
}

/**
 * A page whose job is to collect a second factor. A visible login password
 * means this is still the login form.
 */
export function isSecondFactorPage(pageDetails: AutofillPageDetails | null | undefined): boolean {
  if (!pageDetails || pageHasVisibleLoginPassword(pageDetails)) {
    return false;
  }
  const targets = otpTargets(pageDetails);
  if (!targets.length) {
    return false;
  }
  const splitBoxes = targets.length >= 4 && targets.every((field) => field.maxLength === 1);
  if (splitBoxes) {
    return true;
  }
  // A username next to a code, with no second-factor copy, is still the login step.
  const accountField = (pageDetails.fields ?? []).some(
    (field) => isVisibleLoginTextField(field) && !isExplicitOtpField(field),
  );
  if (accountField && !pageMentionsSecondFactor(pageDetails)) {
    return false;
  }
  if (targets.some((field) => isExplicitOtpField(field))) {
    return true;
  }
  return pageMentionsCode(pageDetails);
}

/**
 * The typed account is the saved username, or the user or owner id on either
 * side of the first `@`.
 */
export function usernameMatches(
  stored: string | null | undefined,
  typed: string | null | undefined,
): boolean {
  const saved = (stored ?? "").trim().toLowerCase();
  const entered = (typed ?? "").trim().toLowerCase();
  if (!saved || !entered) {
    return false;
  }
  if (saved === entered) {
    return true;
  }
  const at = saved.indexOf("@");
  if (at <= 0) {
    return false;
  }
  const user = saved.slice(0, at);
  const account = saved.slice(at + 1);
  return entered === user || entered === account;
}

/**
 * The saved username appears in the page text. A `user@owner` login matches
 * when both parts are on the page, so a parenthetical sub-user id is not required.
 */
export function cipherMatchesPageText(
  username: string | null | undefined,
  text: string | null | undefined,
): boolean {
  const saved = (username ?? "").trim().toLowerCase();
  const haystack = (text ?? "").toLowerCase();
  if (!saved || !haystack) {
    return false;
  }
  if (haystack.includes(saved)) {
    return true;
  }
  const at = saved.indexOf("@");
  if (at <= 0) {
    return saved.length >= 4 && haystack.includes(saved);
  }
  const user = saved.slice(0, at);
  const account = saved.slice(at + 1);
  return (
    user.length >= 2 && account.length >= 4 && haystack.includes(user) && haystack.includes(account)
  );
}
