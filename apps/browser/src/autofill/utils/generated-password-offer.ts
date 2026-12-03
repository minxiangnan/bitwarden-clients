import AutofillField from "../models/autofill-field";
import AutofillPageDetails from "../models/autofill-page-details";

const LOGIN_TEXT = /登录|登陆|登入|sign[\s-]*in|log[\s-]*in/i;

/**
 * Page purpose for registration, a password change, or a password reset.
 * A sentence that only mentions resetting ("请联系管理员重置密码") is not a purpose.
 */
const ACCOUNT_PURPOSE =
  /注册|登记|sign[\s-]*up|register|signup|修改密码|更改密码|更新密码|重置密码|找回密码|change[\s-]*password|reset[\s-]*(?:your[\s-]*)?password|create[\s-]*(?:an[\s-]*)?account|\/reset\b|\/register\b|\/signup\b|\/sign-up\b/i;

const NEW_OR_CONFIRM =
  /新密码|确认密码|确认新密码|重复密码|再次输入|new[\s-]*password|confirm[\s-]*password|create[\s-]*password|retype[\s-]*password|repeat[\s-]*password/i;

const CURRENT_OR_OLD =
  /旧密码|当前密码|原密码|现密码|current[\s-]*password|old[\s-]*password|previous[\s-]*password/i;

const IDENTIFIER_TYPES = new Set(["text", "email", "tel", "number"]);

/**
 * A login form is one password field plus a username, or login text on the
 * page. A wrong `autocomplete=new-password` does not change that. A real
 * registration, change, or reset purpose still wins.
 */
export function isLoginShapedForm(
  field: AutofillField,
  pageDetails: AutofillPageDetails | undefined,
): boolean {
  if (!pageDetails?.fields?.length || !isPasswordInput(field)) {
    return false;
  }

  const fields = fieldsInScope(field, pageDetails);
  if (fields.filter(isPasswordInput).length !== 1) {
    return false;
  }

  // A new-password or confirm field, or a page whose purpose is registration,
  // a password change, or a reset, is not a login form. Login text elsewhere
  // on that page does not turn it back into one.
  if (NEW_OR_CONFIRM.test(fieldHint(field)) || hasAccountPurpose(field, pageDetails)) {
    return false;
  }

  return fields.some(isAccountIdentifier) || hasLoginText(field, pageDetails);
}

/**
 * Generated-password suggestions belong on registration, account creation,
 * and change or reset forms. A normal login form never qualifies.
 */
export function shouldOfferGeneratedPassword(
  field: AutofillField,
  pageDetails: AutofillPageDetails | undefined,
): boolean {
  if (!isPasswordInput(field) || isCurrentOrOldPassword(field)) {
    return false;
  }
  if (isLoginShapedForm(field, pageDetails)) {
    return false;
  }
  if (hasNewPasswordAutocomplete(field) || NEW_OR_CONFIRM.test(fieldHint(field))) {
    return true;
  }
  if (!pageDetails?.fields) {
    return false;
  }
  if (hasAccountPurpose(field, pageDetails)) {
    return true;
  }

  const passwords = fieldsInScope(field, pageDetails).filter(isPasswordInput);
  if (passwords.length < 2) {
    return false;
  }
  const anotherNewPassword = passwords.some(
    (candidate) =>
      !sameField(candidate, field) &&
      (NEW_OR_CONFIRM.test(fieldHint(candidate)) || hasNewPasswordAutocomplete(candidate)),
  );
  const anotherCurrentPassword = passwords.some(
    (candidate) => !sameField(candidate, field) && isCurrentOrOldPassword(candidate),
  );
  if (anotherNewPassword || anotherCurrentPassword) {
    return true;
  }

  const ordered = [...passwords].sort(
    (left, right) => (left.elementNumber ?? 0) - (right.elementNumber ?? 0),
  );
  return ordered.findIndex((candidate) => sameField(candidate, field)) > 0;
}

function fieldsInScope(field: AutofillField, pageDetails: AutofillPageDetails): AutofillField[] {
  if (field.form && pageDetails.forms?.[field.form]) {
    return pageDetails.fields.filter((candidate) => candidate.form === field.form);
  }
  return pageDetails.fields;
}

function asText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function isPasswordInput(field: AutofillField): boolean {
  const type = asText(field.type).toLowerCase();
  if (type === "password") {
    return true;
  }
  const autocomplete = asText(field.autoCompleteType).toLowerCase();
  return autocomplete.includes("current-password") || autocomplete.includes("new-password");
}

function isAccountIdentifier(field: AutofillField): boolean {
  if (isPasswordInput(field)) {
    return false;
  }
  const type = asText(field.type || "text").toLowerCase();
  if (!IDENTIFIER_TYPES.has(type)) {
    return false;
  }
  return !/captcha|验证码|校验码|otp|search|搜索/.test(fieldHint(field));
}

function fieldHint(field: AutofillField): string {
  return [asText(field.htmlName), asText(field.htmlID), asText(field.placeholder)]
    .filter(Boolean)
    .join(" ");
}

function hasNewPasswordAutocomplete(field: AutofillField): boolean {
  return asText(field.autoCompleteType).toLowerCase().includes("new-password");
}

function isCurrentOrOldPassword(field: AutofillField): boolean {
  if (asText(field.autoCompleteType).toLowerCase().includes("current-password")) {
    return true;
  }
  return CURRENT_OR_OLD.test(fieldHint(field));
}

function hasLoginText(field: AutofillField, pageDetails: AutofillPageDetails): boolean {
  return LOGIN_TEXT.test(loginSurface(field, pageDetails));
}

function loginSurface(field: AutofillField, pageDetails: AutofillPageDetails): string {
  const form = field.form ? pageDetails.forms?.[field.form] : undefined;
  return [
    pageDetails.title,
    pageDetails.url,
    form?.htmlName,
    form?.htmlID,
    form?.htmlAction,
    form?.htmlClass,
    ...(form?.htmlAncestorHeadings ?? []),
    ...(Array.isArray(pageDetails.actionTexts) ? pageDetails.actionTexts : []),
  ]
    .filter((value) => !!value)
    .join(" ");
}

function hasAccountPurpose(field: AutofillField, pageDetails: AutofillPageDetails): boolean {
  const form = field.form ? pageDetails.forms?.[field.form] : undefined;
  const pageText = [
    pageDetails.title,
    pageDetails.url,
    form?.htmlName,
    form?.htmlID,
    form?.htmlAction,
    form?.htmlClass,
  ]
    .filter((value) => !!value)
    .join(" ");
  if (ACCOUNT_PURPOSE.test(pageText)) {
    return true;
  }
  const actionTexts = Array.isArray(pageDetails.actionTexts) ? pageDetails.actionTexts : [];
  return actionTexts.some(isAccountActionLabel);
}

/**
 * Button text is an account action only when the label itself is that action.
 * Helper copy under a login password ("请联系管理员重置密码") mentions the
 * words but is not the form's purpose.
 */
function isAccountActionLabel(text: string): boolean {
  const trimmed = text.trim();
  if (!ACCOUNT_PURPOSE.test(trimmed)) {
    return false;
  }
  const leftover = trimmed.replace(ACCOUNT_PURPOSE, "").replace(/[\s，。,.!！?？]/g, "");
  return leftover.length <= 2;
}

function sameField(left: AutofillField, right: AutofillField): boolean {
  return left === right || (!!left.opid && left.opid === right.opid);
}
