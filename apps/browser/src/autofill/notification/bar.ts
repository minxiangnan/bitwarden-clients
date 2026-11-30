import { html, render } from "lit";

import { Theme, ThemeTypes } from "@bitwarden/common/platform/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import type { FolderView } from "@bitwarden/common/vault/models/view/folder.view";

import { sendRuntimeMessage } from "../../platform/browser/runtime-channel";
import { NotificationCipherData } from "../content/components/cipher/types";
import { CollectionView, I18n, OrgView } from "../content/components/common-types";
import { themes } from "../content/components/constants/styles";
import { AtRiskNotification } from "../content/components/notification/at-risk-password/container";
import { NotificationConfirmationContainer } from "../content/components/notification/confirmation/container";
import { NotificationContainer } from "../content/components/notification/container";
import { selectedCipher as selectedCipherSignal } from "../content/components/signals/selected-cipher";
import { selectedFolder as selectedFolderSignal } from "../content/components/signals/selected-folder";
import { selectedVault as selectedVaultSignal } from "../content/components/signals/selected-vault";

import {
  NotificationBarWindowMessageHandlers,
  NotificationBarWindowMessage,
  NotificationBarIframeInitData,
  NotificationType,
  NotificationTypes,
} from "./abstractions/notification-bar";
import { confirmNeverSave, neverSaveHost } from "./never-save-confirm";
import { isAtRiskPasswordNotification } from "./utils";

let notificationBarIframeInitData: NotificationBarIframeInitData = {};
let windowMessageOrigin: string;

const urlParams = new URLSearchParams(globalThis.location.search);
const trustedParentOrigin = urlParams.get("parentOrigin");

if (trustedParentOrigin) {
  windowMessageOrigin = trustedParentOrigin;
}

const notificationBarWindowMessageHandlers: NotificationBarWindowMessageHandlers = {
  initNotificationBar: ({ message }) => initNotificationBar(message),
  saveCipherAttemptCompleted: ({ message }) => handleSaveCipherConfirmation(message),
};

globalThis.addEventListener("load", load);

function load() {
  setupWindowMessageListener();
  postMessageToParent({ command: "initNotificationBar" });
}

function getI18n() {
  return {
    appName: chrome.i18n.getMessage("appName"),
    atRiskPassword: chrome.i18n.getMessage("atRiskPassword"),
    changePassword: chrome.i18n.getMessage("changePassword"),
    close: chrome.i18n.getMessage("close"),
    collection: chrome.i18n.getMessage("collection"),
    folder: chrome.i18n.getMessage("folder"),
    loginSaveConfirmation: chrome.i18n.getMessage("loginSaveConfirmation"),
    loginSaveSuccess: chrome.i18n.getMessage("loginSaveSuccess"),
    loginUpdatedConfirmation: chrome.i18n.getMessage("loginUpdatedConfirmation"),
    loginUpdateSuccess: chrome.i18n.getMessage("loginUpdateSuccess"),
    loginUpdateTaskSuccess: chrome.i18n.getMessage("loginUpdateTaskSuccess"),
    loginUpdateTaskSuccessAdditional: chrome.i18n.getMessage("loginUpdateTaskSuccessAdditional"),
    myVault: chrome.i18n.getMessage("myVault"),
    never: chrome.i18n.getMessage("never"),
    neverForWebsite: chrome.i18n.getMessage("neverForWebsite"),
    newItem: chrome.i18n.getMessage("newItem"),
    nextSecurityTaskAction: chrome.i18n.getMessage("nextSecurityTaskAction"),
    notificationAddDesc: chrome.i18n.getMessage("notificationAddDesc"),
    notificationAddSave: chrome.i18n.getMessage("notificationAddSave"),
    notificationChangeDesc: chrome.i18n.getMessage("notificationChangeDesc"),
    notificationEdit: chrome.i18n.getMessage("edit"),
    notificationEditTooltip: chrome.i18n.getMessage("notificationEditTooltip"),
    notificationLoginSaveConfirmation: chrome.i18n.getMessage("notificationLoginSaveConfirmation"),
    notificationLoginUpdatedConfirmation: chrome.i18n.getMessage(
      "notificationLoginUpdatedConfirmation",
    ),
    notificationUnlock: chrome.i18n.getMessage("notificationUnlock"),
    notificationUnlockDesc: chrome.i18n.getMessage("notificationUnlockDesc"),
    notificationUpdate: chrome.i18n.getMessage("notificationChangeSave"),
    notificationViewAria: chrome.i18n.getMessage("notificationViewAria"),
    saveAction: chrome.i18n.getMessage("notificationAddSave"),
    saveAsNewLoginAction: chrome.i18n.getMessage("saveAsNewLoginAction"),
    saveFailure: chrome.i18n.getMessage("saveFailure"),
    saveFailureDetails: chrome.i18n.getMessage("saveFailureDetails"),
    untrustedCertificate: chrome.i18n.getMessage("untrustedCertificate"),
    saveLogin: chrome.i18n.getMessage("saveLogin"),
    typeLogin: chrome.i18n.getMessage("typeLogin"),
    unlockToSave: chrome.i18n.getMessage("unlockToSave"),
    updateLogin: chrome.i18n.getMessage("updateLogin"),
    updateLoginAction: chrome.i18n.getMessage("updateLoginAction"),
    vault: chrome.i18n.getMessage("vault"),
    view: chrome.i18n.getMessage("view"),
  };
}

