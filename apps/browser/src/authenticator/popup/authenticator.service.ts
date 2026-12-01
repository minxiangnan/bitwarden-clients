import { Injectable } from "@angular/core";
import {
  BehaviorSubject,
  distinctUntilChanged,
  EMPTY,
  filter,
  firstValueFrom,
  from,
  map,
  switchMap,
  tap,
} from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { getOptionalUserId } from "@bitwarden/common/auth/services/account.service";
import { ErrorResponse } from "@bitwarden/common/models/response/error.response";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { StateProvider } from "@bitwarden/common/platform/state";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { CipherType } from "@bitwarden/common/vault/enums/cipher-type";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { SecureNoteView } from "@bitwarden/common/vault/models/view/secure-note.view";
import {
  AUTHENTICATOR_SYNC_SNAPSHOT,
  AuthenticatorSyncSnapshot,
} from "@bitwarden/common/vault/services/key-state/authenticator.state";
import {
  formatTotpOrder,
  readTotpOrder,
  replaceTotpOrderField,
} from "@bitwarden/common/vault/utils/totp-order-field";
import { KeyService } from "@bitwarden/key-management";
// The authenticator contract stores name, issuer, secret, and notes as user-key EncStrings.
// eslint-disable-next-line no-restricted-imports
import { EncString, EncryptService, SymmetricCryptoKey } from "@bitwarden/legacy-crypto";

import { buildAuthenticatorExport } from "../authenticator-export";
import {
  AuthenticatorGroupRecord,
  catalogExtras,
  GROUP_CATALOG_NAME,
  GROUP_CATALOG_SECRET,
  groupIdOf,
  groupNameTaken,
  isGroupCatalog,
  nextGroupOrder,
  normalizeGroupName,
  notesExtrasWithGroup,
  readGroupCatalog,
  reorderGroupRecords,
} from "../authenticator-groups";
import {
  authenticatorRowsKey,
  composeAuthenticatorEntries,
  hostFromUri,
  isLoginBackedId,
  cipherIdFromEntryId,
  linkedCipherId,
  LoginTotpRecord,
  materialFromLogin,
  notesExtrasWithLogin,
  planLinkStamps,
} from "../authenticator-link";
import {
  AuthenticatorKind,
  AuthenticatorNotesExtras,
  joinAuthenticatorNotes,
  kindFromStored,
  notesExtrasWithOrder,
  orderFromNotesExtras,
  splitAuthenticatorNotes,
} from "../authenticator-meta";
import {
  compareAuthenticatorEntries,
  parseOtpAuthUri,
  toOtpAuthUri,
} from "../authenticator-otpauth";
import {
  AuthenticatorAlgorithm,
  AuthenticatorEntryRequest,
  AuthenticatorEntryResponse,
  AuthenticatorEntryView,
  DEFAULT_AUTHENTICATOR_DIGITS,
  DEFAULT_AUTHENTICATOR_PERIOD,
  normalizeAlgorithm,
} from "../authenticator.models";
import { secretKey, TotpOrderIndex, TotpOrderWrite } from "../totp-order";

import {
  AuthenticatorApiService,
  isAuthenticatorUnsupported,
  isMcpUnsupported,
} from "./authenticator-api.service";

export type AuthenticatorDraft = {
  name: string;
  issuer: string;
  secret: string;
  algorithm: AuthenticatorAlgorithm;
  digits: number;
  period: number;
  notes: string;
  favorite: boolean;
  kind?: AuthenticatorKind;
  host?: string;
  tags?: string[];
  counter?: number;
  deletedAt?: string | null;
  /** Preserved trailer. Omit it to keep the trailer already stored on this entry. */
  notesExtras?: AuthenticatorNotesExtras;
  /**
   * Group to store. Null clears it (未分组). Omit the field to leave the stored group alone.
   */
  groupId?: string | null;
};

export type VaultTotpImport = {
  cipherId: string;
  name: string;
  username: string;
  draft: AuthenticatorDraft;
};

type AuthenticatorStatus = "loading" | "ready" | "unsupported" | "error" | "offline";

type AuthenticatorState = {
  status: AuthenticatorStatus;
  entries: AuthenticatorEntryView[];
  syncedAt?: string | null;
};

const EMPTY_STATE: AuthenticatorState = { status: "loading", entries: [] };

/** The row has neither a login cipher nor an authenticator entry to store `zh.totp.order`. */
export class TotpOrderCipherMissingError extends Error {
  constructor() {
    super("This authenticator entry has nowhere to store zh.totp.order.");
  }
}

/** The server kept a newer revision. The local form must not overwrite it. */
export class AuthenticatorGroupNameError extends Error {
  constructor() {
    super("分组名称不能为空，也不能和已有分组重复。");
  }
}

export class AuthenticatorConflictError extends Error {
  constructor() {
    super("Authenticator entry was changed on another device.");
  }
}

function isConflict(error: unknown): boolean {
  return error instanceof ErrorResponse && error.statusCode === 409;
}

function newClientId(): string {
  const uuid = globalThis.crypto?.randomUUID?.bind(globalThis.crypto);
  if (uuid) {
    return uuid();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
    const nibble = (Math.random() * 16) | 0;
    const value = char === "x" ? nibble : (nibble & 0x3) | 0x8;
    return value.toString(16);
  });
}

