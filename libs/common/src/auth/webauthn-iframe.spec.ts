import { WebAuthnIFrame } from "./webauthn-iframe";

describe("WebAuthnIFrame", () => {
  function createFrame() {
    document.body.innerHTML = `<iframe id="webauthn_iframe"></iframe>`;
    const i18n = { t: (key: string) => key, translationLocale: "zh-CN" };
    const platform = { launchUri: jest.fn() };
    const frame = new WebAuthnIFrame(
      window,
      "https://vault.example",
      false,
      platform as any,
      i18n as any,
      jest.fn(),
      jest.fn(),
      jest.fn(),
    );
    frame.init({ publicKey: {} });
    const iframe = document.getElementById("webauthn_iframe") as HTMLIFrameElement;
    const postMessage = jest.fn();
    jest.spyOn(iframe.contentWindow as Window, "postMessage").mockImplementation(postMessage);
    return { frame, iframe, postMessage };
  }

  it("holds start until the connector loads, then posts to the vault origin", () => {
    const { frame, iframe, postMessage } = createFrame();

    frame.start();

    expect(postMessage).not.toHaveBeenCalled();

    iframe.dispatchEvent(new Event("load"));

    expect(postMessage).toHaveBeenCalledWith("start", "https://vault.example");
    expect(postMessage).not.toHaveBeenCalledWith("start", "*");
  });

  it("does not treat the initial about:blank document as ready", () => {
    const { frame, postMessage } = createFrame();
    const blank = document.createElement("iframe");
    document.body.appendChild(blank);
    frame["iframe"] = blank;
    frame["frameReady"] = false;
    frame["pendingMessages"] = ["start"];

    frame["handleFrameLoad"]();

    expect(frame["frameReady"]).toBe(false);
    expect(postMessage).not.toHaveBeenCalled();
  });

  it("drops a message when the connector frame has been removed", () => {
    const { frame, iframe, postMessage } = createFrame();
    iframe.dispatchEvent(new Event("load"));
    postMessage.mockClear();
    iframe.remove();

    frame.start();

    expect(postMessage).not.toHaveBeenCalled();
  });

  it("swallows an origin mismatch from a connector that navigated away", () => {
    const { frame, iframe, postMessage } = createFrame();
    iframe.dispatchEvent(new Event("load"));
    postMessage.mockImplementation(() => {
      throw new DOMException(
        "The target origin provided does not match the recipient window's origin.",
        "SecurityError",
      );
    });

    expect(() => frame.stop()).not.toThrow();
  });
});