/**
 * Returns the localized header message for the notification bar based on the notification type.
 *
 * @returns The localized header message string, or undefined if the type is not recognized.
 */
export function getNotificationHeaderMessage(i18n: I18n, type?: NotificationType) {
  return type
    ? {
        [NotificationTypes.Add]: i18n.saveLogin,
        [NotificationTypes.Change]: i18n.updateLogin,
        [NotificationTypes.Unlock]: i18n.unlockToSave,
        [NotificationTypes.AtRiskPassword]: i18n.atRiskPassword,
      }[type]
    : undefined;
}

/**
 * Returns the localized header message for the confirmation message bar based on the notification type.
 *
 * @returns The localized header message string, or undefined if the type is not recognized.
 */
export function getConfirmationHeaderMessage(i18n: I18n, type?: NotificationType, error?: string) {
  if (error) {
    return i18n.saveFailure;
  }

  return type
    ? {
        [NotificationTypes.Add]: i18n.loginSaveSuccess,
        [NotificationTypes.Change]: i18n.loginUpdateSuccess,
        [NotificationTypes.Unlock]: "",
        [NotificationTypes.AtRiskPassword]: "",
      }[type]
    : undefined;
}

/**
 * Appends the header message to the document title.
 * If the header message is already present, it avoids duplication.
 */
export function appendHeaderMessageToTitle(headerMessage?: string) {
  if (!headerMessage) {
    return;
  }
  const baseTitle = document.title.split(" - ")[0];
  document.title = `${baseTitle} - ${headerMessage}`;
}

/**
 * Determines the effective notification type to use based on initialization data.
 *
 * If the vault is locked, the notification type will be set to `Unlock`.
 * Otherwise, the type provided in the init data is returned.
 *
 * @returns The resolved `NotificationType` to be used for rendering logic.
 */
function resolveNotificationType(initData: NotificationBarIframeInitData): NotificationType {
  if (initData.isVaultLocked) {
    return NotificationTypes.Unlock;
  }

  return initData.type as NotificationType;
}

/**
 * Returns the appropriate test ID based on the resolved notification type.
 *
 * @param type - The resolved NotificationType.
 * @param isConfirmation - Optional flag for confirmation vs. notification container.
 */
export function getNotificationTestId(
  notificationType: NotificationType,
  isConfirmation = false,
): string {
  if (isConfirmation) {
    return "confirmation-notification-bar";
  }

  return {
    [NotificationTypes.Unlock]: "unlock-notification-bar",
    [NotificationTypes.Add]: "save-notification-bar",
    [NotificationTypes.Change]: "update-notification-bar",
    [NotificationTypes.AtRiskPassword]: "at-risk-notification-bar",
  }[notificationType];
}