function duplicateIds(entries: AuthenticatorEntryView[]): string[] {
  const groups = new Map<string, AuthenticatorEntryView[]>();
  for (const entry of entries) {
    if (entry.undecryptable || !entry.secret || entry.deletedAt || isGroupCatalog(entry)) {
      continue;
    }
    const key = [
      entry.secret.trim().toUpperCase(),
      entry.issuer.trim().toLowerCase(),
      entry.name.trim(),
      entry.algorithm,
      entry.digits,
      entry.period,
    ].join("|");
    const group = groups.get(key) ?? [];
    group.push(entry);
    groups.set(key, group);
  }
  const drop: string[] = [];
  for (const group of groups.values()) {
    if (group.length < 2) {
      continue;
    }
    const ranked = [...group].sort((left, right) => {
      if (left.revisionDate !== right.revisionDate) {
        return left.revisionDate < right.revisionDate ? 1 : -1;
      }
      return left.id < right.id ? -1 : 1;
    });
    for (const extra of ranked.slice(1)) {
      drop.push(extra.id);
    }
  }
  return drop;
}

@Injectable({ providedIn: "root" })
export class AuthenticatorService {
  private readonly stateSubject = new BehaviorSubject<AuthenticatorState>(EMPTY_STATE);
  private refreshGeneration = 0;
  /** Ciphertext fingerprint already decrypted into stateSubject. */
  private lastPublishedKey: string | null = null;
  /** Last list the popup was given. Vault emissions that do not change rows are ignored. */
  private listedKey = "";
  private droppingDuplicates = false;
  /** API rows before login totps are projected over matching secrets. */
  private rawEntries: AuthenticatorEntryView[] | null = null;
  private stamping = false;
  private stampAttempt = "";

  readonly state$ = this.stateSubject.asObservable();

  /** Entries currently shown, including login-backed rows. */
  currentEntries(): readonly AuthenticatorEntryView[] {
    return this.stateSubject.value.entries;
  }

  /** True once this server exposes the authenticator API. A 404 keeps the tab hidden. */
  readonly supported$ = this.state$.pipe(
    map(
      (state) => state.status === "ready" || state.status === "error" || state.status === "offline",
    ),
    distinctUntilChanged(),
  );

  constructor(
    private api: AuthenticatorApiService,
    private accountService: AccountService,
    private authService: AuthService,
    private keyService: KeyService,
    private encryptService: EncryptService,
    private cipherService: CipherService,
    private logService: LogService,
    private stateProvider: StateProvider,
  ) {
    this.authService.activeAccountStatus$
      .pipe(
        tap((status) => {
          if (status !== AuthenticationStatus.Unlocked) {
            this.clearDecryptedState();
          }
        }),
        switchMap((status) =>
          status === AuthenticationStatus.Unlocked
            ? this.accountService.activeAccount$.pipe(
                getOptionalUserId,
                filter((userId): userId is UserId => userId != null),
              )
            : EMPTY,
        ),
        switchMap((userId) =>
          this.stateProvider.getUser(userId, AUTHENTICATOR_SYNC_SNAPSHOT).state$.pipe(
            distinctUntilChanged(),
            switchMap((snapshot) => from(this.consumeSnapshot(userId, snapshot))),
          ),
        ),
      )
      .subscribe();

    // A login save changes login.totp without touching /api/authenticator.
    this.accountService.activeAccount$
      .pipe(
        getOptionalUserId,
        switchMap((userId) =>
          userId == null
            ? EMPTY
            : this.cipherService.cipherViews$(userId).pipe(map((views) => ({ userId, views }))),
        ),
      )
      .subscribe(({ userId, views }) => {
        if (!Array.isArray(views)) {
          return;
        }
        void this.recompose(userId, views);
      });
  }

  /**
   * Sync already stored ciphertext when the server included authenticatorEntries.
   * Otherwise GET /authenticator, which also covers official Bitwarden (404) and a refresh.
   */
  private async consumeSnapshot(
    userId: UserId,
    snapshot: AuthenticatorSyncSnapshot | null,
  ): Promise<void> {
    if (snapshot?.source === "sync") {
      await this.publishDecrypted(snapshot.entries, userId, snapshot.syncedAt ?? null);
      return;
    }
    if (snapshot?.source === "unsupported") {
      this.stateSubject.next({ status: "unsupported", entries: [] });
      return;
    }
    await this.refresh(userId);
  }

  private async publishDecrypted(
    encrypted: AuthenticatorEntryResponse[],
    userId: UserId,
    syncedAt?: string | null,
  ): Promise<void> {
    const key = snapshotKey(encrypted);
    if (key === this.lastPublishedKey && this.stateSubject.value.status === "ready") {
      if (syncedAt && syncedAt !== this.stateSubject.value.syncedAt) {
        this.stateSubject.next({ ...this.stateSubject.value, syncedAt });
      }
      return;
    }
    const generation = ++this.refreshGeneration;
    try {
      const entries = await this.decryptAll(encrypted, userId);
      if (generation !== this.refreshGeneration) {
        return;
      }
      if (await this.dropDuplicates(entries)) {
        await this.refresh(userId);
        return;
      }
      this.lastPublishedKey = key;
      this.rawEntries = entries;
      await this.showEntries(userId, syncedAt ?? null);
    } catch (error) {
      if (generation !== this.refreshGeneration) {
        return;
      }
      this.logService.error(error);
      this.stateSubject.next({
        status: "error",
        entries: this.stateSubject.value.entries,
      });
    }
  }

  private async writeSnapshot(userId: UserId, snapshot: AuthenticatorSyncSnapshot): Promise<void> {
    await this.stateProvider.getUser(userId, AUTHENTICATOR_SYNC_SNAPSHOT).update(() => snapshot);
  }

