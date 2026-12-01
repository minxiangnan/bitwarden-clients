import { mock } from "jest-mock-extended";
import { BehaviorSubject, filter, firstValueFrom, of } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { ErrorResponse } from "@bitwarden/common/models/response/error.response";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { StateProvider } from "@bitwarden/common/platform/state";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { CipherType } from "@bitwarden/common/vault/enums/cipher-type";
import { FieldType } from "@bitwarden/common/vault/enums/field-type.enum";
import { TOTP_ORDER_FIELD } from "@bitwarden/common/vault/utils/totp-order-field";
import { KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import { EncString, EncryptService } from "@bitwarden/legacy-crypto";

import { AuthenticatorApiService } from "./authenticator-api.service";
import {
  AuthenticatorService,
  draftFromCipher,
  draftFromView,
  TotpOrderCipherMissingError,
} from "./authenticator.service";

describe("AuthenticatorService", () => {
  const userId = "user-1" as UserId;
  const api = mock<AuthenticatorApiService>();
  const accountService = mock<AccountService>();
  const authService = mock<AuthService>();
  const keyService = mock<KeyService>();
  const encryptService = mock<EncryptService>();
  const cipherService = mock<CipherService>();
  const logService = mock<LogService>();
  const stateProvider = mock<StateProvider>();
  const status$ = new BehaviorSubject(AuthenticationStatus.LoggedOut);
  const snapshot$ = new BehaviorSubject<unknown>(null);

  function createService() {
    accountService.activeAccount$ = of({ id: userId } as never);
    authService.activeAccountStatus$ = status$;
    stateProvider.getUser.mockReturnValue({
      state$: snapshot$,
      update: jest.fn(async (updater: (current: unknown) => unknown) => {
        const next = updater(snapshot$.value);
        snapshot$.next(next);
        return next;
      }),
    } as never);
    cipherService.cipherViews$.mockReturnValue(of([]));
    if (cipherService.getAllDecrypted.getMockImplementation() == null) {
      cipherService.getAllDecrypted.mockResolvedValue([]);
    }
    keyService.userKey$.mockReturnValue(of("user-key" as never));
    encryptService.encryptString.mockImplementation(async (value: string) => {
      return { toJSON: () => `enc:${value}` } as EncString;
    });
    encryptService.decryptString.mockImplementation(async (value: EncString) =>
      String(value.toJSON()).replace(/^enc:/, ""),
    );
    return new AuthenticatorService(
      api,
      accountService,
      authService,
      keyService,
      encryptService,
      cipherService,
      logService,
      stateProvider,
    );
  }

  beforeEach(() => {
    jest.resetAllMocks();
    status$.next(AuthenticationStatus.LoggedOut);
    snapshot$.next(null);
  });

  it("hides the feature when the server returns 404", async () => {
    api.list.mockRejectedValue(new ErrorResponse({}, 404));
    const service = createService();

    await service.refresh(userId);

    expect(service["stateSubject"].value.status).toBe("unsupported");
    expect(service["stateSubject"].value.entries).toEqual([]);
    expect(stateProvider.getUser).toHaveBeenCalled();
  });

  it("decrypts the sync snapshot on unlock without GET /authenticator", async () => {
    snapshot$.next({
      source: "sync",
      entries: [
        {
          id: "1",
          name: "enc:Ada",
          issuer: null,
          secret: "enc:WQIQ25BRKZYCJVYP",
          notes: null,
          algorithm: "SHA1",
          digits: 6,
          period: 30,
          favorite: false,
          sortOrder: 0,
          revisionDate: "",
          creationDate: "",
          object: "authenticatorEntry",
        },
      ],
    });
    status$.next(AuthenticationStatus.Unlocked);
    const service = createService();

    const state = await firstValueFrom(
      service.state$.pipe(filter((value) => value.status === "ready")),
    );

    expect(api.list).not.toHaveBeenCalled();
    expect(state.entries[0]).toEqual(
      expect.objectContaining({
        id: "1",
        name: "Ada",
        secret: "WQIQ25BRKZYCJVYP",
        undecryptable: false,
      }),
    );
  });

  it("decrypts a refresh once when writing the snapshot replays it", async () => {
    api.list.mockResolvedValue([
      {
        id: "1",
        name: "enc:Ada",
        issuer: null,
        secret: "enc:SECRET",
        notes: null,
        algorithm: "SHA1",
        digits: 6,
        period: 30,
        favorite: false,
        sortOrder: 0,
        revisionDate: "",
        creationDate: "",
        object: "authenticatorEntry",
      },
    ] as never);
    status$.next(AuthenticationStatus.Unlocked);
    const service = createService();

    await firstValueFrom(service.state$.pipe(filter((value) => value.status === "ready")));

    expect(encryptService.decryptString).toHaveBeenCalledTimes(2);
    expect(service["stateSubject"].value.entries).toHaveLength(1);
  });

  it("drops decrypted entries when the vault locks", async () => {
    snapshot$.next({
      source: "sync",
      entries: [
        {
          id: "1",
          name: "enc:Ada",
          issuer: null,
          secret: "enc:SECRET",
          notes: null,
          algorithm: "SHA1",
          digits: 6,
          period: 30,
          favorite: false,
          sortOrder: 0,
          revisionDate: "",
          creationDate: "",
          object: "authenticatorEntry",
        },
      ],
    });
    status$.next(AuthenticationStatus.Unlocked);
    const service = createService();
    await firstValueFrom(service.state$.pipe(filter((value) => value.status === "ready")));

    status$.next(AuthenticationStatus.Locked);

    expect(service["stateSubject"].value).toEqual({ status: "loading", entries: [] });
  });

  it("marks a failed decrypt and refuses to save over it", async () => {
    api.list.mockResolvedValue([
      {
        id: "1",
        name: "enc:Ada",
        issuer: null,
        secret: "enc:SECRET",
        notes: null,
        algorithm: "SHA1",
        digits: 6,
        period: 30,
        favorite: false,
        sortOrder: 0,
        revisionDate: "",
        creationDate: "",
        object: "authenticatorEntry",
      },
    ] as never);
    const service = createService();
    encryptService.decryptString.mockImplementation(async (value: EncString) => {
      if (value.toJSON() === "enc:SECRET") {
        return null;
      }
      return String(value.toJSON()).replace(/^enc:/, "");
    });

    await service.refresh(userId);

    expect(service["stateSubject"].value.entries[0]).toEqual(
      expect.objectContaining({ undecryptable: true, secret: "", name: "Ada" }),
    );
    await expect(
      service.save(
        {
          name: "Ada",
          issuer: "",
          secret: "WQIQ25BRKZYCJVYP",
          algorithm: "SHA1",
          digits: 6,
          period: 30,
          notes: "",
          favorite: false,
        },
        "1",
      ),
    ).rejects.toThrow(/decrypted/);
    expect(api.update).not.toHaveBeenCalled();
  });

  it("encrypts name, issuer, secret, and notes before saving", async () => {
    api.list.mockResolvedValue([]);
    api.create.mockResolvedValue({
      id: "1",
      name: "enc:Ada",
      issuer: "enc:Example",
      secret: "enc:WQIQ25BRKZYCJVYP",
      notes: "enc:desk",
      algorithm: "SHA1",
      digits: 6,
      period: 30,
      favorite: false,
      sortOrder: 1,
      revisionDate: "",
      creationDate: "",
      object: "authenticatorEntry",
    } as never);
    const service = createService();

    await service.save({
      name: "Ada",
      issuer: "Example",
      secret: "wqiq 25br kzyc jvyp",
      algorithm: "SHA1",
      digits: 6,
      period: 30,
      notes: "desk",
      favorite: false,
    });

    expect(api.create).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "enc:Ada",
        issuer: "enc:Example",
        secret: "enc:WQIQ25BRKZYCJVYP",
        notes: "enc:desk",
        algorithm: "SHA1",
        digits: 6,
        period: 30,
      }),
    );
  });

  it("decrypts listed entries with the user key", async () => {
    api.list.mockResolvedValue([
      {
        id: "1",
        name: "enc:Ada",
        issuer: null,
        secret: "enc:WQIQ25BRKZYCJVYP",
        notes: null,
        algorithm: "SHA256",
        digits: 8,
        period: 45,
        favorite: true,
        sortOrder: 2,
        revisionDate: "2026-01-01",
        creationDate: "2026-01-01",
        object: "authenticatorEntry",
      } as never,
    ]);
    const service = createService();

    await service.refresh(userId);

    expect(service["stateSubject"].value.entries[0]).toEqual(
      expect.objectContaining({
        id: "1",
        name: "Ada",
        issuer: "",
        secret: "WQIQ25BRKZYCJVYP",
        algorithm: "SHA256",
        digits: 8,
        period: 45,
        favorite: true,
      }),
    );
  });

  it("swaps sortOrder with the neighbor above", async () => {
    const row = (id: string, name: string, sortOrder: number) =>
      ({
        id,
        name: `enc:${name}`,
        issuer: null,
        secret: "enc:SECRET",
        notes: null,
        algorithm: "SHA1",
        digits: 6,
        period: 30,
        favorite: id === "b",
        sortOrder,
        revisionDate: "",
        creationDate: "",
        object: "authenticatorEntry",
      }) as never;
    api.list.mockResolvedValue([row("b", "Bea", 2), row("a", "Ada", 1)]);
    api.update.mockResolvedValue({} as never);
    const service = createService();

    await service.refresh(userId);
    await service.move("b", -1);

    expect(api.update).toHaveBeenNthCalledWith(
      1,
      "b",
      expect.objectContaining({ sortOrder: 1, favorite: true }),
    );
    expect(api.update).toHaveBeenNthCalledWith(
      2,
      "a",
      expect.objectContaining({ sortOrder: 2, favorite: false }),
    );
  });

  it("reads a raw vault TOTP secret into an import draft", () => {
    const draft = draftFromCipher({
      id: "c1",
      name: "Mail",
      login: { totp: "wqiq 25br kzyc jvyp", username: "ada" },
    } as never);

    expect(draft).toEqual(
      expect.objectContaining({
        name: "Mail",
        secret: "WQIQ25BRKZYCJVYP",
        algorithm: "SHA1",
        digits: 6,
        period: 30,
      }),
    );
  });

  it("writes zh.totp.order on the matching cipher and leaves the other cipher alone", async () => {
    const service = createService();
    cipherService.getAllDecrypted.mockResolvedValue([
      { id: "c1", name: "Mail", login: { totp: "WQIQ25BRKZYCJVYP" }, fields: [] },
      { id: "c2", name: "Other", login: { totp: "OTHERSECRET" }, fields: [] },
    ] as never);
    cipherService.get.mockResolvedValue({ id: "c1" } as never);
    cipherService.decrypt.mockResolvedValue({
      id: "c1",
      fields: [{ type: FieldType.Text, name: "note", value: "hi" }],
      login: { totp: "WQIQ25BRKZYCJVYP" },
    } as never);
    cipherService.updateWithServer.mockImplementation(async (view) => view);

    await service.writeTotpOrders([{ secret: "wqiq 25br kzyc jvyp", order: 1500 }]);

    expect(cipherService.updateWithServer).toHaveBeenCalledTimes(1);
    expect(cipherService.updateWithServer).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "c1",
        fields: [
          expect.objectContaining({ type: FieldType.Text, name: "note", value: "hi" }),
          expect.objectContaining({
            type: FieldType.Hidden,
            name: TOTP_ORDER_FIELD,
            value: "1500",
          }),
        ],
      }),
      userId,
    );
  });

  it("does not write when the cipher already has the same order", async () => {
    const service = createService();
    cipherService.getAllDecrypted.mockResolvedValue([
      {
        id: "c1",
        name: "Mail",
        login: { totp: "WQIQ25BRKZYCJVYP" },
        fields: [{ type: FieldType.Hidden, name: TOTP_ORDER_FIELD, value: "1500" }],
      },
    ] as never);

    await service.writeTotpOrders([{ secret: "WQIQ25BRKZYCJVYP", order: 1500 }]);

    expect(cipherService.updateWithServer).not.toHaveBeenCalled();
  });

  it("reads the hidden order and fails when nothing can store it", async () => {
    const service = createService();
    cipherService.getAllDecrypted.mockResolvedValue([
      {
        id: "c1",
        name: "Mail",
        login: { totp: "WQIQ25BRKZYCJVYP" },
        fields: [{ type: FieldType.Hidden, name: TOTP_ORDER_FIELD, value: "1500" }],
      },
    ] as never);

    await expect(service.totpOrderIndex()).resolves.toEqual({
      orderBySecret: new Map([["WQIQ25BRKZYCJVYP", 1500]]),
      secretsWithCipher: new Set(["WQIQ25BRKZYCJVYP"]),
    });
    await expect(
      service.writeTotpOrders([{ secret: "BEASECRETSECRET", order: 1000 }]),
    ).rejects.toBeInstanceOf(TotpOrderCipherMissingError);
  });

  it("reads a standalone trailer ahead of the login cipher", async () => {
    const notes = `desk\n[[bwmeta:1]]${JSON.stringify({
      "zh.totp.order": "2000",
      "custom.flag": true,
    })}`;
    api.list.mockResolvedValue([
      storedEntry({ id: "1", name: "Ada", secret: "WQIQ25BRKZYCJVYP", notes, sortOrder: 4 }),
    ]);
    cipherService.getAllDecrypted.mockResolvedValue([
      {
        id: "c1",
        name: "Mail",
        login: { totp: "WQIQ25BRKZYCJVYP" },
        fields: [{ type: FieldType.Hidden, name: TOTP_ORDER_FIELD, value: "1000" }],
      },
    ] as never);
    const service = createService();

    await service.refresh(userId);

    expect(service["stateSubject"].value.entries[0].notes).toBe("desk");
    expect(service["stateSubject"].value.entries[0].notes).not.toContain("bwmeta");
    await expect(service.totpOrderIndex()).resolves.toEqual({
      orderBySecret: new Map([["WQIQ25BRKZYCJVYP", 2000]]),
      secretsWithCipher: new Set(["WQIQ25BRKZYCJVYP"]),
    });
  });

  it("persists a standalone reorder on sortOrder and the notes trailer", async () => {
    const notes = `desk\n[[bwmeta:1]]${JSON.stringify({
      "zh.totp.order": "1000",
      "custom.flag": true,
    })}`;
    api.list.mockResolvedValue([
      storedEntry({ id: "1", name: "Ada", secret: "BEASECRETSECRET", notes, sortOrder: 1 }),
    ]);
    api.update.mockResolvedValue({ id: "1" } as never);
    cipherService.getAllDecrypted.mockResolvedValue([] as never);
    const service = createService();

    await service.refresh(userId);
    await service.writeTotpOrders([{ secret: "bea secret secret", order: 1500 }]);

    expect(cipherService.updateWithServer).not.toHaveBeenCalled();
    expect(api.update).toHaveBeenCalledWith("1", expect.objectContaining({ sortOrder: 1500 }));
    const stored = String(api.update.mock.calls[0][1].notes).replace(/^enc:/, "");
    expect(stored.startsWith("desk\n[[bwmeta:1]]")).toBe(true);
    expect(androidTrailerOrder(stored)).toBe(1500);
    expect(stored).toContain('"custom.flag":true');
  });

  it("keeps the trailer when standalone notes are edited and hides it from the field", async () => {
    const notes = `desk\n[[bwmeta:1]]${JSON.stringify({
      "zh.totp.order": "2000",
      "custom.flag": true,
    })}`;
    api.list.mockResolvedValue([
      storedEntry({ id: "1", name: "Ada", secret: "BEASECRETSECRET", notes, sortOrder: 2 }),
    ]);
    api.update.mockResolvedValue({ id: "1" } as never);
    const service = createService();

    await service.refresh(userId);
    const view = service["stateSubject"].value.entries[0];
    expect(view.notes).toBe("desk");
    expect(view.notes).not.toContain("[[bwmeta:1]]");

    await service.save(
      { ...draftFromView(view), notes: "备用机", notesExtras: undefined },
      view.id,
    );

    const stored = String(api.update.mock.calls[0][1].notes).replace(/^enc:/, "");
    expect(stored.startsWith("备用机\n[[bwmeta:1]]")).toBe(true);
    expect(androidTrailerOrder(stored)).toBe(2000);
    expect(stored).toContain('"custom.flag":true');
    expect(stored.slice(0, stored.indexOf("[[bwmeta:1]]"))).not.toContain("bwmeta");
  });

  it("assigns a standalone entry to a group without dropping order or unknown keys", async () => {
    const notes = `desk\n[[bwmeta:1]]${JSON.stringify({
      "zh.totp.order": "1500",
      "custom.flag": true,
    })}`;
    const catalog = `[[bwmeta:1]]${JSON.stringify({
      "zh.totp.catalog": "groups",
      groups: [{ id: "work", name: "工作", order: "1000" }],
      "zh.extra": 1,
    })}`;
    api.list.mockResolvedValue([
      storedEntry({
        id: "cat",
        name: "分组目录",
        secret: "ZHGROUPCATALOG",
        notes: catalog,
        sortOrder: 0,
      }),
      storedEntry({ id: "1", name: "Ada", secret: "BEASECRETSECRET", notes, sortOrder: 2 }),
    ]);
    api.update.mockResolvedValue({ id: "1" } as never);
    const service = createService();

    await service.refresh(userId);
    const view = service["stateSubject"].value.entries.find((entry) => entry.id === "1");
    expect(view?.notes).toBe("desk");
    await service.setEntryGroup(view as never, "work");

    const stored = String(api.update.mock.calls[0][1].notes).replace(/^enc:/, "");
    expect(stored.startsWith("desk\n[[bwmeta:1]]")).toBe(true);
    expect(stored).toContain('"zh.totp.group":"work"');
    expect(stored).toContain('"zh.totp.order":"1500"');
    expect(stored).toContain('"custom.flag":true');
    expect(service["stateSubject"].value.entries.some((entry) => entry.id === "cat")).toBe(true);
  });

  it("stores a create-and-link note on a hidden row and shows it on the login", async () => {
    const service = createService();
    const otpauth = "otpauth://totp/E2E:ada?secret=JBSWY3DPEHPK3PXP&issuer=E2E";
    let loginTotp = "";
    let created: Record<string, unknown> | null = null;
    cipherService.get.mockResolvedValue({ id: "c1" } as never);
    cipherService.decrypt.mockImplementation((async () => ({
      id: "c1",
      name: "GitHub",
      type: CipherType.Login,
      login: { username: "ada", totp: loginTotp },
    })) as never);
    cipherService.updateWithServer.mockImplementation((async (view: { login: { totp: string } }) => {
      loginTotp = view.login.totp;
      return { ...view, revisionDate: new Date("2026-12-01T00:00:00Z") };
    }) as never);
    cipherService.getAllDecrypted.mockImplementation((async () => {
      const rows: Array<{
        id: string;
        name: string;
        type: typeof CipherType.Login;
        deletedDate: Date | null;
        login: { username: string; totp: string };
      }> = loginTotp
        ? [
            {
              id: "c1",
              name: "GitHub",
              type: CipherType.Login,
              deletedDate: null,
              login: { username: "ada", totp: loginTotp },
            },
          ]
        : [];
      return rows;
    }) as never);
    api.create.mockImplementation((async (body: Record<string, unknown>) => {
      created = {
        id: "shadow-1",
        revisionDate: "r1",
        creationDate: "",
        object: "authenticatorEntry",
        favorite: false,
        sortOrder: 1,
        algorithm: "SHA1",
        digits: 6,
        period: 30,
        issuer: null,
        ...body,
      };
      return created;
    }) as never);
    api.list.mockImplementation((async () => (created ? [created] : [])) as never);

    await service.setLoginTotp("c1", otpauth, "备用机");

    const stored = String(api.create.mock.calls[0][0].notes).replace(/^enc:/, "");
    expect(stored.startsWith("备用机")).toBe(true);
    expect(stored).toContain('"zh.totp.login":"c1"');
    const shown = service["stateSubject"].value.entries.find(
      (entry) => entry.loginCipherId === "c1",
    );
    expect(shown?.notes).toBe("备用机");
    expect(service["stateSubject"].value.entries.some((entry) => entry.id === "shadow-1")).toBe(
      false,
    );
  });

  it("does not create an authenticator row when create-and-link has no note", async () => {
    const service = createService();
    cipherService.get.mockResolvedValue({ id: "c1" } as never);
    cipherService.decrypt.mockResolvedValue({
      id: "c1",
      name: "GitHub",
      type: CipherType.Login,
      login: { username: "ada", totp: "" },
    } as never);
    cipherService.updateWithServer.mockImplementation((async (view: { login: { totp: string } }) =>
      view) as never);
    cipherService.getAllDecrypted.mockResolvedValue([]);
    api.list.mockResolvedValue([]);

    await service.setLoginTotp(
      "c1",
      "otpauth://totp/E2E:ada?secret=JBSWY3DPEHPK3PXP&issuer=E2E",
    );

    expect(api.create).not.toHaveBeenCalled();
  });
});

function storedEntry(partial: {
  id: string;
  name: string;
  secret: string;
  notes: string | null;
  sortOrder: number;
}) {
  return {
    id: partial.id,
    name: `enc:${partial.name}`,
    issuer: null,
    secret: `enc:${partial.secret}`,
    notes: partial.notes == null ? null : `enc:${partial.notes}`,
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    favorite: false,
    sortOrder: partial.sortOrder,
    revisionDate: "rev-1",
    creationDate: "",
    object: "authenticatorEntry",
  } as never;
}

/** Same rules as AuthenticatorNotes.kt and TotpOrder.parseTotpOrder on Android. */
function androidTrailerOrder(notes: string): number | null {
  const sentinel = "[[bwmeta:1]]";
  const index = notes.indexOf(sentinel);
  if (index < 0) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(notes.slice(index + sentinel.length));
  } catch {
    return null;
  }
  if (parsed == null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }
  const raw = (parsed as Record<string, unknown>)["zh.totp.order"];
  if (typeof raw !== "string" && typeof raw !== "number") {
    return null;
  }
  const value = Number(String(raw).trim());
  return Number.isFinite(value) ? value : null;
}
