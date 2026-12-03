import { TestBed } from "@angular/core/testing";
import { RouterTestingModule } from "@angular/router/testing";
import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { DialogService } from "@bitwarden/components";
import { GlobalStateProvider } from "@bitwarden/state";
import { FakeGlobalStateProvider } from "@bitwarden/state-test-utils";

import { AUTHENTICATOR_RELEASE_VERSION } from "../../../../platform/update/extension-update";
import {
  checkForExtensionUpdate,
  downloadExtensionUpdate,
  watchUpdateNotice,
} from "../../../../platform/update/extension-update-background";
import { probeHelper } from "../../../../platform/update/extension-update-host";

import { CheckUpdatePageComponent } from "./check-update-page.component";

jest.mock("../../../../platform/update/extension-update-background", () => ({
  checkForExtensionUpdate: jest.fn(),
  watchUpdateNotice: jest.fn(),
  downloadExtensionUpdate: jest.fn(),
}));

jest.mock("../../../../platform/update/extension-update-host", () => ({
  ...jest.requireActual("../../../../platform/update/extension-update-host"),
  probeHelper: jest.fn(),
}));

describe("CheckUpdatePageComponent", () => {
  const dialogService = { open: jest.fn() };

  beforeEach(() => {
    dialogService.open.mockReset();
    (checkForExtensionUpdate as jest.Mock).mockResolvedValue({
      ok: true,
      statusText: "",
      noticeVersion: null,
    });
    (watchUpdateNotice as jest.Mock).mockReturnValue(of(null));
    (probeHelper as jest.Mock).mockResolvedValue({ status: "ready", detail: "" });
    (downloadExtensionUpdate as jest.Mock).mockResolvedValue(true);
    TestBed.configureTestingModule({
      imports: [CheckUpdatePageComponent, RouterTestingModule],
      providers: [
        { provide: I18nService, useValue: { t: (key: string) => key } },
        { provide: GlobalStateProvider, useValue: new FakeGlobalStateProvider() },
        { provide: PlatformUtilsService, useValue: mock<PlatformUtilsService>() },
        { provide: DialogService, useValue: dialogService },
      ],
    });
    TestBed.overrideComponent(CheckUpdatePageComponent, {
      add: { providers: [{ provide: DialogService, useValue: dialogService }] },
    });
  });

  afterEach(() => {
    jest.resetAllMocks();
  });

  it("says this build is current and can check again", async () => {
    const fixture = TestBed.createComponent(CheckUpdatePageComponent);
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent ?? "";
    expect(text).toContain("authenticatorUpToDate");
    expect(text).toContain(AUTHENTICATOR_RELEASE_VERSION);
    expect(text).toContain("authenticatorCheckNow");

    const button = fixture.nativeElement.querySelector(
      "[data-testid=check-update-now]",
    ) as HTMLButtonElement;
    let finish: (value: unknown) => void = () => undefined;
    (checkForExtensionUpdate as jest.Mock).mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    button.click();
    fixture.detectChanges();
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.textContent).toContain("authenticatorCheckingUpdate");
    expect(checkForExtensionUpdate).toHaveBeenCalledWith({ force: true });
    finish({ ok: false, statusText: "", noticeVersion: null, notice: null, failure: "network" });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(button.getAttribute("aria-disabled")).not.toBe("true");
    const after = fixture.nativeElement.textContent ?? "";
    expect(fixture.nativeElement.querySelector("[data-testid=check-update-failed]")).not.toBeNull();
    expect(after).toContain("authenticatorUpdateFailed");
    expect(after).not.toContain("authenticatorUpToDate");
    expect(after).toContain("authenticatorRecheck");
  });

  it("shows a rate-limit error instead of claiming this build is current", async () => {
    const fixture = TestBed.createComponent(CheckUpdatePageComponent);
    fixture.detectChanges();
    (checkForExtensionUpdate as jest.Mock).mockResolvedValue({
      ok: false,
      statusText: "",
      noticeVersion: null,
      notice: null,
      failure: "rate-limit",
    });
    (
      fixture.nativeElement.querySelector("[data-testid=check-update-now]") as HTMLButtonElement
    ).click();
    await fixture.whenStable();
    fixture.detectChanges();
    const text = fixture.nativeElement.textContent ?? "";
    expect(text).toContain("authenticatorUpdateRateLimited");
    expect(text).not.toContain("authenticatorUpToDate");
  });

  it("renders the release returned by a manual check", async () => {
    const fixture = TestBed.createComponent(CheckUpdatePageComponent);
    fixture.detectChanges();
    (checkForExtensionUpdate as jest.Mock).mockResolvedValue({
      ok: true,
      statusText: "",
      noticeVersion: "1.3.14",
      failure: null,
      notice: {
        version: "1.3.14",
        notes: "检查更新按语义版本比较",
        downloadUrl: "https://example.test/chrome.zip",
        releaseUrl: "https://example.test/releases/tag/v-zh-authenticator-1.3.14",
      },
    });
    (
      fixture.nativeElement.querySelector("[data-testid=check-update-now]") as HTMLButtonElement
    ).click();
    await fixture.whenStable();
    fixture.detectChanges();
    const text = fixture.nativeElement.textContent ?? "";
    expect(text).toContain("authenticatorCurrentVersion");
    expect(text).toContain("authenticatorNewVersion");
    expect(text).toContain(AUTHENTICATOR_RELEASE_VERSION);
    expect(text).toContain("1.3.14");
    expect(text).not.toContain("authenticatorUpToDate");
    const button = fixture.nativeElement.querySelector(
      "[data-testid=check-update-install]",
    ) as HTMLButtonElement;
    button.click();
    await fixture.whenStable();
    expect(dialogService.open).toHaveBeenCalled();
  });

  it("shows the newer release and links the download to that release page", async () => {
    (watchUpdateNotice as jest.Mock).mockReturnValue(
      of({
        version: "1.4.0",
        notes: "短说明",
        downloadUrl: "https://example.test/chrome.zip",
        releaseUrl: "https://example.test/releases/tag/v-zh-authenticator-1.4.0",
      }),
    );
    const fixture = TestBed.createComponent(CheckUpdatePageComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent ?? "";
    expect(text).toContain("authenticatorCurrentVersion");
    expect(text).toContain("authenticatorNewVersion");
    expect(text).toContain(AUTHENTICATOR_RELEASE_VERSION);
    expect(text).toContain("1.4.0");
    expect(text).toContain("短说明");
    const footer = fixture.nativeElement.querySelector("popup-footer");
    const button = footer.querySelector("[data-testid=check-update-install]") as HTMLButtonElement;
    const notes = fixture.nativeElement.querySelector("[data-zh-update-notes]");
    expect(notes.textContent).toContain("短说明");
    expect(footer.querySelector("[data-testid=check-update-later]")).not.toBeNull();
    button.click();
    await fixture.whenStable();
    expect(dialogService.open).toHaveBeenCalled();
  });

  it("opens the confirm dialog instead of a download", async () => {
    (watchUpdateNotice as jest.Mock).mockReturnValue(
      of({
        version: "1.4.0",
        notes: "短说明",
        downloadUrl: "https://example.test/chrome.zip",
        releaseUrl: "https://example.test/releases/tag/v-zh-authenticator-1.4.0",
      }),
    );
    const fixture = TestBed.createComponent(CheckUpdatePageComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    (
      fixture.nativeElement.querySelector("[data-testid=check-update-install]") as HTMLButtonElement
    ).click();
    await fixture.whenStable();
    expect(dialogService.open).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        data: expect.objectContaining({ version: "1.4.0", notes: "短说明" }),
      }),
    );
  });

  it("downloads the zip when the helper is not connected and shows the manual steps", async () => {
    (probeHelper as jest.Mock).mockResolvedValue({
      status: "unreachable",
      detail: "Native host has exited.",
    });
    (watchUpdateNotice as jest.Mock).mockReturnValue(
      of({
        version: "1.4.0",
        notes: "短说明",
        downloadUrl: "https://example.test/chrome.zip",
        releaseUrl: "https://example.test/releases/tag/v-zh-authenticator-1.4.0",
      }),
    );
    const fixture = TestBed.createComponent(CheckUpdatePageComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const text = fixture.nativeElement.textContent ?? "";
    expect(text).toContain("小助手启动后立刻退出了。请重新运行安装脚本。");
    expect(text).not.toContain("Native host has exited.");
    expect(text).toContain("authenticatorUpdateHelperLater");
    expect(fixture.nativeElement.querySelector("[data-testid=check-update-install]")).toBeNull();
    (
      fixture.nativeElement.querySelector(
        "[data-testid=check-update-download]",
      ) as HTMLButtonElement
    ).click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(downloadExtensionUpdate).toHaveBeenCalledWith("https://example.test/chrome.zip");
    expect(dialogService.open).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain("authenticatorUpdateManualSteps");
  });
});
