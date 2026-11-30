/**
 * ISO-8601 timestamp for an SDK date field.
 *
 * `Date` objects that failed to parse (`new Date("null")`, `new Date("")`) are still objects,
 * so optional chaining does not skip them, and `toISOString()` throws `RangeError` before any
 * request is sent. Vaultwarden also emits RFC3339 timestamps; a value that is already a valid
 * date string is accepted.
 */
export function isoDateOrUndefined(value: unknown): string | undefined {
  if (value == null || value === "") {
    return undefined;
  }

  const date =
    value instanceof Date
      ? value
      : new Date(typeof value === "string" || typeof value === "number" ? value : Number.NaN);

  if (Number.isNaN(date.getTime())) {
    return undefined;
  }

  return date.toISOString();
}

/**
 * A required SDK timestamp. An unparseable value becomes the current time so the request can
 * still be sent. Vaultwarden rejects a client revision date more than one second older than the
 * stored one, and rejects the save entirely when the client throws before the request.
 */
export function isoDateOrNow(value: unknown): string {
  return isoDateOrUndefined(value) ?? new Date().toISOString();
}

/**
 * A required SDK timestamp that is not a revision date. An unparseable password-history or
 * passkey date must not throw; the epoch keeps the field present without looking like "just now".
 */
export function isoDateOrEpoch(value: unknown): string {
  return isoDateOrUndefined(value) ?? "1970-01-01T00:00:00.000Z";
}
