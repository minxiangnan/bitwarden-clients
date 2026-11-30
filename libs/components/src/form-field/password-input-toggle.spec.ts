import { ChangeDetectionStrategy, Component, DebugElement } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { of } from "rxjs";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { IconButtonModule } from "../icon-button";
import { BitIconButtonComponent } from "../icon-button/icon-button.component";
import { I18nMockService } from "../utils/i18n-mock.service";

import { BitFormFieldControlDirective } from "./form-field-control.directive";
import { BitFormFieldComponent } from "./form-field.component";
import { FormFieldModule } from "./form-field.module";
import { BitPasswordInputToggleDirective } from "./password-input-toggle.directive";
import { SHOW_PASSWORDS_BY_DEFAULT } from "./password-visibility";

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: "test-form-field",
  template: `
    <form>
      <bit-form-field>
        <bit-label>Password</bit-label>
        <input bitInput type="password" />
        <button
          type="button"
          label="Toggle password visibility"
          bitIconButton
          bitSuffix
          bitPasswordInputToggle
          (toggledChange)="toggledChanges.push($event)"
        ></button>
      </bit-form-field>
    </form>
  `,
  imports: [FormFieldModule, IconButtonModule],
})
class TestFormFieldComponent {
  readonly toggledChanges: boolean[] = [];
}

describe("PasswordInputToggle", () => {
  let fixture: ComponentFixture<TestFormFieldComponent>;
  let button: BitIconButtonComponent;
  let input: BitFormFieldControlDirective;
  let toggle: DebugElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TestFormFieldComponent],
      providers: [
        {
          provide: I18nService,
          useValue: new I18nMockService({
            toggleVisibility: "Toggle visibility",
            loading: "Loading",
          }),
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(TestFormFieldComponent);
    fixture.detectChanges();

    toggle = fixture.debugElement.query(By.directive(BitPasswordInputToggleDirective));
    const buttonEl = fixture.debugElement.query(By.directive(BitIconButtonComponent));
    button = buttonEl.componentInstance;
    const formFieldEl = fixture.debugElement.query(By.directive(BitFormFieldComponent));
    const formField: BitFormFieldComponent = formFieldEl.componentInstance;
    input = formField.input();
  });

  describe("initial state", () => {
    it("has correct icon", () => {
      expect(button.icon()).toBe("bwi-eye");
    });

    it("input is type password", () => {
      expect(input.type!()).toBe("password");
    });

    it("spellcheck is disabled", () => {
      expect(input.spellcheck!()).toBe(undefined);
    });
  });

  describe("when toggled", () => {
    beforeEach(() => {
      toggle.triggerEventHandler("click");
    });

    it("emits toggledChange once", () => {
      expect(fixture.componentInstance.toggledChanges).toEqual([true]);
    });

    it("has correct icon", () => {
      expect(button.icon()).toBe("bwi-eye-slash");
    });

    it("input is type text", () => {
      expect(input.type!()).toBe("text");
    });

    it("spellcheck is disabled", () => {
      expect(input.spellcheck!()).toBe(false);
    });
  });

  describe("when toggled twice", () => {
    beforeEach(() => {
      toggle.triggerEventHandler("click");
      toggle.triggerEventHandler("click");
    });

    it("has correct icon", () => {
      expect(button.icon()).toBe("bwi-eye");
    });

    it("input is type password", () => {
      expect(input.type!()).toBe("password");
    });

    it("spellcheck is disabled", () => {
      expect(input.spellcheck!()).toBe(undefined);
    });
  });
});

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: "test-visible-password",
  template: `
    <bit-form-field>
      <bit-label>Password</bit-label>
      <input bitInput type="password" />
      <button
        type="button"
        label="Toggle password visibility"
        bitIconButton
        bitSuffix
        bitPasswordInputToggle
        [revealWithVaultSetting]="true"
      ></button>
    </bit-form-field>
  `,
  imports: [FormFieldModule, IconButtonModule],
})
class VisiblePasswordFieldComponent {}

describe("PasswordInputToggle with the vault default", () => {
  async function setup(show: boolean) {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [VisiblePasswordFieldComponent],
      providers: [
        { provide: SHOW_PASSWORDS_BY_DEFAULT, useValue: of(show) },
        {
          provide: I18nService,
          useValue: new I18nMockService({
            toggleVisibility: "Toggle visibility",
            loading: "Loading",
          }),
        },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(VisiblePasswordFieldComponent);
    fixture.detectChanges();
    const formField: BitFormFieldComponent = fixture.debugElement.query(
      By.directive(BitFormFieldComponent),
    ).componentInstance;
    const button: BitIconButtonComponent = fixture.debugElement.query(
      By.directive(BitIconButtonComponent),
    ).componentInstance;
    return { fixture, input: formField.input(), button };
  }

  it("starts as text when the preference is on, and the eye can hide it", async () => {
    const { fixture, input, button } = await setup(true);
    expect(input.type!()).toBe("text");
    expect(button.icon()).toBe("bwi-eye-slash");

    fixture.debugElement
      .query(By.directive(BitPasswordInputToggleDirective))
      .triggerEventHandler("click");
    fixture.detectChanges();

    expect(input.type!()).toBe("password");
    expect(button.icon()).toBe("bwi-eye");
  });

  it("stays masked when the preference is off", async () => {
    const { input, button } = await setup(false);
    expect(input.type!()).toBe("password");
    expect(button.icon()).toBe("bwi-eye");
  });
});
