import { Injectable } from "@angular/core";
import { IndividualConfig, ToastrService } from "ngx-toastr";

import type { ToastComponent } from "./toast.component";
import { calculateToastTimeout, isShortSuccessToast, SHORT_SUCCESS_TIMEOUT_MS } from "./utils";

export type ToastAction = {
  /** Visible label. The action must not put a secret in the toast text. */
  label: string;
  run: () => void;
};

export type ToastOptions = {
  /**
   * The duration the toast will persist in milliseconds
   **/
  timeout?: number;
  message: ReturnType<ToastComponent["message"]>;
  variant?: ReturnType<ToastComponent["variant"]>;
  title?: ReturnType<ToastComponent["title"]>;
  /** Buttons drawn inside the toast, such as copy username / copy password. */
  actions?: readonly ToastAction[];
};

/**
 * Presents toast notifications
 **/
@Injectable({ providedIn: "root" })
export class ToastService {
  /** The one short success toast currently on screen, so a repeat replaces it. */
  private compactToastId: number | null = null;
  /** The error toast currently on screen, so the same message is not stacked. */
  private errorToastId: number | null = null;
  private errorToastKey: string | null = null;

  constructor(private toastrService: ToastrService) {}

  showToast(options: ToastOptions): void {
    const compact = isShortSuccessToast(options);
    if (compact && this.compactToastId != null) {
      const previous = this.compactToastId;
      this.compactToastId = null;
      this.toastrService.remove(previous);
    }

    const errorKey = this.messageKey(options.message);
    if (
      options.variant === "error" &&
      this.errorToastId != null &&
      this.errorToastKey === errorKey
    ) {
      const previous = this.errorToastId;
      this.errorToastId = null;
      this.errorToastKey = null;
      this.toastrService.remove(previous);
    }

    let timeOut = calculateToastTimeout(options.message);
    if (options.timeout != null && options.timeout > 0) {
      timeOut = options.timeout;
    } else if (compact) {
      timeOut = SHORT_SUCCESS_TIMEOUT_MS;
    }

    const toastrConfig: Partial<IndividualConfig> = {
      payload: {
        message: options.message,
        variant: options.variant,
        title: options.title,
        compact,
        actions: options.actions ?? [],
      },
      timeOut,
    };

    if (compact) {
      toastrConfig.progressBar = false;
      toastrConfig.closeButton = false;
      toastrConfig.extendedTimeOut = 0;
      toastrConfig.toastClass = "ngx-toastr bit-toast-compact";
    }

    const active = this.toastrService.show(undefined, options.title, toastrConfig);
    if (compact && active != null) {
      this.compactToastId = active.toastId;
      active.onHidden.subscribe(() => {
        if (this.compactToastId === active.toastId) {
          this.compactToastId = null;
        }
      });
    }
    if (options.variant === "error" && active != null) {
      this.errorToastId = active.toastId;
      this.errorToastKey = errorKey;
      active.onHidden.subscribe(() => {
        if (this.errorToastId === active.toastId) {
          this.errorToastId = null;
          this.errorToastKey = null;
        }
      });
    }
  }

  private messageKey(message: ToastOptions["message"]): string {
    return Array.isArray(message) ? message.join("\n") : message;
  }

  /**
   * @deprecated use `showToast` instead
   *
   * Converts options object from PlatformUtilsService
   **/
  _showToast(options: {
    type: "error" | "success" | "warning" | "info";
    title: string;
    text: string | string[];
    options?: {
      timeout?: number;
    };
  }) {
    this.showToast({
      message: options.text,
      variant: options.type,
      title: options.title,
      timeout: options.options?.timeout,
    });
  }
}
