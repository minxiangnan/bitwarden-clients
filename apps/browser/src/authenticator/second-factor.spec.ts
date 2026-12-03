import { CipherType } from "@bitwarden/common/vault/enums";

import { AuthenticatorEntryView } from "./authenticator.models";
import { secondFactorCipherIds } from "./second-factor";

function entry(patch: Partial<AuthenticatorEntryView>): AuthenticatorEntryView {
  return {
    id: "e1",
    name: "GitHub",
    issuer: "GitHub",
    secret: "JBSWY3DPEHPK3PXP",
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    notes: "",
    favorite: false,
    sortOrder: 0,
    revisionDate: "",
    creationDate: "",
    undecryptable: false,
    kind: "totp",
    counter: 0,
    deletedAt: null,
    ...patch,
  };
}

function login(patch: {
  id: string;
  totp?: string;
  username?: string;
  uri?: string;
  type?: CipherType;
}) {
  return {
    id: patch.id,
    type: patch.type ?? CipherType.Login,
    login: {
      totp: patch.totp ?? "",
      username: patch.username ?? "",
      uris: patch.uri ? [{ uri: patch.uri }] : [],
    },
  };
}

describe("second factor marks", () => {
  it("marks a login that stores a TOTP secret", () => {
    const ids = secondFactorCipherIds([login({ id: "c1", totp: "JBSWY3DPEHPK3PXP" })], []);
    expect(ids.has("c1")).toBe(true);
  });

  it("marks a login linked from an authenticator row", () => {
    const ids = secondFactorCipherIds(
      [login({ id: "c1" })],
      [entry({ loginCipherId: "c1", notesExtras: { "zh.totp.login": "c1" } })],
    );
    expect(ids.has("c1")).toBe(true);
  });

  it("marks a login whose account and host match one authenticator", () => {
    const ids = secondFactorCipherIds(
      [login({ id: "c1", username: "octo", uri: "https://github.com/login" })],
      [entry({ name: "octo", host: "github.com", issuer: "" })],
    );
    expect(ids.has("c1")).toBe(true);
  });

  it("leaves a login alone when only the host matches", () => {
    const ids = secondFactorCipherIds(
      [login({ id: "c1", username: "someone-else", uri: "https://github.com/login" })],
      [entry({ name: "octo", host: "github.com" })],
    );
    expect(ids.has("c1")).toBe(false);
  });

  it("reads a vault list login from type.login", () => {
    const ids = secondFactorCipherIds(
      [
        {
          id: "c1",
          type: {
            login: {
              totp: "JBSWY3DPEHPK3PXP",
              username: "octo",
              uris: [{ uri: "https://github.com/login" }],
            },
          },
        },
      ],
      [],
    );
    expect(ids.has("c1")).toBe(true);
  });

  it("matches a vault list login by account and host", () => {
    const ids = secondFactorCipherIds(
      [
        {
          id: "c1",
          type: { login: { username: "octo", uris: [{ uri: "https://github.com/login" }] } },
        },
      ],
      [entry({ name: "octo", host: "github.com", issuer: "" })],
    );
    expect(ids.has("c1")).toBe(true);
  });

  it("ignores cards, deleted rows, and the group catalog", () => {
    const ids = secondFactorCipherIds(
      [
        login({ id: "card", type: CipherType.Card, totp: "JBSWY3DPEHPK3PXP" }),
        login({ id: "plain" }),
      ],
      [
        entry({ id: "gone", loginCipherId: "plain", deletedAt: "2026-01-01" }),
        entry({
          id: "catalog",
          secret: "ZHGROUPCATALOG",
          notesExtras: { "zh.totp.catalog": "groups" },
          loginCipherId: "plain",
        }),
      ],
    );
    expect([...ids]).toEqual([]);
  });
});
