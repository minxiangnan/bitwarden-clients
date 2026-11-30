import { CipherType } from "../enums/cipher-type";
import { SecureNoteType } from "../enums/secure-note-type.enum";
import { CipherView } from "../models/view/cipher.view";
import { SecureNoteView } from "../models/view/secure-note.view";

import { genericPasswordNotes } from "./generic-password";
import { vaultTypeCounts, vaultTypeLabelKey } from "./vault-type-counts";

function cipher(type: CipherType, notes = ""): CipherView {
  const view = new CipherView();
  view.type = type;
  view.notes = notes;
  if (type === CipherType.SecureNote) {
    view.secureNote = new SecureNoteView();
    view.secureNote.type = SecureNoteType.Generic;
  }
  return view;
}

describe("vault type counts", () => {
  it("lists the six named types, hides zeros, and splits generic passwords from notes", () => {
    const counts = vaultTypeCounts([
      cipher(CipherType.Login),
      cipher(CipherType.Login),
      cipher(CipherType.Card),
      cipher(CipherType.Identity),
      cipher(CipherType.SshKey),
      cipher(CipherType.SecureNote, genericPasswordNotes("gate", null)),
      cipher(CipherType.SecureNote, "ordinary note"),
      cipher(CipherType.BankAccount),
    ]);

    expect(counts).toEqual([
      { id: CipherType.Login, count: 2 },
      { id: "generic", count: 1 },
      { id: CipherType.Card, count: 1 },
      { id: CipherType.Identity, count: 1 },
      { id: CipherType.SecureNote, count: 1 },
      { id: CipherType.SshKey, count: 1 },
    ]);
    expect(vaultTypeLabelKey("generic")).toBe("typeGenericPassword");
    expect(vaultTypeLabelKey(CipherType.SecureNote)).toBe("typeSecureNote");
  });

  it("omits a type that has no items", () => {
    const counts = vaultTypeCounts([cipher(CipherType.Login)]);

    expect(counts.map((row) => row.id)).toEqual([CipherType.Login]);
  });

  it("does not count the hidden group catalog", () => {
    const catalog = cipher(
      CipherType.SecureNote,
      `[[bwmeta:1]]${JSON.stringify({ "zh.totp.catalog": "groups", groups: [] })}`,
    );
    const genericCatalog = cipher(
      CipherType.Login,
      `[[bwmeta:1]]${JSON.stringify({ "zh.kind": "generic", "zh.totp.catalog": "groups" })}`,
    );

    expect(vaultTypeCounts([catalog, genericCatalog, cipher(CipherType.Login)])).toEqual([
      { id: CipherType.Login, count: 1 },
    ]);
  });
});
