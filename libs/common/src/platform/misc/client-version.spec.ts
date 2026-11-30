import { semverClientVersion } from "./client-version";

describe("semverClientVersion", () => {
  it("drops the Chrome build number", () => {
    expect(semverClientVersion("2026.11.30.16")).toBe("2026.11.30");
  });

  it("keeps an already valid version", () => {
    expect(semverClientVersion("2026.11.2")).toBe("2026.11.2");
  });

  it("returns an empty string for a missing version", () => {
    expect(semverClientVersion(undefined)).toBe("");
    expect(semverClientVersion(null)).toBe("");
  });
});
