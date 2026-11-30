import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { BehaviorSubject } from "rxjs";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { SecureNoteType } from "@bitwarden/common/vault/enums/secure-note-type.enum";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { SecureNoteView } from "@bitwarden/common/vault/models/view/secure-note.view";
import { genericPasswordNotes } from "@bitwarden/common/vault/utils/generic-password";

import { VaultPopupItemsService } from "../../../services/vault-popup-items.service";
import { VaultTypeBrowseService } from "../../../services/vault-type-browse.service";

import { VaultTypeChipsComponent } from "./vault-type-chips.component";

const labels: Record<string, string> = {
  all: "全部",
  typeLogin: "登录",
  typeGenericPassword: "通用密码",
  typeCard: "支付卡",
  type: "类型",
};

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

describe("VaultTypeChipsComponent", () => {
  let fixture: ComponentFixture<VaultTypeChipsComponent>;
  const ciphers$ = new BehaviorSubject<CipherView[]>([]);
  let browse: VaultTypeBrowseService;

  beforeEach(async () => {
    localStorage.removeItem("zhVaultTypeFilter");
    ciphers$.next([]);

    await TestBed.configureTestingModule({
      imports: [VaultTypeChipsComponent],
      providers: [
        VaultTypeBrowseService,
        {
          provide: VaultPopupItemsService,
          useValue: { activeCiphers$: ciphers$ },
        },
        {
          provide: I18nService,
          useValue: { t: (key: string) => labels[key] ?? key },
        },
      ],
    }).compileComponents();

    browse = TestBed.inject(VaultTypeBrowseService);
    fixture = TestBed.createComponent(VaultTypeChipsComponent);
    fixture.detectChanges();
  });

  function chipText(): string[] {
    return fixture.debugElement.queryAll(By.css("[data-zh-type-chip]")).map((chip) =>
      Array.from((chip.nativeElement as HTMLElement).querySelectorAll("span"))
        .map((span) => span.textContent?.trim())
        .join(" "),
    );
  }

  it("hides the row when the vault has only logins", () => {
    ciphers$.next([cipher(CipherType.Login), cipher(CipherType.Login)]);
    fixture.detectChanges();

    expect(chipText()).toEqual([]);
    expect(browse.applied()).toBeNull();
  });

  it("shows 全部 plus every non-empty type, including a generic password", () => {
    ciphers$.next([
      cipher(CipherType.Login),
      cipher(CipherType.Login),
      cipher(CipherType.SecureNote, genericPasswordNotes("gate", null)),
      cipher(CipherType.Card),
    ]);
    fixture.detectChanges();

    expect(chipText()).toEqual(["全部 4", "登录 2", "通用密码 1", "支付卡 1"]);
    expect(browse.applied()).toBeNull();
  });

  it("filters the list in place and remembers the chip on this device", () => {
    ciphers$.next([
      cipher(CipherType.Login),
      cipher(CipherType.SecureNote, genericPasswordNotes("gate", null)),
    ]);
    fixture.detectChanges();

    const generic = fixture.debugElement
      .queryAll(By.css("[data-zh-type-chip]"))
      .find((chip) => chip.nativeElement.getAttribute("data-type") === "generic");
    generic?.nativeElement.click();
    fixture.detectChanges();

    expect(browse.applied()).toBe("generic");
    expect(localStorage.getItem("zhVaultTypeFilter")).toBe("generic");
    expect(
      fixture.debugElement
        .query(By.css('[data-type="generic"]'))
        .nativeElement.hasAttribute("data-active"),
    ).toBe(true);
  });
});
