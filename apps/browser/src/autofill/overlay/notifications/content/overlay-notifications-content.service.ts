import { EVENTS } from "@bitwarden/common/autofill/constants";

import { BrowserApi } from "../../../../platform/browser/browser-api";
import {
  NotificationBarIframeInitData,
  NotificationType,
  NotificationTypes,
} from "../../../notification/abstractions/notification-bar";
import { sendExtensionMessage, setElementStyles } from "../../../utils";
import { ExtensionIframeChannel, commandIs } from "../../../utils/extension-iframe-channel";
import {
  NotificationsExtensionMessage,
  OverlayNotificationsContentService as OverlayNotificationsContentServiceInterface,
  OverlayNotificationsExtensionMessageHandlers,
} from "../abstractions/overlay-notifications-content.service";

export class OverlayNotificationsContentService implements OverlayNotificationsContentServiceInterface {
  private notificationBarRootElement: HTMLElement | null = null;
  private notificationBarElement: HTMLElement | null = null;
  private notificationBarIframeElement: HTMLIFrameElement | null = null;
  private notificationBarShadowRoot: ShadowRoot | null = null;
  private currentNotificationBarType: NotificationType | null = null;
  private showAnimations: boolean = true;
  private readonly extensionOrigin: string;
  private readonly notificationBarChannel = new ExtensionIframeChannel();
  private pendingNotificationBarUrl: string | null = null;
  private notificationBarContainerStyles: Partial<CSSStyleDeclaration> = {
    height: "400px",
    width: "430px",
    maxWidth: "calc(100% - 20px)",
    minHeight: "initial",
    top: "10px",
    right: "0px",
    padding: "0",
    position: "fixed",
    zIndex: "2147483647",
    visibility: "visible",
    borderRadius: "4px",
    border: "none",
    backgroundColor: "transparent",
    overflow: "hidden",
    transition: "box-shadow 0.15s ease",
    transitionDelay: "0.15s",
  };

  private notificationBarIframeElementStyles: Partial<CSSStyleDeclaration> = {
    width: "100%",
    height: "100%",
    border: "0",
    display: "block",
    position: "relative",
    transition: "transform 0.15s ease-out, opacity 0.15s ease",
    borderRadius: "4px",
    colorScheme: "auto",
  };

  private readonly extensionMessageHandlers: OverlayNotificationsExtensionMessageHandlers = {
    openNotificationBar: ({ message }) => this.handleOpenNotificationBarMessage(message),
    closeNotificationBar: ({ message }) => this.handleCloseNotificationBarMessage(message),
    adjustNotificationBar: ({ message }) => this.handleAdjustNotificationBarHeightMessage(message),
    saveCipherAttemptCompleted: ({ message }) =>
      this.handleSaveCipherAttemptCompletedMessage(message),
  };

  constructor() {
    this.extensionOrigin = BrowserApi.getRuntimeURL("")?.slice(0, -1);
    void sendExtensionMessage("checkNotificationQueue");
  }

  /**
   * Returns the message handlers for the content script.
   */
  get messageHandlers() {
    return this.extensionMessageHandlers;
  }

  /**
   * Opens the notification bar with the provided init data. Will trigger a closure
   * of the notification bar if the type of the notification bar changes.
   *
   * @param message - The message containing the initialization data for the notification bar.
   */
  private async handleOpenNotificationBarMessage(message: NotificationsExtensionMessage) {
    if (!message.data) {
      return;
    }
    const { type, typeData, params, isConfirmation, confirmationData } = message.data;

    if (!typeData) {
      return;
    }

    if (this.currentNotificationBarType && type !== this.currentNotificationBarType) {
      this.closeNotificationBar();
    }

    const initData: NotificationBarIframeInitData = {
      type: type as NotificationType,
      isVaultLocked: typeData.isVaultLocked,
      theme: typeData.theme,
      removeIndividualVault: typeData.removeIndividualVault,
      importType: typeData.importType,
      launchTimestamp: typeData.launchTimestamp,
      showAnimations: typeData.showAnimations,
      params,
      isConfirmation,
      confirmationData,
    };

    if (globalThis.document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => this.openNotificationBar(initData));
      return;
    }

