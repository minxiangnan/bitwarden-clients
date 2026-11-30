import { ExtensionIframeChannel, commandIs } from "./extension-iframe-channel";

describe("ExtensionIframeChannel", () => {
  const extensionOrigin = "chrome-extension://pchdkkpmcahbbojjppmjjcfnnpdlajak";
  let iframe: HTMLIFrameElement;
  let channel: ExtensionIframeChannel;
  let postMessage: jest.Mock;

  beforeEach(() => {
    document.body.innerHTML = "";
    iframe = document.createElement("iframe");
    document.body.appendChild(iframe);
    postMessage = jest.fn();
    Object.defineProperty(iframe, "contentWindow", {
      configurable: true,
      value: { postMessage },
    });
    iframe.src = `${extensionOrigin}/notification/bar.html`;
    channel = new ExtensionIframeChannel();
    channel.listen(
      iframe,
      (origin) => origin === extensionOrigin,
      (data) => commandIs(data, "ready"),
    );
  });

  afterEach(() => {
    channel.close();
  });

  function ready(origin = extensionOrigin) {
    globalThis.dispatchEvent(
      new MessageEvent("message", {
        data: { command: "ready" },
        origin,
        source: iframe.contentWindow,
      }),
    );
  }

  it("queues messages until the iframe announces ready from the extension origin", () => {
    channel.send({ command: "init" });
    channel.send({ command: "later" });

    expect(postMessage).not.toHaveBeenCalled();

    ready();

    expect(postMessage).toHaveBeenNthCalledWith(1, { command: "init" }, extensionOrigin);
    expect(postMessage).toHaveBeenNthCalledWith(2, { command: "later" }, extensionOrigin);
    expect(postMessage).not.toHaveBeenCalledWith(expect.anything(), "*");
  });

  it("ignores a ready message whose origin is the host page", () => {
    channel.send({ command: "init" });

    ready("https://github.com");

    expect(postMessage).not.toHaveBeenCalled();

    ready();

    expect(postMessage).toHaveBeenCalledWith({ command: "init" }, extensionOrigin);
  });

  it("ignores a ready message from a different window", () => {
    channel.send({ command: "init" });

    globalThis.dispatchEvent(
      new MessageEvent("message", {
        data: { command: "ready" },
        origin: extensionOrigin,
        source: window,
      }),
    );

    expect(postMessage).not.toHaveBeenCalled();
  });

  it("delivers to a sandboxed frame whose message origin is the opaque null origin", () => {
    channel.close();
    channel = new ExtensionIframeChannel();
    channel.listen(
      iframe,
      (origin) => origin === "null" || origin === extensionOrigin,
      (data) => commandIs(data, "ready"),
    );
    channel.send({ command: "init" });

    ready("null");

    expect(postMessage).toHaveBeenCalledWith({ command: "init" }, "*");
  });

  it("sends immediately after the handshake and still refuses a wildcard origin", () => {
    ready();
    channel.send({ command: "update" });

    expect(postMessage).toHaveBeenCalledTimes(1);
    expect(postMessage).toHaveBeenCalledWith({ command: "update" }, extensionOrigin);
  });

  it("drops queued and later messages when the iframe is removed", () => {
    channel.send({ command: "init" });
    iframe.remove();

    ready();
    channel.send({ command: "update" });

    expect(postMessage).not.toHaveBeenCalled();
  });

  it("drops a message when postMessage rejects the current origin", () => {
    ready();
    postMessage.mockImplementation(() => {
      throw new DOMException(
        "The target origin provided does not match the recipient window's origin.",
        "SecurityError",
      );
    });

    expect(() => channel.send({ command: "update" })).not.toThrow();
  });

  it("drops messages after the channel is closed", () => {
    ready();
    channel.close();
    channel.send({ command: "update" });

    expect(postMessage).not.toHaveBeenCalled();
  });

  it("does not post while the frame is still about:blank, then posts after load and the handshake", () => {
    channel.close();
    let blank = true;
    Object.defineProperty(iframe, "contentDocument", {
      configurable: true,
      get: () => {
        if (blank) {
          return { location: { href: "about:blank", origin: "https://github.com" } };
        }
        return {
          location: {
            href: `${extensionOrigin}/notification/bar.html`,
            origin: extensionOrigin,
          },
        };
      },
    });
    iframe.src = `${extensionOrigin}/notification/bar.html`;
    channel.listen(
      iframe,
      (origin) => origin === extensionOrigin,
      (data) => commandIs(data, "ready"),
    );
    channel.send({ command: "init" });
    ready();
    iframe.dispatchEvent(new Event("load"));
    expect(postMessage).not.toHaveBeenCalled();

    blank = false;
    ready();
    expect(postMessage).not.toHaveBeenCalled();
    iframe.dispatchEvent(new Event("load"));

    expect(postMessage).toHaveBeenCalledWith({ command: "init" }, extensionOrigin);
  });

  it("posts when the load event happens before the handshake", () => {
    channel.close();
    Object.defineProperty(iframe, "contentDocument", {
      configurable: true,
      get: () => {
        throw new DOMException("Blocked a frame with origin from accessing a cross-origin frame.");
      },
    });
    iframe.src = `${extensionOrigin}/notification/bar.html`;
    channel.listen(
      iframe,
      (origin) => origin === extensionOrigin,
      (data) => commandIs(data, "ready"),
    );
    channel.send({ command: "init" });
    iframe.dispatchEvent(new Event("load"));
    expect(postMessage).not.toHaveBeenCalled();

    ready();

    expect(postMessage).toHaveBeenCalledWith({ command: "init" }, extensionOrigin);
  });

  it("stops posting if the frame navigates back to the host page", () => {
    ready();
    postMessage.mockClear();
    Object.defineProperty(iframe, "contentDocument", {
      configurable: true,
      get: () => ({
        location: { href: "https://github.com/settings/keys", origin: "https://github.com" },
      }),
    });
    iframe.dispatchEvent(new Event("load"));
    channel.send({ command: "update" });

    expect(postMessage).not.toHaveBeenCalled();
  });

  it("logs and gives up when a CSP-blocked frame never leaves the host page", () => {
    jest.useFakeTimers();
    channel.close();
    Object.defineProperty(iframe, "contentDocument", {
      configurable: true,
      get: () => ({ location: { href: "about:blank", origin: "https://github.com" } }),
    });
    const debug = jest.spyOn(console, "debug").mockImplementation(() => undefined);
    iframe.src = `${extensionOrigin}/notification/bar.html`;
    channel.listen(
      iframe,
      (origin) => origin === extensionOrigin,
      (data) => commandIs(data, "ready"),
    );
    channel.send({ command: "init" });
    iframe.dispatchEvent(new Event("load"));
    jest.advanceTimersByTime(1000);

    expect(postMessage).not.toHaveBeenCalled();
    expect(debug).toHaveBeenCalled();
    channel.send({ command: "later" });
    ready();
    expect(postMessage).not.toHaveBeenCalled();
    debug.mockRestore();
    jest.useRealTimers();
  });
});
