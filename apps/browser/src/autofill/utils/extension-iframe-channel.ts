/**
 * Sends messages into an extension iframe only after that frame has finished
 * loading a document that is not the host page, and that document has announced
 * ready. Until both have happened, messages wait. A frame that is removed, or
 * that is still the host page (about:blank, a CSP error page, or a navigation
 * back to the site), is never posted to. postMessage is caught so a mismatched
 * origin cannot surface as an uncaught error.
 */
export class ExtensionIframeChannel {
  private iframe: HTMLIFrameElement | null = null;
  private loaded = false;
  private ready = false;
  private gaveUp = false;
  private handshakeFresh = false;
  private targetOrigin: string | null = null;
  private handshakeOrigin: string | null = null;
  private queue: unknown[] = [];
  private listener: ((event: MessageEvent) => void) | null = null;
  private loadListener: (() => void) | null = null;
  private blockedTimer: ReturnType<typeof setTimeout> | null = null;
  private loggedBlocked = false;
  private loadedHref: string | null = null;
  private acceptOrigin: (origin: string) => boolean = () => false;
  private isReadyMessage: (data: unknown) => boolean = () => false;

  listen(
    iframe: HTMLIFrameElement,
    acceptOrigin: (origin: string) => boolean,
    isReadyMessage: (data: unknown) => boolean,
  ): void {
    this.close();
    this.iframe = iframe;
    this.acceptOrigin = acceptOrigin;
    this.isReadyMessage = isReadyMessage;
    this.listener = (event: MessageEvent) => this.onMessage(event);
    this.loadListener = () => this.onFrameLoad();
    globalThis.addEventListener("message", this.listener);
    iframe.addEventListener("load", this.loadListener);
    // The load event may already have run if the listener was attached late.
    // A document that is still the host page does not count.
    if (iframe.src && !this.frameIsStillHostPage()) {
      this.loaded = true;
    }
  }

  send(message: unknown): void {
    const iframe = this.livingFrame();
    if (!iframe || this.gaveUp) {
      return;
    }

    if (!this.ready || !this.loaded || !this.targetOrigin || this.frameIsStillHostPage()) {
      this.queue.push(message);
      return;
    }

    this.post(iframe, message, this.targetOrigin);
  }

  close(): void {
    if (this.listener) {
      globalThis.removeEventListener("message", this.listener);
      this.listener = null;
    }
    if (this.iframe && this.loadListener) {
      this.iframe.removeEventListener("load", this.loadListener);
    }
    this.loadListener = null;
    this.clearBlockedTimer();
    this.iframe = null;
    this.loaded = false;
    this.ready = false;
    this.gaveUp = false;
    this.handshakeFresh = false;
    this.targetOrigin = null;
    this.handshakeOrigin = null;
    this.queue = [];
    this.loggedBlocked = false;
    this.loadedHref = null;
    this.acceptOrigin = () => false;
    this.isReadyMessage = () => false;
  }

  private onMessage(event: MessageEvent): void {
    const iframe = this.livingFrame();
    if (!iframe) {
      this.queue = [];
      return;
    }

    if (event.source !== iframe.contentWindow) {
      return;
    }

    if (!event.origin || event.origin === "*" || !this.acceptOrigin(event.origin)) {
      return;
    }

    if (!this.isReadyMessage(event.data)) {
      return;
    }

    // about:blank and a CSP-blocked frame keep the host origin. A message
    // that claims to be the extension page while the document is still the
    // host page is ignored.
    if (this.frameIsStillHostPage()) {
      return;
    }

    this.handshakeOrigin = event.origin;
    this.handshakeFresh = true;
    this.promote();
  }

  private onFrameLoad = () => {
    const href = this.readableHref();
    // A duplicate load event for the document we already accepted must not
    // drop the handshake. A different href is a real navigation.
    if (this.loaded && href === this.loadedHref) {
      return;
    }
    this.loadedHref = href;

    const fresh = this.handshakeFresh;
    this.ready = false;
    this.targetOrigin = null;

    if (this.frameIsStillHostPage()) {
      this.loaded = false;
      this.handshakeOrigin = null;
      this.handshakeFresh = false;
      this.scheduleBlockedLog();
      return;
    }

    this.loaded = true;
    this.gaveUp = false;
    this.clearBlockedTimer();
    if (!fresh) {
      this.handshakeOrigin = null;
      this.handshakeFresh = false;
    }
    this.promote();
  };