  async refresh(userId?: UserId): Promise<void> {
    const activeUserId = userId ?? (await this.activeUserId());
    if (activeUserId == null) {
      this.stateSubject.next(EMPTY_STATE);
      return;
    }

    const generation = ++this.refreshGeneration;
    try {
      const encrypted = await this.api.list();
      const entries = await this.decryptAll(encrypted, activeUserId);
      if (generation !== this.refreshGeneration) {
        return;
      }
      if (await this.dropDuplicates(entries)) {
        await this.refresh(activeUserId);
        return;
      }
      const syncedAt = new Date().toISOString();
      this.lastPublishedKey = snapshotKey(encrypted);
      this.rawEntries = entries;
      await this.showEntries(activeUserId, syncedAt);
      await this.writeSnapshot(activeUserId, { source: "sync", entries: encrypted, syncedAt });
    } catch (error) {
      if (generation !== this.refreshGeneration) {
        return;
      }
      if (isAuthenticatorUnsupported(error)) {
        await this.writeSnapshot(activeUserId, { source: "unsupported", entries: [] });
        this.stateSubject.next({ status: "unsupported", entries: [] });
        return;
      }
      this.logService.error(error);
      this.stateSubject.next({
        status: this.stateSubject.value.entries.length > 0 ? "offline" : "error",
        entries: this.stateSubject.value.entries,
        syncedAt: this.stateSubject.value.syncedAt,
      });
    }
  }

  /** Confirms the cache against the server. A failure keeps the cached codes read-only. */
  async confirmServer(): Promise<void> {
    const userId = await this.activeUserId();
    if (userId == null) {
      return;
    }
    if (this.stateSubject.value.status === "loading") {
      await firstValueFrom(this.state$.pipe(filter((state) => state.status !== "loading")));
    }
    await this.refresh(userId);
  }

  async save(draft: AuthenticatorDraft, id?: string, sortOrder?: number): Promise<string> {
    const userId = await this.requireUserId();
    this.assertOnline();
    this.assertEditable(id);
    if (id && isLoginBackedId(id)) {
      return this.saveLoginBacked(id, draft, userId, sortOrder);
    }
    const existing = id
      ? this.stateSubject.value.entries.find((entry) => entry.id === id)
      : undefined;
    const request = await this.encryptDraft(draft, userId, id, sortOrder);
    try {
      const saved = existing
        ? await this.api.update(id as string, {
            ...request,
            revisionDate: existing.revisionDate,
          })
        : await this.api.create({ ...request, id: id ?? newClientId() });
      // The server write already succeeded. A later refresh failure must not look like a local-only save.
      try {
        await this.refresh(userId);
      } catch (error) {
        this.logService.error(error);
      }
      return saved.id;
    } catch (error) {
      if (error instanceof AuthenticatorConflictError) {
        throw error;
      }
      if (isConflict(error)) {
        try {
          await this.refresh(userId);
        } catch (refreshError) {
          this.logService.error(refreshError);
        }
        throw new AuthenticatorConflictError();
      }
      throw error;
    }
  }

  /**
   * Keeps the secret as a standalone authenticator entry and clears `login.totp`
   * when the login id is known. Does not delete the authenticator entry.
   */
  /**
   * Stores an otpauth URI on the login and updates a hidden standalone row when one exists.
   * Pass `notes` to write that text onto the authenticator entry. Omit it to leave notes alone.
   */
  async setLoginTotp(cipherId: string, otpauth: string, notes?: string): Promise<Date | null> {
    const userId = await this.requireUserId();
    this.assertOnline();
    const material = materialFromLogin({
      cipherId,
      title: "",
      username: "",
      totp: otpauth,
      host: "",
    });
    if (!material) {
      return null;
    }
    const draft: AuthenticatorDraft = {
      name: material.name,
      issuer: material.issuer,
      secret: material.secret,
      algorithm: material.algorithm,
      digits: material.digits,
      period: material.period,
      notes: notes?.trim() ?? "",
      favorite: false,
      kind: material.kind,
      counter: material.counter,
    };
    const saved = await this.writeLoginTotp(cipherId, draft, userId);
    try {
      await this.alignShadow(
        cipherId,
        draft,
        userId,
        undefined,
        notes === undefined ? undefined : notes.trim(),
      );
    } catch (error) {
      this.logService.error(error);
      if (notes !== undefined && notes.trim()) {
        throw error;
      }
    }
    try {
      await this.refresh(userId);
    } catch (error) {
      this.logService.error(error);
    }
    return saved?.revisionDate ?? null;
  }

  async detachLoginTotp(
    totp: string,
    cipherId: string | null,
    label?: { name: string; issuer: string },
  ): Promise<Date | null> {
    const userId = await this.requireUserId();
    this.assertOnline();
    const material = materialFromLogin({
      cipherId: cipherId ?? "",
      title: label?.issuer ?? "",
      username: label?.name ?? "",
      totp,
      host: "",
    });
    if (!material) {
      if (!cipherId) {
        return null;
      }
      const cleared = await this.clearLoginTotp(cipherId, userId);
      await this.refresh(userId);
      return cleared?.revisionDate ?? null;
    }
    const shadow = (this.rawEntries ?? []).find((entry) => {
      if (isGroupCatalog(entry) || entry.undecryptable || entry.deletedAt) {
        return false;
      }
      return (
        (cipherId != null && linkedCipherId(entry) === cipherId) ||
        secretKey(entry.secret) === secretKey(material.secret)
      );
    });
    if (shadow) {
      await this.updateRaw(
        shadow,
        {
          ...draftFromView(shadow),
          notesExtras: notesExtrasWithLogin(shadow.notesExtras, null),
        },
        userId,
      );
    } else {
      await this.save({
        name: label?.name?.trim() || material.name,
        issuer: label?.issuer?.trim() || material.issuer,
        secret: material.secret,
        algorithm: material.algorithm,
        digits: material.digits,
        period: material.period,
        notes: "",
        favorite: false,
        kind: material.kind,
        counter: material.counter,
        host: "",
      });
    }
    const cleared = cipherId ? await this.clearLoginTotp(cipherId, userId) : null;
    try {
      await this.refresh(userId);
    } catch (error) {
      this.logService.error(error);
    }
    return cleared?.revisionDate ?? null;
  }

