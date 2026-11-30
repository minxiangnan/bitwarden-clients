import { CipherType } from "../enums/cipher-type";
import { SecureNoteType } from "../enums/secure-note-type.enum";
import { CipherView } from "../models/view/cipher.view";
import { SecureNoteView } from "../models/view/secure-note.view";

import {
  GENERIC_KIND_FIELD,
  genericPasswordContent,
  genericPasswordNotes,
  genericPasswordSummary,
  isGenericPassword,
  joinNotesTrailer,
  matchesPopupCipherType,
  splitNotesTrailer,
} from "./generic-password";

function note(notes: string): CipherView {
  const cipher = new CipherView();
  cipher.type = CipherType.SecureNote;
  cipher.secureNote = new SecureNoteView();
  cipher.secureNote.type = SecureNoteType.Generic;
  cipher.notes = notes;
  return cipher;
}

describe("generic password notes", () => {
  it("stores the text in front of the trailer and marks zh.kind", () => {
    const stored = genericPasswordNotes("门禁密码\n第二行", null);

    expect(stored.startsWith("门禁密码\n第二行\n[[bwmeta:1]]")).toBe(true);
    expect(splitNotesTrailer(stored).extras[GENERIC_KIND_FIELD]).toBe("generic");
    expect(genericPasswordContent(stored)).toBe("门禁密码\n第二行");
    expect(isGenericPassword(note(stored))).toBe(true);
  });

  it("does not throw when notes are not a string", () => {
    expect(splitNotesTrailer(undefined).text).toBe("");
    expect(splitNotesTrailer(null).extras).toEqual({});
    expect(splitNotesTrailer({ unexpected: true } as unknown as string).text).toBe("");
  });

  it("keeps unrelated trailer keys and leaves an ordinary note unmarked", () => {
    const previous = joinNotesTrailer("old", { "zh.totp.order": "1500", "custom.flag": true });
    const stored = genericPasswordNotes("new text", previous);
    const split = splitNotesTrailer(stored);

    expect(split.text).toBe("new text");
    expect(split.extras["zh.totp.order"]).toBe("1500");
    expect(split.extras["custom.flag"]).toBe(true);
    expect(split.extras[GENERIC_KIND_FIELD]).toBe("generic");

    const plain = note("just a note");
    expect(isGenericPassword(plain)).toBe(false);
    expect(genericPasswordContent(plain.notes)).toBe("just a note");
    expect(splitNotesTrailer("broken [[bwmeta:1]] not-json").text).toContain("not-json");
  });

  it("summarizes the first line and filters generic notes apart from secure notes", () => {
    expect(genericPasswordSummary("  \n第一行很长很长\n第二行")).toBe("第一行很长很长");
    const generic = note(genericPasswordNotes("wifi 密码", null));
    const plain = note("会议记录");

    expect(matchesPopupCipherType(generic, "generic")).toBe(true);
    expect(matchesPopupCipherType(plain, "generic")).toBe(false);
    expect(matchesPopupCipherType(plain, CipherType.SecureNote)).toBe(true);
    expect(matchesPopupCipherType(generic, CipherType.SecureNote)).toBe(false);
    expect(matchesPopupCipherType(generic, null)).toBe(true);
  });
});
