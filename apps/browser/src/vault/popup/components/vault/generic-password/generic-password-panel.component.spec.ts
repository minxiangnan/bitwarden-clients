import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PasswordRepromptService } from "@bitwarden/vault";

import { GenericPasswordPanelComponent } from "./generic-password-panel.component";

describe("GenericPasswordPanelComponent", () => {
  let fixture: ComponentFixture<GenericPasswordPanelComponent>;
  const passwordRepromptService = mock<PasswordRepromptService>();
  const writeText = jest.fn().mockResolvedValue(undefined);

  beforeEach(async () => {
    writeText.mockClear();
    Object.assign(navigator, { clipboard: { writeText } });
    passwordRepromptService.showPasswordPrompt.mockReset();
    passwordRepromptService.showPasswordPrompt.mockResolvedValue(true);

    await TestBed.configureTestingModule({
      imports: [GenericPasswordPanelComponent],
      providers: [
        { provide: PasswordRepromptService, useValue: passwordRepromptService },
        { provide: I18nService, useValue: { t: (key: string) => key } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(GenericPasswordPanelComponent);
    fixture.componentRef.setInput("initialName", "Gate");
    fixture.componentRef.setInput("initialContent", "1234");
    fixture.detectChanges();
  });

  it("saves the master password re-prompt checkbox", () => {
    expect(fixture.componentInstance.snapshot().reprompt).toBe(false);

    fixture.componentRef.setInput("initialReprompt", true);
    fixture.detectChanges();

    expect(fixture.componentInstance.snapshot().reprompt).toBe(true);
  });

  it("asks before revealing or copying when re-prompt is on", async () => {
    fixture.componentRef.setInput("repromptRequired", true);
    fixture.detectChanges();
    passwordRepromptService.showPasswordPrompt.mockResolvedValue(false);

    await fixture.componentInstance["toggleRevealed"]();
    await fixture.componentInstance["copy"]();

    expect(passwordRepromptService.showPasswordPrompt).toHaveBeenCalledTimes(2);
    expect(fixture.componentInstance["revealed"]()).toBe(false);
    expect(navigator.clipboard.writeText).not.toHaveBeenCalled();
  });

  it("reveals and copies without asking when re-prompt is off", async () => {
    await fixture.componentInstance["toggleRevealed"]();
    await fixture.componentInstance["copy"]();

    expect(passwordRepromptService.showPasswordPrompt).not.toHaveBeenCalled();
    expect(fixture.componentInstance["revealed"]()).toBe(true);
    expect(writeText).toHaveBeenCalledWith("1234");
  });
});