  private async saveLoginBacked(
    id: string,
    draft: AuthenticatorDraft,
    userId: UserId,
    sortOrder?: number,
  ): Promise<string> {
    const cipherId = cipherIdFromEntryId(id);
    await this.writeLoginTotp(cipherId, draft, userId);
    try {
      await this.alignShadow(cipherId, draft, userId, sortOrder, draft.notes);
    } catch (error) {
      this.logService.error(error);
    }
    try {
      await this.refresh(userId);
    } catch (error) {
      this.logService.error(error);
    }
    return id;
  }

  private async showEntries(userId: UserId, syncedAt: string | null): Promise<void> {
    const ciphers = await this.cipherService.getAllDecrypted(userId);
    const logins = loginRecordsFrom(ciphers);
    const entries = composeAuthenticatorEntries(this.rawEntries ?? [], logins);
    this.listedKey = authenticatorRowsKey(entries);
    this.stateSubject.next({
      status: "ready",
      entries,
      syncedAt: syncedAt ?? this.stateSubject.value.syncedAt ?? null,
    });
    await this.applyStamps(userId, logins);
  }

  private async recompose(userId: UserId, ciphers: CipherView[] | null): Promise<void> {
    if (this.rawEntries == null || this.stamping || !Array.isArray(ciphers)) {
      return;
    }
    const status = this.stateSubject.value.status;
    if (status !== "ready" && status !== "offline") {
      return;
    }
    try {
      const logins = loginRecordsFrom(ciphers);
      const entries = composeAuthenticatorEntries(this.rawEntries, logins);
      const key = authenticatorRowsKey(entries);
      if (key !== this.listedKey) {
        this.listedKey = key;
        this.stateSubject.next({ ...this.stateSubject.value, entries });
      }
      await this.applyStamps(userId, logins);
    } catch (error) {
      this.logService.error(error);
    }
  }

  private async applyStamps(userId: UserId, logins: LoginTotpRecord[]): Promise<void> {
    if (this.stamping || this.rawEntries == null || this.stateSubject.value.status === "offline") {
      return;
    }
    const plans = planLinkStamps(this.rawEntries, logins);
    if (plans.length === 0) {
      return;
    }
    const fingerprint = JSON.stringify(plans);
    if (fingerprint === this.stampAttempt) {
      return;
    }
    this.stampAttempt = fingerprint;
    this.stamping = true;
    try {
      for (const plan of plans) {
        const entry = this.rawEntries.find((item) => item.id === plan.entryId);
        if (!entry) {
          continue;
        }
        const login = plan.cipherId
          ? logins.find((item) => item.cipherId === plan.cipherId)
          : undefined;
        const material = login ? materialFromLogin(login) : null;
        const next = draftFromView(entry);
        next.notesExtras = notesExtrasWithLogin(entry.notesExtras, plan.cipherId);
        if (plan.alignSecret && material) {
          next.name = material.name;
          next.issuer = material.issuer;
          next.secret = material.secret;
          next.algorithm = material.algorithm;
          next.digits = material.digits;
          next.period = material.period;
          next.kind = material.kind;
          next.counter = material.counter;
        }
        await this.updateRaw(entry, next, userId);
        entry.notesExtras = next.notesExtras;
        if (plan.alignSecret && material) {
          entry.secret = material.secret;
          entry.name = material.name;
          entry.issuer = material.issuer;
        }
      }
    } catch (error) {
      this.logService.error(error);
    } finally {
      this.stamping = false;
    }
  }

  /**
   * Keeps the hidden standalone row in step with the login.
   * `noteUpdate` undefined leaves the row's notes alone. A string replaces them.
   * A note with no existing row creates that hidden row so the list can show it.
   */
  private async alignShadow(
    cipherId: string,
    draft: AuthenticatorDraft,
    userId: UserId,
    sortOrder?: number,
    noteUpdate?: string,
  ): Promise<void> {
    const rows = (this.rawEntries ?? []).filter(
      (entry) => !isGroupCatalog(entry) && !entry.undecryptable && !entry.deletedAt,
    );
    const shadow =
      rows.find((entry) => linkedCipherId(entry) === cipherId) ??
      rows.find((entry) => secretKey(entry.secret) === secretKey(draft.secret));
    if (!shadow) {
      const text = noteUpdate?.trim() ?? "";
      if (!text) {
        return;
      }
      await this.save({
        ...draft,
        notes: text,
        notesExtras: notesExtrasWithLogin(undefined, cipherId),
      });
      return;
    }
    const preserved = draftFromView(shadow);
    await this.updateRaw(
      shadow,
      {
        ...preserved,
        name: draft.name,
        issuer: draft.issuer,
        secret: draft.secret,
        algorithm: draft.algorithm,
        digits: draft.digits,
        period: draft.period,
        favorite: draft.favorite,
        kind: draft.kind ?? preserved.kind,
        counter: draft.counter,
        host: draft.host,
        tags: draft.tags,
        notes: noteUpdate !== undefined ? noteUpdate.trim() : preserved.notes,
        groupId: draft.groupId,
        notesExtras: notesExtrasWithLogin(shadow.notesExtras, cipherId),
      },
      userId,
      sortOrder,
    );
  }

  private async updateRaw(
    entry: AuthenticatorEntryView,
    draft: AuthenticatorDraft,
    userId: UserId,
    sortOrder?: number,
  ): Promise<void> {
    const request = await this.encryptDraft(draft, userId, entry.id, sortOrder ?? entry.sortOrder);
    await this.api.update(entry.id, {
      ...request,
      revisionDate: entry.revisionDate,
      sortOrder: sortOrder ?? entry.sortOrder,
    });
  }

