import {
  adoptAuthenticator,
  authenticatorRowsKey,
  composeAuthenticatorEntries,
  createLinkedTotp,
  describeLoginTotp,
  LOGIN_ENTRY_PREFIX,
  planLinkStamps,
  rankLinkCandidates,
  TOTP_LOGIN_LINK,
} from "./authenticator-link";
import { AuthenticatorEntryView } from "./authenticator.models";

const SECRET = "JBSWY3DPEHPK3PXP";
const OTHER = "GEZDGNBVGY3TQOJQ";

function entry(
  partial: Partial<AuthenticatorEntryView> & Pick<AuthenticatorEntryView, "id">,
): AuthenticatorEntryView {
  return {
    name: "Ada",
    issuer: "GitHub",
    secret: SECRET,
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    notes: "",
    favorite: false,
    sortOrder: 0,
    revisionDate: "2026-01-01T00:00:00.000Z",
    creationDate: "2026-01-01T00:00:00.000Z",
    undecryptable: false,
    ...partial,
  };
}

describe("authenticator login link", () => {
  const login = {
    cipherId: "login-1",
    title: "GitHub",
    username: "octocat",
    totp: SECRET,
    host: "github.com",
  };

  it("shows a login totp as the authenticator entry and hides the standalone duplicate", () => {
    const standalone = entry({
      id: "api-1",
      notes: "backup",
      favorite: true,
      sortOrder: 1500,
      notesExtras: { "zh.totp.group": "work" },
    });
    const catalog = entry({
      id: "catalog",
      secret: "ZHGROUPCATALOG",
      notesExtras: { "zh.totp.catalog": "groups" },
    });
    const visible = composeAuthenticatorEntries([standalone, catalog], [login]);

    expect(visible.map((item) => item.id)).toEqual(["catalog", `${LOGIN_ENTRY_PREFIX}login-1`]);
    const projected = visible[1];
    expect(projected.loginCipherId).toBe("login-1");
    expect(projected.loginTitle).toBe("GitHub");
    expect(projected.name).toBe("octocat");
    expect(projected.issuer).toBe("GitHub");
    expect(projected.secret).toBe(SECRET);
    expect(projected.notes).toBe("backup");
    expect(projected.favorite).toBe(true);
    expect(projected.sortOrder).toBe(1500);
    expect(projected.notesExtras).toEqual({ "zh.totp.group": "work" });
  });

  it("keeps two logins that share a secret and still hides the standalone row", () => {
    const visible = composeAuthenticatorEntries(
      [entry({ id: "api-1" })],
      [login, { ...login, cipherId: "login-2", username: "hubot", title: "GitHub CI" }],
    );
    expect(visible.map((item) => item.loginCipherId)).toEqual(["login-1", "login-2"]);
  });

  it("does not copy a note from a shadow that is linked to a different login", () => {
    const visible = composeAuthenticatorEntries(
      [
        entry({
          id: "api-1",
          notes: "only-1",
          notesExtras: { [TOTP_LOGIN_LINK]: "login-1" },
        }),
      ],
      [login, { ...login, cipherId: "login-2", username: "hubot", title: "GitHub CI" }],
    );
    const first = visible.find((item) => item.loginCipherId === "login-1");
    const second = visible.find((item) => item.loginCipherId === "login-2");
    expect(first?.notes).toBe("only-1");
    expect(second?.notes).toBe("");
    expect(visible.some((item) => item.id === "api-1")).toBe(false);
  });

  it("keeps a standalone row whose secret is not on a login", () => {
    const visible = composeAuthenticatorEntries(
      [entry({ id: "api-1", secret: OTHER, name: "Solo" })],
      [login],
    );
    expect(visible.map((item) => item.id)).toEqual(["api-1", `${LOGIN_ENTRY_PREFIX}login-1`]);
  });

  it("hides a trashed duplicate so the login code is not listed twice", () => {
    const visible = composeAuthenticatorEntries(
      [entry({ id: "api-1", deletedAt: "2026-02-01T00:00:00.000Z" })],
      [login],
    );
    expect(visible.map((item) => item.id)).toEqual([`${LOGIN_ENTRY_PREFIX}login-1`]);
    expect(visible[0].deletedAt).toBeNull();
  });

  it("stamps one matching standalone row and leaves an ambiguous secret unmarked", () => {
    const marked = planLinkStamps([entry({ id: "api-1" })], [login]);
    expect(marked).toEqual([{ entryId: "api-1", cipherId: "login-1", alignSecret: false }]);

    const ambiguous = planLinkStamps(
      [entry({ id: "api-1" })],
      [login, { ...login, cipherId: "login-2" }],
    );
    expect(ambiguous).toEqual([]);
  });

  it("clears a stale link and rewrites a shadow secret when the login changed", () => {
    const stale = planLinkStamps(
      [entry({ id: "api-1", notesExtras: { [TOTP_LOGIN_LINK]: "gone", keep: true } })],
      [login],
    );
    expect(stale).toEqual([{ entryId: "api-1", cipherId: null, alignSecret: false }]);

    const drifted = planLinkStamps(
      [
        entry({
          id: "api-1",
          secret: OTHER,
          notesExtras: { [TOTP_LOGIN_LINK]: "login-1" },
        }),
      ],
      [login],
    );
    expect(drifted).toEqual([{ entryId: "api-1", cipherId: "login-1", alignSecret: true }]);
  });

  it("refuses a candidate already bound to another login", () => {
    const blocked = adoptAuthenticator(
      entry({ id: "cipher-login-2", loginCipherId: "login-2", loginTitle: "GitLab" }),
      "login-1",
    );
    expect(blocked).toEqual({ blockedTitle: "GitLab" });

    const same = adoptAuthenticator(
      entry({ id: "cipher-login-1", loginCipherId: "login-1", loginTitle: "GitHub" }),
      "login-1",
    );
    expect(same).toEqual({ otpauth: expect.stringContaining("otpauth://totp/") });
  });

  it("names a new secret from the login username and the website", () => {
    const created = createLinkedTotp("jbsw y3dp ehpk 3pxp", "octocat", "GitHub");
    expect(created).toEqual({
      otpauth: expect.stringContaining(encodeURIComponent("GitHub:octocat")),
    });
    if ("otpauth" in created) {
      expect(created.otpauth).toContain("issuer=GitHub");
      expect(created.otpauth).toContain(`secret=${SECRET}`);
    }

    expect(createLinkedTotp("short", "octocat", "GitHub")).toEqual({ error: "invalid" });
  });

  it("keeps an otpauth account and fills a missing issuer from the website", () => {
    const created = createLinkedTotp(
      "otpauth://totp/Ada?secret=JBSWY3DPEHPK3PXP",
      "octocat",
      "GitHub",
    );
    expect(created).toEqual({
      otpauth: expect.stringContaining(encodeURIComponent("GitHub:Ada")),
    });
  });

  it("describes a stored secret as a linked card without inventing a second secret", () => {
    const card = describeLoginTotp(SECRET, {
      username: "octocat",
      siteName: "GitHub",
      cipherId: "login-1",
    });
    expect(card).toMatchObject({
      linked: true,
      entryId: `${LOGIN_ENTRY_PREFIX}login-1`,
      name: "octocat",
      issuer: "GitHub",
      secret: SECRET,
      source: SECRET,
    });
    expect(describeLoginTotp("nope", { username: "", siteName: "", cipherId: null })).toEqual({
      linked: false,
    });
  });

  it("ranks the same host and the same username ahead of other codes", () => {
    const ranked = rankLinkCandidates(
      [
        entry({
          id: "other",
          name: "Mail",
          issuer: "Fastmail",
          secret: OTHER,
          host: "fastmail.com",
        }),
        entry({ id: "host", name: "Work", issuer: "GitHub", host: "github.com" }),
        entry({ id: "user", name: "octocat", issuer: "Lab", secret: OTHER, host: "lab.example" }),
      ],
      "",
      { host: "github.com", username: "octocat" },
    );
    expect(ranked.map((item) => item.id).slice(0, 2).sort()).toEqual(["host", "user"]);
    expect(ranked[2].id).toBe("other");
  });

  it("keeps the same list key when only the object identity changes", () => {
    const first = entry({ id: "1", loginCipherId: "cipher-1", loginTitle: "GitHub" });
    const copy = { ...first };
    expect(authenticatorRowsKey([copy])).toBe(authenticatorRowsKey([first]));
    expect(authenticatorRowsKey([{ ...first, loginTitle: "GitHub 2" }])).not.toBe(
      authenticatorRowsKey([first]),
    );
  });
});