async function initNotificationBar(message: NotificationBarWindowMessage) {
  const { initData } = message;
  if (!initData) {
    return;
  }

  notificationBarIframeInitData = initData;

  if (initData.isConfirmation) {
    return handleSaveCipherConfirmation({
      command: "saveCipherAttemptCompleted",
      data: initData.confirmationData,
    });
  }

  const {
    isVaultLocked,
    removeIndividualVault: personalVaultDisallowed,
    theme,
  } = notificationBarIframeInitData;
  const i18n = getI18n();
  const resolvedTheme = getResolvedTheme(theme ?? ThemeTypes.Light);

  const notificationType = resolveNotificationType(notificationBarIframeInitData);
  const headerMessage = getNotificationHeaderMessage(i18n, notificationType);
  const notificationTestId = getNotificationTestId(notificationType);
  appendHeaderMessageToTitle(headerMessage);

  if (isVaultLocked) {
    const notificationConfig = {
      ...notificationBarIframeInitData,
      headerMessage,
      type: notificationType,
      notificationTestId,
      theme: resolvedTheme,
      personalVaultIsAllowed: !personalVaultDisallowed,
      handleCloseNotification,
      handleNeverAction,
      handleEditOrUpdateAction,
      i18n,
    };

    const handleSaveAction = () => {
      // cipher ID is null while vault is locked.
      sendSaveCipherMessage(null, true);

      render(
        NotificationContainer({
          ...notificationConfig,
          handleSaveAction: () => {},
          isLoading: true,
        }),
        document.body,
      );
    };

    const UnlockNotification = NotificationContainer({ ...notificationConfig, handleSaveAction });

    return render(UnlockNotification, document.body);
  }

  // Handle AtRiskPasswordNotification render
  if (isAtRiskPasswordNotification(notificationBarIframeInitData)) {
    return render(
      AtRiskNotification({
        ...notificationBarIframeInitData,
        type: notificationBarIframeInitData.type,
        theme: resolvedTheme,
        i18n,
        notificationTestId,
        params: notificationBarIframeInitData.params,
        handleCloseNotification,
        handleChangePasswordClick: notificationBarIframeInitData.params.hasPasswordChangeUri
          ? handleChangePasswordClick
          : undefined,
      }),
      document.body,
    );
  }

  // Default scenario: add or update password. Paint the title before the vault
  // list finishes decrypting, so the prompt is on screen while candidates load.
  const orgId = selectedVaultSignal.get();
  const notificationConfig = {
    ...notificationBarIframeInitData,
    headerMessage,
    type: notificationType,
    theme: resolvedTheme,
    notificationTestId,
    personalVaultIsAllowed: !personalVaultDisallowed,
    handleCloseNotification,
    handleNeverAction,
    handleSaveAction,
    handleEditOrUpdateAction,
    i18n,
    ciphers: notificationBarIframeInitData.ciphers ?? [],
  };
  render(NotificationContainer(notificationConfig), document.body);

  await Promise.all([
    new Promise<OrgView[]>((resolve) => sendPlatformMessage({ command: "bgGetOrgData" }, resolve)),
    new Promise<FolderView[]>((resolve) =>
      sendPlatformMessage({ command: "bgGetFolderData" }, resolve),
    ),
    new Promise<NotificationCipherData[]>((resolve) =>
      sendPlatformMessage({ command: "bgGetDecryptedCiphers" }, resolve),
    ),
    new Promise<CollectionView[]>((resolve) =>
      sendPlatformMessage({ command: "bgGetCollectionData", orgId }, resolve),
    ),
  ]).then(([organizations, folders, ciphers, collections]) => {
    notificationBarIframeInitData = {
      ...notificationBarIframeInitData,
      organizations,
      folders,
      ciphers,
      collections,
    };

    // @TODO use context to avoid prop drilling
    return render(
      NotificationContainer({
        ...notificationConfig,
        ...notificationBarIframeInitData,
        headerMessage,
        type: notificationType,
        theme: resolvedTheme,
        notificationTestId,
        i18n,
      }),
      document.body,
    );
  });

  function handleEditOrUpdateAction(e: Event) {
    e.preventDefault();
    const cipherId = selectedCipherSignal.get();
    if (notificationType !== NotificationTypes.Change || !cipherId) {
      sendSaveCipherMessage(cipherId, notificationType === NotificationTypes.Add);
      return;
    }
    const cipher = (notificationBarIframeInitData.ciphers ?? []).find(
      (item) => item.id === cipherId,
    );
    renderOverwriteConfirm(cipherId, cipher);
  }
}

