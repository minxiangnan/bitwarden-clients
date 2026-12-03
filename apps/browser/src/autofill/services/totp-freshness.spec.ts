import { TOTP_FILL_MIN_REMAINING_SECONDS, totpSecondsRemaining } from "./totp-freshness";

describe("totp freshness", () => {
  it("waits only when fewer than three seconds remain in the window", () => {
    // 1_700_000_000 seconds is 20 into a 30 second window, so 10 remain.
    expect(totpSecondsRemaining(1_700_000_000_000, 30)).toBe(10);
    expect(totpSecondsRemaining(1_700_000_000_000, 30) >= TOTP_FILL_MIN_REMAINING_SECONDS).toBe(
      true,
    );
    // 28 seconds into the window leaves 2.
    expect(totpSecondsRemaining(1_700_000_008_000, 30)).toBe(2);
    expect(totpSecondsRemaining(1_700_000_008_000, 30) >= TOTP_FILL_MIN_REMAINING_SECONDS).toBe(
      false,
    );
  });
});