  private promote(): void {
    const iframe = this.livingFrame();
    if (!iframe || !this.loaded || !this.handshakeOrigin || !this.handshakeFresh) {
      return;
    }
    if (this.frameIsStillHostPage()) {
      return;
    }

    this.handshakeFresh = false;
    this.ready = true;
    this.targetOrigin = this.handshakeOrigin;
    const pending = this.queue;
    this.queue = [];
    for (const message of pending) {
      if (!this.livingFrame() || this.frameIsStillHostPage()) {
        return;
      }
      this.post(iframe, message, this.handshakeOrigin);
    }
  }

  private livingFrame(): HTMLIFrameElement | null {
    const iframe = this.iframe;
    // parentNode is cleared when the iframe itself is removed. A frame that is
    // only not-yet-inserted still has its shadow parent, so its ready message
    // is not dropped.
    if (!iframe || !iframe.contentWindow || !iframe.parentNode) {
      return null;
    }
    return iframe;
  }

  private readableHref(): string {
    try {
      return this.iframe?.contentDocument?.location?.href ?? "cross-origin";
    } catch {
      return "cross-origin";
    }
  }

  /**
   * True when the iframe's document is still the embedding page: the initial
   * about:blank, a CSP error document, or a navigation back to the site.
   * A cross-origin extension document throws on contentDocument access.
   */
  private frameIsStillHostPage(): boolean {
    const iframe = this.iframe;
    if (!iframe) {
      return true;
    }

    try {
      const doc = iframe.contentDocument;
      if (!doc) {
        return false;
      }
      const href = doc.location?.href ?? "";
      if (!href || href === "about:blank" || href === "about:srcdoc") {
        return true;
      }
      if (/^(chrome-extension|moz-extension|safari-web-extension):/.test(href)) {
        return false;
      }
      if (href === globalThis.location.href) {
        return true;
      }
      const origin = doc.location?.origin ?? "";
      const parentOrigin = globalThis.location?.origin ?? "";
      return Boolean(origin && parentOrigin && origin === parentOrigin);
    } catch {
      return false;
    }
  }

  private scheduleBlockedLog(): void {
    if (this.blockedTimer != null || this.loggedBlocked) {
      return;
    }
    this.blockedTimer = globalThis.setTimeout(() => {
      this.blockedTimer = null;
      if (this.loaded && this.ready) {
        return;
      }
      this.gaveUp = true;
      this.queue = [];
      this.noteBlocked();
    }, 1000);
  }

  private clearBlockedTimer(): void {
    if (this.blockedTimer != null) {
      globalThis.clearTimeout(this.blockedTimer);
      this.blockedTimer = null;
    }
  }

  private noteBlocked(): void {
    if (this.loggedBlocked) {
      return;
    }
    this.loggedBlocked = true;
    // eslint-disable-next-line no-console -- content script; LogService is unavailable
    console.debug(
      "Extension frame stayed on the page origin (CSP or navigation). Not posting into it.",
    );
  }

  private post(iframe: HTMLIFrameElement, message: unknown, targetOrigin: string): void {
    if (
      !iframe.parentNode ||
      !iframe.contentWindow ||
      !targetOrigin ||
      targetOrigin === "*" ||
      this.frameIsStillHostPage()
    ) {
      this.ready = false;
      this.targetOrigin = null;
      return;
    }

    try {
      // A sandboxed extension frame (the inline-menu button and list) reports
      // its message origin as the opaque origin "null". Chrome rejects that
      // string as a postMessage target origin, so the init payload never
      // arrives and the key icon stays blank. "*" still addresses only this
      // frame's window; the child checks event.source and the session token.
      const deliverableOrigin = targetOrigin === "null" ? "*" : targetOrigin;
      iframe.contentWindow.postMessage(message, deliverableOrigin);
    } catch {
      // The frame navigated or its origin no longer matches. Drop the message
      // instead of letting the DOMException reach chrome://extensions.
      this.ready = false;
      this.targetOrigin = null;
      this.noteBlocked();
    }
  }
}

export function commandIs(data: unknown, command: string): boolean {
  return (
    typeof data === "object" && data !== null && (data as { command?: unknown }).command === command
  );
}