function renderOverwriteConfirm(cipherId: string, cipher?: NotificationCipherData) {
  const theme = getResolvedTheme(notificationBarIframeInitData.theme ?? ThemeTypes.Light);
  const palette = themes[theme];
  const account = [cipher?.name, cipher?.login?.username].filter(Boolean).join(" · ") || "此账号";
  const message =
    chrome.i18n.getMessage("notificationUpdateConfirmBody", account) ||
    `将用新密码覆盖「${account}」的旧密码。`;
  const confirmLabel = chrome.i18n.getMessage("notificationUpdateConfirm") || "确认更新";
  const cancelLabel = chrome.i18n.getMessage("cancel") || "取消";
  const confirm = (event: Event) => {
    event.preventDefault();
    sendSaveCipherMessage(cipherId, false);
  };
  const cancel = (event: Event) => {
    event.preventDefault();
    void initNotificationBar({
      command: "initNotificationBar",
      initData: notificationBarIframeInitData,
    });
  };

  render(
    html`<div
      data-testid="update-confirm"
      style=${`box-sizing:border-box;width:400px;padding:16px;border:1px solid ${palette.secondary["300"]};border-radius:16px;background:${palette.background.DEFAULT};color:${palette.text.main};font:14px/20px Inter,sans-serif;box-shadow:-2px 4px 6px ${palette.shadow}`}
    >
      <p style="margin:0 0 16px">${message}</p>
      <div style="display:flex;justify-content:flex-end;gap:8px">
        <button
          type="button"
          style=${`min-height:36px;padding:8px 16px;border:1px solid ${palette.secondary["300"]};border-radius:999px;background:transparent;color:${palette.text.main};cursor:pointer`}
          @click=${cancel}
        >
          ${cancelLabel}
        </button>
        <button
          type="button"
          data-testid="update-confirm-accept"
          style=${`min-height:36px;padding:8px 16px;border:0;border-radius:999px;background:${palette.primary["600"]};color:${palette.text.contrast};cursor:pointer;font-weight:500`}
          @click=${confirm}
        >
          ${confirmLabel}
        </button>
      </div>
    </div>`,
    document.body,
  );
}

function handleChangePasswordClick(e: Event) {
  // Guard against any default browser action (e.g., form submission) so only
  // the background service worker message triggers navigation.
  e.preventDefault();
  sendPlatformMessage({ command: "bgOpenChangePasswordUrl" });
}

function handleCloseNotification(e: Event) {
  e.preventDefault();
  sendPlatformMessage({
    command: "bgCloseNotificationBar",
    // FIXME (PM-33879): This value should be replaced with the resolved
    // user preference and/or removed entirely
    fadeOutNotification: true,
  });
}

function handleNeverAction(e: Event) {
  e.preventDefault();
  const message = (key: string, fallback: string) => chrome.i18n.getMessage(key) || fallback;
  void confirmNeverSave({
    title: neverSaveHost(document.referrer, message("destructiveNeverTitle", "此网站")),
    body: message("destructiveNeverBody", "以后这个网站不再询问保存。已经保存的登录不会删除。"),
    acceptLabel: message("destructiveNeverAccept", "不再保存"),
    cancelLabel: message("cancel", "取消"),
  }).then((accepted) => {
    if (accepted) {
      sendPlatformMessage({ command: "bgNeverSave" });
    }
  });
}

function handleSaveAction(e: Event) {
  const selectedCipher = selectedCipherSignal.get();
  const selectedVault = selectedVaultSignal.get();
  const selectedFolder = selectedFolderSignal.get();

  if (selectedVault.length > 1) {
    openAddEditVaultItemPopout(e, {
      organizationId: selectedVault,
      ...(selectedFolder?.length > 1 ? { folder: selectedFolder } : {}),
    });
    handleCloseNotification(e);
    return;
  }

  e.preventDefault();
  sendSaveCipherMessage(selectedCipher, removeIndividualVault(), selectedFolder);
  if (removeIndividualVault()) {
    return;
  }
}

