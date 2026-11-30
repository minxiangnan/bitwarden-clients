import { UriMatchStrategy } from "../../../models/domain/domain-service";
import { CipherRepromptType, CipherType, SecureNoteType } from "../../enums";
import { genericPasswordNotes } from "../../utils/generic-password";
import { Cipher } from "../domain/cipher";

import { CardView } from "./card.view";
import { CipherView } from "./cipher.view";
import { Fido2CredentialView } from "./fido2-credential.view";
import { IdentityView } from "./identity.view";
import { LoginUriView } from "./login-uri.view";
import { LoginView } from "./login.view";
import { PasswordHistoryView } from "./password-history.view";
import { SecureNoteView } from "./secure-note.view";

const CIPHER_ID = "11111111-1111-4111-8111-111111111111";

describe("vault item edit requests", () => {
  function base(type: CipherType): CipherView {
    const cipher = new CipherView();
    cipher.id = CIPHER_ID;
    cipher.type = type;
    cipher.name = "示例";
    cipher.edit = true;
    cipher.revisionDate = new Date("2026-11-30T00:00:00.000Z");
    return cipher;
  }

  it("builds a login edit with a TOTP, a per-item URI rule, and reprompt when dates are unusable", () => {
    const cipher = base(CipherType.Login);
    cipher.reprompt = CipherRepromptType.Password;
    cipher.notes = null as unknown as string;
    cipher.login = new LoginView();
    cipher.login.username = "ada";
    cipher.login.password = "secret";
    cipher.login.totp = "otpauth://totp/Example:ada?secret=JBSWY3DPEHPK3PXP";
    cipher.login.passwordRevisionDate = new Date("not-a-date");
    const uri = new LoginUriView();
    uri.uri = "https://example.com/login";
    uri.match = UriMatchStrategy.Host;
    cipher.login.uris = [uri];
    const passkey = new Fido2CredentialView();
    passkey.credentialId = "cred";
    passkey.keyType = "public-key";
    passkey.keyAlgorithm = "ECDSA";
    passkey.keyCurve = "P-256";
    passkey.keyValue = "key";
    passkey.rpId = "example.com";
    passkey.creationDate = new Date("");
    cipher.login.fido2Credentials = [passkey];
    const history = new PasswordHistoryView();
    history.password = "old";
    history.lastUsedDate = null;
    cipher.passwordHistory = [history];

    expect(() => cipher.toSdkUpdateCipherRequest()).not.toThrow();
    expect(() => cipher.toSdkCipherView()).not.toThrow();

    const request = cipher.toSdkUpdateCipherRequest();
    expect(request.reprompt).toBe(CipherRepromptType.Password);
    expect(request.notes).toBeUndefined();
    expect(request.revisionDate).toBe("2026-11-30T00:00:00.000Z");
    expect(request.type).toEqual({
      login: expect.objectContaining({
        username: "ada",
        totp: cipher.login.totp,
        passwordRevisionDate: undefined,
        uris: [
          {
            uri: "https://example.com/login",
            match: UriMatchStrategy.Host,
            uriChecksum: undefined,
          },
        ],
        fido2Credentials: [
          expect.objectContaining({
            counter: "0",
            creationDate: "1970-01-01T00:00:00.000Z",
          }),
        ],
      }),
    });
    expect(cipher.toSdkCipherView().passwordHistory?.[0].lastUsedDate).toBe(
      "1970-01-01T00:00:00.000Z",
    );
  });

  it("builds a generic password edit with the notes trailer and the reprompt flag", () => {
    const cipher = base(CipherType.SecureNote);
    cipher.reprompt = CipherRepromptType.Password;
    cipher.secureNote = new SecureNoteView();
    cipher.notes = genericPasswordNotes(
      "mailbox",
      "keep me\n[[bwmeta:1]]" + JSON.stringify({ "zh.other": 1 }),
    );

    const request = cipher.toSdkUpdateCipherRequest();

    expect(request.reprompt).toBe(CipherRepromptType.Password);
    expect(request.notes).toContain("mailbox");
    expect(request.notes).toContain("[[bwmeta:1]]");
    expect(request.notes).toContain("zh.other");
    expect(request.type).toEqual({ secureNote: { type: SecureNoteType.Generic } });
    expect(cipher.secureNote.toSdkSecureNoteView()).toEqual({ type: SecureNoteType.Generic });
  });

  it("builds a secure note edit when the note object itself is missing", () => {
    const cipher = base(CipherType.SecureNote);
    cipher.secureNote = undefined;

    expect(cipher.toSdkUpdateCipherRequest().type).toEqual({
      secureNote: { type: SecureNoteType.Generic },
    });
  });

  it("builds a card edit", () => {
    const cipher = base(CipherType.Card);
    cipher.card = new CardView();
    cipher.card.cardholderName = "Ada Lovelace";
    cipher.card.number = "4242424242424242";

    const request = cipher.toSdkUpdateCipherRequest();

    expect(request.type).toEqual({
      card: expect.objectContaining({
        cardholderName: "Ada Lovelace",
        number: "4242424242424242",
      }),
    });
  });

  it("builds an identity edit", () => {
    const cipher = base(CipherType.Identity);
    cipher.identity = new IdentityView();
    cipher.identity.firstName = "Ada";
    cipher.identity.lastName = "Lovelace";

    const request = cipher.toSdkUpdateCipherRequest();

    expect(request.type).toEqual({
      identity: expect.objectContaining({
        firstName: "Ada",
        lastName: "Lovelace",
      }),
    });
  });

  it("replaces an unparseable revision date instead of throwing", () => {
    const cipher = base(CipherType.Card);
    cipher.card = new CardView();
    cipher.revisionDate = new Date("not-a-date");
    cipher.archivedDate = new Date("not-a-date");

    const request = cipher.toSdkUpdateCipherRequest();

    expect(request.revisionDate).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(request.archivedDate).toBeUndefined();
  });

  it("maps an encrypted cipher with unparseable dates", () => {
    const cipher = new Cipher();
    cipher.id = CIPHER_ID;
    cipher.revisionDate = new Date("not-a-date");
    cipher.creationDate = new Date("");
    cipher.deletedDate = new Date("not-a-date");

    expect(() => cipher.toSdkCipher()).not.toThrow();
    expect(cipher.toSdkCipher().revisionDate).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(cipher.toSdkCipher().deletedDate).toBeUndefined();
  });
});