  private async writeLoginTotp(
    cipherId: string,
    draft: AuthenticatorDraft,
    userId: UserId,
  ): Promise<CipherView | null> {
    const stored = await this.cipherService.get(cipherId, userId);
    const view = await this.cipherService.decrypt(stored, userId);
    if (view.login == null) {
      return null;
    }
    view.login.totp = toOtpAuthUri({
      name: draft.name.trim() || view.login.username || view.name || "TOTP",
      issuer: draft.issuer.trim() || view.name || "",
      secret: draft.secret,
      algorithm: draft.algorithm,
      digits: draft.digits,
      period: draft.period,
      kind: draft.kind,
      counter: draft.counter,
    });
    return await this.cipherService.updateWithServer(view, userId);
  }

  private async clearLoginTotp(cipherId: string, userId: UserId): Promise<CipherView | null> {
    const stored = await this.cipherService.get(cipherId, userId);
    const view = await this.cipherService.decrypt(stored, userId);
    if (view.login == null || !view.login.totp) {
      return null;
    }
    view.login.totp = "";
    return await this.cipherService.updateWithServer(view, userId);
  }

  async remove(id: string): Promise<void> {
    const userId = await this.requireUserId();
    this.assertOnline();
    await this.api.delete(id);
    try {
      await this.api.deleteMcpEntry("authenticator", id);
    } catch (error) {
      if (!isMcpUnsupported(error)) {
        this.logService.error(error);
      }
    }
    await this.refresh(userId);
  }

  async setFavorite(entry: AuthenticatorEntryView, favorite: boolean): Promise<void> {
    await this.save(draftFromView({ ...entry, favorite }), entry.id);
  }

  /** Hidden `zh.totp.order` values, keyed by the normalized TOTP secret. */
  async totpOrderIndex(): Promise<TotpOrderIndex> {
    const userId = await this.activeUserId();
    const orderBySecret = new Map<string, number>();
    const secretsWithCipher = new Set<string>();
    if (userId != null) {
      const ciphers = await this.cipherService.getAllDecrypted(userId);
      for (const cipher of ciphers) {
        if (cipher.deletedDate != null) {
          continue;
        }
        const draft = draftFromCipher(cipher);
        if (draft == null) {
          continue;
        }
        secretsWithCipher.add(draft.secret);
        const order = readTotpOrder(cipher.fields);
        if (order == null) {
          continue;
        }
        const current = orderBySecret.get(draft.secret);
        if (current == null || order < current) {
          orderBySecret.set(draft.secret, order);
        }
      }
    }
    // An order already stored on the authenticator entry wins, matching Android.
    const fromEntry = new Map<string, number>();
    for (const entry of this.stateSubject.value.entries) {
      if (entry.undecryptable || isGroupCatalog(entry)) {
        continue;
      }
      const order = orderFromNotesExtras(entry.notesExtras);
      if (order == null) {
        continue;
      }
      const key = secretKey(entry.secret);
      const current = fromEntry.get(key);
      if (current == null || order < current) {
        fromEntry.set(key, order);
      }
    }
    for (const [key, order] of fromEntry) {
      orderBySecret.set(key, order);
    }
    return { orderBySecret, secretsWithCipher };
  }

  /**
   * Writes `zh.totp.order` for each secret. A matching login cipher gets the
   * hidden field. A standalone authenticator entry gets the same number as
   * sortOrder and inside its notes trailer. A secret with neither fails the call.
   */
  async writeTotpOrders(writes: readonly TotpOrderWrite[]): Promise<void> {
    if (writes.length === 0) {
      return;
    }
    const userId = await this.requireUserId();
    this.assertOnline();
    const wanted = new Map(writes.map((write) => [secretKey(write.secret), write.order]));
    const ciphers = await this.cipherService.getAllDecrypted(userId);
    const missing = new Set(wanted.keys());
    for (const cipher of ciphers) {
      if (cipher.deletedDate != null || cipher.id == null) {
        continue;
      }
      const draft = draftFromCipher(cipher);
      if (draft == null || !wanted.has(draft.secret)) {
        continue;
      }
      missing.delete(draft.secret);
      const order = wanted.get(draft.secret);
      if (order == null || sameTotpOrder(readTotpOrder(cipher.fields), order)) {
        continue;
      }
      const stored = await this.cipherService.get(cipher.id, userId);
      const fresh = await this.cipherService.decrypt(stored, userId);
      fresh.fields = replaceTotpOrderField(fresh.fields, order);
      await this.cipherService.updateWithServer(fresh, userId);
    }
    const entries = [...this.stateSubject.value.entries];
    for (const entry of entries) {
      if (entry.undecryptable || isGroupCatalog(entry)) {
        continue;
      }
      const key = secretKey(entry.secret);
      const order = wanted.get(key);
      if (order == null) {
        continue;
      }
      missing.delete(key);
      const extras = notesExtrasWithOrder(entry.notesExtras, order);
      const sameOrder = sameTotpOrder(orderFromNotesExtras(entry.notesExtras), order);
      if (sameOrder && entry.sortOrder === order) {
        continue;
      }
      await this.save({ ...draftFromView(entry), notesExtras: extras }, entry.id, order);
    }
    if (missing.size > 0) {
      throw new TotpOrderCipherMissingError();
    }
  }

  /** Named groups from the hidden catalog entry. 未分组 is not a record. */
  groupCatalog(): { catalogId: string | null; groups: AuthenticatorGroupRecord[] } {
    const read = readGroupCatalog(this.stateSubject.value.entries);
    return { catalogId: read.catalog?.id ?? null, groups: read.groups };
  }

