/**
 * Sends messages into an extension iframe only after that frame has loaded
 * its extension document and announced ready. Until then messages wait.
 * A missing or detached frame drops them. The target origin is the origin
 * from the ready message, never "*".
 */
export class ExtensionIframeChannel {
  private iframe: HTMLIFrameElement | null = null;
  private ready = false;
  private targetOrigin: string | null = null;
  private queue: unknown[] = [];
  private listener: ((event: MessageEvent) => void) | null = null;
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
    globalThis.addEventListener("message", this.listener);
  }

  send(message: unknown): void {
    const iframe = this.livingFrame();
    if (!iframe) {
      return;
    }

    if (!this.ready || !this.targetOrigin) {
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
    this.iframe = null;
    this.ready = false;
    this.targetOrigin = null;
    this.queue = [];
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

    this.ready = true;
    this.targetOrigin = event.origin;
    const pending = this.queue;
    this.queue = [];
    for (const message of pending) {
      if (!this.livingFrame()) {
        return;
      }
      this.post(iframe, message, event.origin);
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

  private post(iframe: HTMLIFrameElement, message: unknown, targetOrigin: string): void {
    if (!iframe.parentNode || !iframe.contentWindow || targetOrigin === "*") {
      return;
    }

    try {
      iframe.contentWindow.postMessage(message, targetOrigin);
    } catch {
      // The frame navigated or went away. Drop the message.
    }
  }
}

export function commandIs(data: unknown, command: string): boolean {
  return (
    typeof data === "object" && data !== null && (data as { command?: unknown }).command === command
  );
}
