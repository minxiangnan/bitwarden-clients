import { clearRecentLogins, loginHost, recallLogin, rememberLogin } from "./recent-login-memory";

describe("recent login memory", () => {
  const now = 1_700_000_000_000;

  beforeEach(() => {
    clearRecentLogins();
  });

  it("remembers a cipher for the tab and host for five minutes", () => {
    rememberLogin(4, "https://cloud.tencent.com/login/subAccount", "cipher-1", now);

    expect(recallLogin(4, "https://cloud.tencent.com/login/mfa", now + 60_000)).toBe("cipher-1");
    expect(recallLogin(4, "https://www.cloud.tencent.com/login/mfa", now + 60_000)).toBe(
      "cipher-1",
    );
    expect(recallLogin(4, "https://cloud.tencent.com/login/mfa", now + 5 * 60 * 1000 + 1)).toBe(
      null,
    );
  });

  it("does not recall a cipher for another host, port, or tab", () => {
    rememberLogin(4, "https://cloud.tencent.com/login", "cipher-1", now);

    expect(recallLogin(4, "https://github.com/sessions/two-factor", now)).toBeNull();
    expect(recallLogin(9, "https://cloud.tencent.com/login/mfa", now)).toBeNull();
    expect(loginHost("http://192.168.11.11:8081/login")).toBe("192.168.11.11:8081");
    expect(recallLogin(4, "http://cloud.tencent.com:8081/login", now)).toBeNull();
  });
});
