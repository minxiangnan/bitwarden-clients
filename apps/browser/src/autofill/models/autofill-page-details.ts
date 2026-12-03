import AutofillField from "./autofill-field";
import AutofillForm from "./autofill-form";

/**
 * The details of a page that have been collected and can be used for autofill
 */
export default class AutofillPageDetails {
  /** Non-null asserted. */
  title!: string;
  /** Non-null asserted. */
  url!: string;
  /** Non-null asserted. */
  documentUrl!: string;
  /**
   * Non-null asserted. A collection of all of the forms in the page DOM, keyed by their `opid`
   */
  forms!: { [id: string]: AutofillForm };
  /**
   * Non-null asserted. A collection of all the fields in the page DOM, keyed by their `opid`
   */
  fields!: AutofillField[];
  /** Non-null asserted. */
  collectedTimestamp!: number;
  /**
   * Visible button and submit labels. Used to tell a login form from a
   * registration or password-reset form when a password's autocomplete is wrong.
   */
  actionTexts?: string[];
  /**
   * Visible body text, whitespace collapsed and truncated. Used to recognize a
   * second-factor page and the account name printed on it. Input values are
   * not included.
   */
  visibleText?: string;
}
