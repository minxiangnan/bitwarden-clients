/** Do not place a code that is about to roll. Wait for the next one instead. */
export const TOTP_FILL_MIN_REMAINING_SECONDS = 3;

/** Seconds left in the current TOTP window. */
export function totpSecondsRemaining(nowMs: number, period: number): number {
  const seconds = Math.floor(nowMs / 1000);
  const window = period > 0 ? period : 30;
  const used = ((seconds % window) + window) % window;
  return window - used;
}
