import { InjectionToken, Signal, inject, signal } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { Observable } from "rxjs";

/**
 * Vault preference for whether password fields start visible.
 * The browser popup provides this. Tests and other clients leave it unset,
 * which keeps the historical masked default.
 */
export const SHOW_PASSWORDS_BY_DEFAULT = new InjectionToken<Observable<boolean>>(
  "SHOW_PASSWORDS_BY_DEFAULT",
);

/** True when the provided preference is on. An absent provider stays masked. */
export function showPasswordsByDefault(): Signal<boolean> {
  const source = inject(SHOW_PASSWORDS_BY_DEFAULT, { optional: true });
  return source ? toSignal(source, { initialValue: true }) : signal(false);
}
