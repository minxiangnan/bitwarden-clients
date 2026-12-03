import { ChangeDetectionStrategy, Component, inject } from "@angular/core";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

/** Small inline mark. The host stays on the name line so the row height does not change. */
@Component({
  selector: "app-second-factor-mark",
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: "tw-inline-flex tw-h-[14px] tw-w-[14px] tw-shrink-0 tw-items-center" },
  template: `<svg
    xmlns="http://www.w3.org/2000/svg"
    width="14"
    height="14"
    viewBox="0 0 16 16"
    aria-hidden="true"
    focusable="false"
    data-testid="second-factor-mark"
    [attr.title]="label"
    [attr.aria-label]="label"
  >
    <path
      fill="none"
      stroke="#C2552D"
      stroke-width="1.4"
      stroke-linejoin="round"
      d="M8 1.6 13 3.6v3.8c0 3-2 4.9-5 6-3-1.1-5-3-5-6V3.6L8 1.6z"
    />
    <circle cx="8" cy="8.1" r="2.15" fill="#FFFDF9" stroke="#C2552D" stroke-width="1.2" />
    <path
      fill="none"
      stroke="#C2552D"
      stroke-width="1.2"
      stroke-linecap="round"
      d="M8 6.8V8.1l1 .7"
    />
  </svg>`,
})
export class SecondFactorMarkComponent {
  protected readonly label = inject(I18nService).t("secondFactorEnabled");
}