function sendSaveCipherMessage(cipherId: CipherView["id"] | null, edit: boolean, folder?: string) {
  sendPlatformMessage({
    command: "bgSaveCipher",
    cipherId,
    folder,
    edit,
  });
}

function openAddEditVaultItemPopout(
  e: Event,
  options: {
    cipherId?: string;
    organizationId?: string;
    folder?: string;
  },
) {
  e.preventDefault();
  sendPlatformMessage({
    command: "bgOpenAddEditVaultItemPopout",
    ...options,
  });
}

function openViewVaultItemPopout(cipherId: string) {
  sendPlatformMessage({
    command: "bgOpenViewVaultItemPopout",
    cipherId,
  });
}

function handleSaveCipherConfirmation(message: NotificationBarWindowMessage) {
  const { theme, type } = notificationBarIframeInitData;
  const { error, data } = message;
  const { cipherId, task, itemName } = data || {};
  const i18n = getI18n();
  const resolvedTheme = getResolvedTheme(theme ?? ThemeTypes.Light);
  const resolvedType = resolveNotificationType(notificationBarIframeInitData);
  const headerMessage =
    error === "untrusted-certificate"
      ? i18n.untrustedCertificate
      : getConfirmationHeaderMessage(i18n, resolvedType, error);
  const notificationTestId = getNotificationTestId(resolvedType, true);
  appendHeaderMessageToTitle(headerMessage);

  globalThis.setTimeout(() => sendPlatformMessage({ command: "bgCloseNotificationBar" }), 5000);

  return render(
    NotificationConfirmationContainer({
      ...notificationBarIframeInitData,
      error,
      handleCloseNotification,
      handleOpenTasks: () => sendPlatformMessage({ command: "bgOpenAtRiskPasswords" }),
      handleOpenVault: (e: Event) =>
        cipherId ? openViewVaultItemPopout(cipherId) : openAddEditVaultItemPopout(e, {}),
      headerMessage,
      i18n,
      itemName: itemName ?? i18n.typeLogin,
      notificationTestId,
      task,
      theme: resolvedTheme,
      type: type as NotificationType,
    }),
    document.body,
  );
}

function sendPlatformMessage(
  msg: Record<string, unknown>,
  responseCallback?: (response: any) => void,
) {
  sendRuntimeMessage(msg, responseCallback);
}

function removeIndividualVault(): boolean {
  return Boolean(notificationBarIframeInitData?.removeIndividualVault);
}

function setupWindowMessageListener() {
  globalThis.addEventListener("message", handleWindowMessage);
}

function handleWindowMessage(event: MessageEvent) {
  if (event?.source !== globalThis.parent) {
    return;
  }

  const message = event.data as NotificationBarWindowMessage;
  if (!message?.command) {
    return;
  }

  if (!windowMessageOrigin || event.origin !== windowMessageOrigin) {
    return;
  }

  if (
    message.command === "initNotificationBar" &&
    message.parentOrigin &&
    message.parentOrigin !== event.origin
  ) {
    return;
  }

  const handler = notificationBarWindowMessageHandlers[message.command];
  if (!handler) {
    return;
  }

  handler({ message });
}

function getTheme(_globalThis: any, theme: NotificationBarIframeInitData["theme"]) {
  return theme === ThemeTypes.Dark ? ThemeTypes.Dark : ThemeTypes.Light;
}

function getResolvedTheme(theme: Theme) {
  const themeType = getTheme(globalThis, theme);

  // There are other possible passed theme values, but for now, resolve to dark or light
  const resolvedTheme: Theme = themeType === ThemeTypes.Dark ? ThemeTypes.Dark : ThemeTypes.Light;
  return resolvedTheme;
}

function postMessageToParent(message: NotificationBarWindowMessage) {
  if (!windowMessageOrigin) {
    return;
  }
  try {
    globalThis.parent.postMessage(message, windowMessageOrigin);
  } catch {
    // The parent frame navigated. Drop the handshake instead of throwing.
  }
}