  async createGroup(name: string): Promise<AuthenticatorGroupRecord> {
    const groups = this.groupCatalog().groups;
    const cleaned = normalizeGroupName(name);
    if (cleaned == null || groupNameTaken(groups, cleaned)) {
      throw new AuthenticatorGroupNameError();
    }
    const created: AuthenticatorGroupRecord = {
      id: newClientId(),
      name: cleaned,
      order: nextGroupOrder(groups),
      extras: {},
    };
    await this.writeGroupCatalog([...groups, created]);
    return created;
  }

  async renameGroup(id: string, name: string): Promise<void> {
    const groups = this.groupCatalog().groups;
    const cleaned = normalizeGroupName(name);
    if (cleaned == null || groupNameTaken(groups, cleaned, id)) {
      throw new AuthenticatorGroupNameError();
    }
    await this.writeGroupCatalog(
      groups.map((group) => (group.id === id ? { ...group, name: cleaned } : group)),
    );
  }

  async moveGroup(id: string, destinationIndex: number): Promise<void> {
    const groups = this.groupCatalog().groups;
    const next = reorderGroupRecords(groups, id, destinationIndex);
    if (next == null) {
      return;
    }
    await this.writeGroupCatalog(next);
  }

  /**
   * Removes the group and clears `zh.totp.group` on its entries.
   * Entries stay in the vault and show under 未分组.
   */
  async deleteGroup(id: string): Promise<void> {
    const members = this.stateSubject.value.entries.filter(
      (entry) => !isGroupCatalog(entry) && groupIdOf(entry, [{ id }]) === id,
    );
    for (const entry of members) {
      await this.setEntryGroup(entry, null);
    }
    const groups = this.groupCatalog().groups.filter((group) => group.id !== id);
    await this.writeGroupCatalog(groups);
  }

  async setEntryGroup(entry: AuthenticatorEntryView, groupId: string | null): Promise<void> {
    if (entry.undecryptable || isGroupCatalog(entry)) {
      return;
    }
    const known = this.groupCatalog().groups;
    const next = groupId && known.some((group) => group.id === groupId) ? groupId : null;
    if (groupIdOf(entry, known) === next) {
      return;
    }
    await this.save(
      { ...draftFromView(entry), notesExtras: notesExtrasWithGroup(entry.notesExtras, next) },
      entry.id,
    );
  }

  /**
   * Moves one entry into a group (null is 未分组) and writes order updates.
   * The dragged row stores both the group and its new order. Other rows only change order.
   */
  async placeInGroup(
    entry: AuthenticatorEntryView,
    groupId: string | null,
    writes: readonly { secret: string; order: number }[],
  ): Promise<void> {
    const known = this.groupCatalog().groups;
    const nextGroup = groupId && known.some((group) => group.id === groupId) ? groupId : null;
    const key = secretKey(entry.secret);
    const moved = writes.find((write) => secretKey(write.secret) === key);
    let extras = notesExtrasWithGroup(entry.notesExtras, nextGroup);
    if (moved) {
      extras = notesExtrasWithOrder(extras, moved.order);
    }
    await this.save({ ...draftFromView(entry), notesExtras: extras }, entry.id, moved?.order);
    const others = writes.filter((write) => secretKey(write.secret) !== key);
    if (others.length > 0) {
      await this.writeTotpOrders(others);
    }
  }

  private async writeGroupCatalog(groups: readonly AuthenticatorGroupRecord[]): Promise<void> {
    const existing = readGroupCatalog(this.stateSubject.value.entries).catalog;
    const extras = catalogExtras(groups, existing?.notesExtras);
    if (existing) {
      await this.save(
        { ...draftFromView(existing), notes: "", notesExtras: extras },
        existing.id,
        existing.sortOrder,
      );
      return;
    }
    await this.save({
      name: GROUP_CATALOG_NAME,
      issuer: "",
      secret: GROUP_CATALOG_SECRET,
      algorithm: "SHA1",
      digits: 6,
      period: 30,
      notes: "",
      favorite: false,
      notesExtras: extras,
    });
  }

  /** Swaps sortOrder with the neighboring entry. Undecryptable entries are left unchanged. */
  async move(id: string, direction: -1 | 1): Promise<void> {
    const ordered = [...this.stateSubject.value.entries].sort(compareAuthenticatorEntries);
    const index = ordered.findIndex((entry) => entry.id === id);
    const neighbor = ordered[index + direction];
    const current = ordered[index];
    if (current == null || neighbor == null) {
      return;
    }
    if (current.undecryptable || neighbor.undecryptable) {
      throw new Error("Cannot reorder an authenticator entry that could not be decrypted.");
    }
    const currentOrder = current.sortOrder;
    const neighborOrder =
      neighbor.sortOrder === currentOrder ? currentOrder + direction : neighbor.sortOrder;
    const restoredNeighbor = neighbor.sortOrder === currentOrder ? currentOrder : currentOrder;
    await this.save(draftFromView(current), current.id, neighborOrder);
    await this.save(draftFromView(neighbor), neighbor.id, restoredNeighbor);
  }

  async importVaultTotp(): Promise<VaultTotpImport[]> {
    const userId = await this.requireUserId();
    const ciphers = await this.cipherService.getAllDecrypted(userId);
    const existingSecrets = new Set(
      this.stateSubject.value.entries.map((entry) =>
        entry.secret.replace(/\s+/g, "").toUpperCase(),
      ),
    );
    const imports: VaultTotpImport[] = [];
    for (const cipher of ciphers) {
      const draft = draftFromCipher(cipher);
      if (draft == null || existingSecrets.has(draft.secret)) {
        continue;
      }
      existingSecrets.add(draft.secret);
      imports.push({
        cipherId: cipher.id,
        name: cipher.name ?? draft.name,
        username: cipher.login?.username ?? "",
        draft,
      });
    }
    return imports;
  }