    this.openNotificationBar(initData);
  }

  /**
   * Closes the notification bar. If the message contains a flag to fade out the notification,
   * the notification bar will fade out before being removed from the DOM.
   *
   * @param message - The message containing the data for closing the notification bar.
   */
  private handleCloseNotificationBarMessage(message: NotificationsExtensionMessage) {
    const closedByUser =
      typeof message.data?.closedByUser === "boolean" ? message.data.closedByUser : true;

    // FIXME (PM-33879): `fadeOutNotification` is hardcoded to true;
    // we should remove it in favor of `showAnimations`
    if (message.data?.fadeOutNotification && this.showAnimations) {
      if (this.notificationBarIframeElement) {
        setElementStyles(this.notificationBarIframeElement, { opacity: "0" }, true);
      }
      globalThis.setTimeout(() => this.closeNotificationBar(closedByUser), 150);
      return;
    }

    this.closeNotificationBar(closedByUser);
  }

  /**
   * Adjusts the height of the notification bar.
   *
   * @param message - The message containing the height of the notification bar.
   */
  private handleAdjustNotificationBarHeightMessage(message: NotificationsExtensionMessage) {
    if (this.notificationBarElement && message.data?.height) {
      this.notificationBarElement.style.height = `${message.data.height}px`;
    }
  }

  /**
   * Handles the message for when a save cipher attempt has completed. This triggers an update
   * to the presentation of the notification bar, facilitating a visual indication of the save
   * attempt's success or failure.
   *
   * @param message
   * @private
   */
  private handleSaveCipherAttemptCompletedMessage(message: NotificationsExtensionMessage) {
    // destructure error out of data
    const { error, ...otherData } = message?.data || {};

    this.sendMessageToNotificationBarIframe({
      command: "saveCipherAttemptCompleted",
      data: Object.keys(otherData).length ? otherData : undefined,
      error,
    });
  }

  /**
   * Opens the notification bar with the given initialization data.
   *
   * @param initData
   * @private
   */
  private openNotificationBar(initData: NotificationBarIframeInitData) {
    this.showAnimations = initData.showAnimations ?? true;
    if (!this.notificationBarRootElement && !this.notificationBarIframeElement) {
      this.createNotificationBarIframeElement(initData);
      this.createNotificationBarElement();
      this.attachNotificationBar();
      this.listenForNotificationBarReady(initData);
      return;
    }
    this.attachNotificationBar();
    this.currentNotificationBarType = initData.type ?? null;
    this.sendMessageToNotificationBarIframe({
      command: "initNotificationBar",
      initData,
      parentOrigin: globalThis.location.origin,
    });
  }

  /**
   * Creates the iframe element for the notification bar.
   *
   * @param initData - The initialization data for the notification bar.
   */
  private createNotificationBarIframeElement(initData: NotificationBarIframeInitData) {
    const isNotificationFresh =
      initData.launchTimestamp && Date.now() - initData.launchTimestamp < 250;

    this.currentNotificationBarType = initData.type ?? null;
    this.notificationBarIframeElement = globalThis.document.createElement("iframe");
    this.notificationBarIframeElement.id = "bwzh-notification-bar-iframe";
    const parentOrigin = globalThis.location.origin;
    const iframeUrl = new URL(BrowserApi.getRuntimeURL("notification/bar.html"));
    iframeUrl.searchParams.set("parentOrigin", parentOrigin);
    this.notificationBarIframeElement.setAttribute("credentialless", "");
    const skipAnimation = !this.showAnimations;
    setElementStyles(
      this.notificationBarIframeElement,
      {
        ...this.notificationBarIframeElementStyles,
        ...(skipAnimation ? { transition: "none" } : {}),
        transform: isNotificationFresh && !skipAnimation ? "translateX(100%)" : "translateX(0)",
        opacity: skipAnimation ? "1" : isNotificationFresh ? "1" : "0",
      },
      true,
    );
    this.notificationBarIframeElement.addEventListener(
      EVENTS.LOAD,
      this.handleNotificationBarIframeOnLoad,
    );
    this.pendingNotificationBarUrl = iframeUrl.toString();
  }

  /**
   * Handles the load event for the notification bar iframe.
   * This will animate the notification bar into view.
   */
  private handleNotificationBarIframeOnLoad = () => {
    if (this.notificationBarIframeElement) {
      setElementStyles(
        this.notificationBarIframeElement,
        { transform: "translateX(0)", opacity: "1" },
        true,
      );
    }

    this.notificationBarIframeElement?.removeEventListener(
      EVENTS.LOAD,
      this.handleNotificationBarIframeOnLoad,
    );
  };

  /**
   * Creates the container for the notification bar iframe with shadow DOM.
   */
  private createNotificationBarElement() {
    if (this.notificationBarIframeElement) {
      this.notificationBarRootElement = globalThis.document.createElement(
        "bwzh-notification-bar-root",
      );

      this.notificationBarShadowRoot = this.notificationBarRootElement.attachShadow({
        mode: "closed",
        delegatesFocus: true,
      });

      this.notificationBarElement = globalThis.document.createElement("div");
      this.notificationBarElement.id = "bwzh-notification-bar";

      const containerStyles = { ...this.notificationBarContainerStyles };
      if (!this.showAnimations) {
        delete containerStyles.transition;
        delete containerStyles.transitionDelay;
      }
      setElementStyles(this.notificationBarElement, containerStyles, true);

      this.notificationBarShadowRoot.appendChild(this.notificationBarElement);
      this.notificationBarElement.appendChild(this.notificationBarIframeElement);
    }
  }

  /**
   * Waits until the notification bar document posts its ready command from the
   * extension origin, then delivers the init message. Anything sent before that
   * stays queued. A frame that is still about:blank keeps the page origin, so
   * posting earlier throws.
   */
  private listenForNotificationBarReady(initData: NotificationBarIframeInitData) {
    const iframe = this.notificationBarIframeElement;
    if (!iframe) {
      return;
    }

    // The frame is already on <html>. Listen, then navigate, so neither the
    // load event nor the ready handshake can arrive before we are listening,
    // and nothing is posted while the document is still about:blank.
    this.notificationBarChannel.listen(
      iframe,
      (origin) => origin === this.extensionOrigin,
      (data) => commandIs(data, "initNotificationBar"),
    );
    if (this.pendingNotificationBarUrl) {
      iframe.src = this.pendingNotificationBarUrl;
      this.pendingNotificationBarUrl = null;
    }

    this.sendMessageToNotificationBarIframe({
      command: "initNotificationBar",
      initData,
      parentOrigin: globalThis.location.origin,
    });
  }

  /**
   * Keeps the bar on <html>, not <body>. A SPA that replaces document.body
   * after fetch used to delete the bar in the same turn it appeared.
   */
  private attachNotificationBar() {
    const root = this.notificationBarRootElement;
    const parent = globalThis.document.documentElement;
    if (!root || !parent || root.parentElement === parent) {
      return;
    }
    parent.appendChild(root);
  }

  /**
   * Closes the notification bar. Will trigger a removal of the notification bar
   * from the background queue if the notification bar was closed by the user.
   *
   * @param closedByUserAction - Whether the notification bar was closed by the user.
   */
  private closeNotificationBar(closedByUserAction: boolean = false) {
    this.pendingNotificationBarUrl = null;
    this.notificationBarChannel.close();
    if (!this.notificationBarRootElement && !this.notificationBarIframeElement) {
      return;
    }

    this.notificationBarIframeElement?.remove();
    this.notificationBarIframeElement = null;

    this.notificationBarElement?.remove();
    this.notificationBarElement = null;
    this.notificationBarShadowRoot = null;

    this.notificationBarRootElement?.remove();
    this.notificationBarRootElement = null;

    const removableNotificationTypes = new Set([
      NotificationTypes.Add,
      NotificationTypes.Change,
      NotificationTypes.AtRiskPassword,
    ] as NotificationType[]);

    if (
      closedByUserAction &&
      this.currentNotificationBarType &&
      removableNotificationTypes.has(this.currentNotificationBarType)
    ) {
      void sendExtensionMessage("bgRemoveTabFromNotificationQueue");
    }

    this.currentNotificationBarType = null;
  }

  /**
   * Sends a message to the notification bar iframe.
   *
   * @param message - The message to send to the notification bar iframe.
   */
  private sendMessageToNotificationBarIframe(message: Record<string, any>) {
    this.notificationBarChannel.send(message);
  }

  /**
   * Destroys the notification bar.
   */
  destroy() {
    this.closeNotificationBar(true);
  }
}