  private assertOnline(): void {
    if (this.stateSubject.value.status === "offline") {
      throw new Error("当前离线，只能查看，不能修改。");
    }
  }

  private async dropDuplicates(entries: AuthenticatorEntryView[]): Promise<boolean> {
    if (this.droppingDuplicates) {
      return false;
    }
    const ids = duplicateIds(entries);
    if (ids.length === 0) {
      return false;
    }
    this.droppingDuplicates = true;
    let removed = false;
    try {
      for (const id of ids) {
        try {
          await this.api.delete(id);
          removed = true;
        } catch (error) {
          this.logService.error(error);
        }
      }
      return removed;
    } finally {
      this.droppingDuplicates = false;
    }
  }

  private assertEditable(id?: string): void {
    if (id == null) {
      return;
    }
    const existing = this.stateSubject.value.entries.find((entry) => entry.id === id);
    if (existing?.undecryptable) {
      throw new Error("Cannot edit an authenticator entry that could not be decrypted.");
    }
  }

  private async encryptDraft(
    draft: AuthenticatorDraft,
    userId: UserId,
    id?: string,
    sortOrder?: number,
  ): Promise<AuthenticatorEntryRequest> {
    const key = await this.userKey(userId);
    const request: AuthenticatorEntryRequest = {
      name: await this.encrypt(draft.name.trim(), key),
      secret: await this.encrypt(draft.secret.replace(/\s+/g, "").toUpperCase(), key),
      algorithm: draft.algorithm,
      digits: draft.digits,
      period: draft.period,
      favorite: draft.favorite,
      sortOrder:
        sortOrder ??
        (id
          ? (this.stateSubject.value.entries.find((entry) => entry.id === id)?.sortOrder ?? 0)
          : this.nextSortOrder()),
    };
    const issuer = draft.issuer.trim();
    if (issuer) {
      request.issuer = await this.encrypt(issuer, key);
    }
    const storedEntry = id
      ? this.stateSubject.value.entries.find((entry) => entry.id === id)
      : undefined;
    let storedExtras =
      draft.notesExtras !== undefined ? draft.notesExtras : storedEntry?.notesExtras;
    if (draft.groupId !== undefined) {
      storedExtras = notesExtrasWithGroup(storedExtras, draft.groupId);
    }
    const notes = joinAuthenticatorNotes(
      draft.notes.trim(),
      {
        kind: draft.kind ?? "totp",
        host: (draft.host ?? "").trim().toLowerCase(),
        tags: draft.tags ?? [],
        counter: draft.counter ?? 0,
        deletedAt: draft.deletedAt ?? null,
      },
      draft.digits,
      storedExtras,
    );
    if (notes) {
      request.notes = await this.encrypt(notes, key);
    }
    return request;
  }

  async saveImported(drafts: AuthenticatorDraft[]): Promise<number> {
    const existing = new Set(
      this.stateSubject.value.entries.map((entry) =>
        entry.secret.replace(/\s+/g, "").toUpperCase(),
      ),
    );
    let saved = 0;
    for (const draft of drafts) {
      const secret = draft.secret.replace(/\s+/g, "").toUpperCase();
      if (!secret || existing.has(secret)) {
        continue;
      }
      await this.save({ ...draft, secret });
      existing.add(secret);
      saved++;
    }
    return saved;
  }

  async moveToTrash(entry: AuthenticatorEntryView): Promise<void> {
    if (entry.loginCipherId) {
      await this.detachLoginTotp(toOtpAuthUri(entry), entry.loginCipherId, {
        name: entry.name,
        issuer: entry.issuer,
      });
      const raw = (this.rawEntries ?? []).find(
        (item) =>
          !item.deletedAt &&
          !isGroupCatalog(item) &&
          secretKey(item.secret) === secretKey(entry.secret),
      );
      if (raw) {
        await this.save(draftFromView({ ...raw, deletedAt: new Date().toISOString() }), raw.id);
      }
      return;
    }
    await this.save(draftFromView({ ...entry, deletedAt: new Date().toISOString() }), entry.id);
  }

  async restore(entry: AuthenticatorEntryView): Promise<void> {
    await this.save(draftFromView({ ...entry, deletedAt: null }), entry.id);
  }

  async advanceHotp(entry: AuthenticatorEntryView): Promise<void> {
    await this.save(draftFromView({ ...entry, counter: (entry.counter ?? 0) + 1 }), entry.id);
  }

  /** Stores the plain migration file inside a vault secure note, which the server encrypts. */
  async backupToVault(): Promise<void> {
    const document = buildAuthenticatorExport(
      this.stateSubject.value.entries.filter((entry) => !entry.undecryptable),
    );
    const cipher = new CipherView();
    cipher.name = "验证器备份";
    cipher.type = CipherType.SecureNote;
    cipher.notes = JSON.stringify(document);
    cipher.secureNote = new SecureNoteView();
    await this.cipherService.createWithServer(cipher, await this.requireUserId());
  }

  private async decryptAll(
    entries: AuthenticatorEntryResponse[],
    userId: UserId,
  ): Promise<AuthenticatorEntryView[]> {
    const key = await this.userKey(userId);
    const views: AuthenticatorEntryView[] = [];
    for (const entry of entries) {
      views.push(await this.decryptEntry(entry, key));
    }
    return views;
  }

  private async decryptEntry(
    entry: AuthenticatorEntryResponse,
    key: SymmetricCryptoKey,
  ): Promise<AuthenticatorEntryView> {
    const name = await this.decryptField(entry.name, key);
    const secret = await this.decryptField(entry.secret, key);
    const issuer = entry.issuer ? await this.decryptField(entry.issuer, key) : ok("");
    const notes = entry.notes ? await this.decryptField(entry.notes, key) : ok("");
    const undecryptable = !name.ok || !secret.ok || !issuer.ok || !notes.ok;
    const digits = entry.digits || DEFAULT_AUTHENTICATOR_DIGITS;
    const split = splitAuthenticatorNotes(notes.ok ? notes.text : "");
    return {
      id: entry.id,
      name: name.ok ? name.text : "",
      issuer: issuer.ok ? issuer.text : "",
      secret: secret.ok ? secret.text.replace(/\s+/g, "").toUpperCase() : "",
      algorithm: normalizeAlgorithm(entry.algorithm),
      digits,
      period: entry.period || DEFAULT_AUTHENTICATOR_PERIOD,
      notes: split.text,
      notesExtras: split.extras,
      favorite: entry.favorite,
      sortOrder: entry.sortOrder,
      revisionDate: entry.revisionDate,
      creationDate: entry.creationDate,
      undecryptable,
      kind: kindFromStored(split.meta, split.hasTrailer, digits),
      host: split.meta.host,
      tags: split.meta.tags,
      counter: split.meta.counter,
      deletedAt: split.meta.deletedAt,
    };
  }

  private async encrypt(value: string, key: SymmetricCryptoKey): Promise<string> {
    const encrypted = await this.encryptService.encryptString(value, key);
    return encrypted.toJSON();
  }

  private async decryptField(
    value: string,
    key: SymmetricCryptoKey,
  ): Promise<{ ok: true; text: string } | { ok: false }> {
    if (!value) {
      return ok("");
    }
    try {
      const text = await this.encryptService.decryptString(new EncString(value), key);
      if (text == null) {
        return { ok: false };
      }
      return ok(text);
    } catch (error) {
      this.logService.error(error);
      return { ok: false };
    }
  }

  private clearDecryptedState(): void {
    this.lastPublishedKey = null;
    this.rawEntries = null;
    this.listedKey = "";
    this.stampAttempt = "";
    this.refreshGeneration++;
    if (
      this.stateSubject.value.entries.length > 0 ||
      this.stateSubject.value.status !== EMPTY_STATE.status
    ) {
      this.stateSubject.next(EMPTY_STATE);
    }
  }

  private async userKey(userId: UserId): Promise<SymmetricCryptoKey> {
    const userKey = await firstValueFrom(this.keyService.userKey$(userId));
    if (userKey == null) {
      throw new Error("User key is not available.");
    }
    return userKey as unknown as SymmetricCryptoKey;
  }

  private nextSortOrder(): number {
    return (
      this.stateSubject.value.entries.reduce((max, entry) => Math.max(max, entry.sortOrder), 0) + 1
    );
  }

  private async activeUserId(): Promise<UserId | null> {
    const account = await firstValueFrom(this.accountService.activeAccount$);
    return account?.id ?? null;
  }

  private async requireUserId(): Promise<UserId> {
    const userId = await this.activeUserId();
    if (userId == null) {
      throw new Error("No active account.");
    }
    return userId;
  }
}

function snapshotKey(entries: AuthenticatorEntryResponse[]): string {
  return entries
    .map((entry) =>
      [
        entry.id,
        entry.name,
        entry.issuer ?? "",
        entry.secret,
        entry.notes ?? "",
        entry.favorite,
        entry.sortOrder,
        entry.revisionDate,
      ].join("\u0001"),
    )
    .join("\u0002");
}

function ok(text: string): { ok: true; text: string } {
  return { ok: true, text };
}

function sameTotpOrder(current: number | null, next: number): boolean {
  return current != null && formatTotpOrder(current) === formatTotpOrder(next);
}

export function draftFromView(entry: AuthenticatorEntryView): AuthenticatorDraft {
  return {
    name: entry.name,
    issuer: entry.issuer,
    secret: entry.secret,
    algorithm: entry.algorithm,
    digits: entry.digits,
    period: entry.period,
    notes: entry.notes,
    favorite: entry.favorite,
    kind: entry.kind ?? (entry.digits === 5 ? "steam" : "totp"),
    host: entry.host ?? "",
    tags: entry.tags ?? [],
    counter: entry.counter ?? 0,
    deletedAt: entry.deletedAt ?? null,
    notesExtras: entry.notesExtras,
  };
}

function loginRecordsFrom(ciphers: CipherView[]): LoginTotpRecord[] {
  const records: LoginTotpRecord[] = [];
  for (const cipher of ciphers) {
    if (cipher.type !== CipherType.Login || cipher.deletedDate != null || cipher.id == null) {
      continue;
    }
    const totp = cipher.login?.totp?.trim();
    if (!totp) {
      continue;
    }
    records.push({
      cipherId: cipher.id,
      title: cipher.name?.trim() || "",
      username: cipher.login?.username?.trim() || "",
      totp,
      host: hostFromUri(cipher.login?.uris?.[0]?.uri),
    });
  }
  return records;
}

export function draftFromCipher(cipher: CipherView): AuthenticatorDraft | null {
  const raw = cipher.login?.totp?.trim();
  if (!raw) {
    return null;
  }
  const parsed = parseOtpAuthUri(raw);
  if (parsed) {
    return {
      ...parsed,
      name: parsed.name || cipher.name || parsed.issuer || "TOTP",
      notes: "",
      favorite: false,
    };
  }
  const secret = raw.replace(/\s+/g, "").toUpperCase();
  if (secret.length < 8) {
    return null;
  }
  return {
    name: cipher.name || "TOTP",
    issuer: "",
    secret,
    algorithm: "SHA1",
    digits: DEFAULT_AUTHENTICATOR_DIGITS,
    period: DEFAULT_AUTHENTICATOR_PERIOD,
    notes: "",
    favorite: false,
  };
}
