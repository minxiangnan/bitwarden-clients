import { ChangeDetectionStrategy, Component, OnDestroy, signal } from "@angular/core";

import { GENERATOR_COPY_TOAST_MS } from "./generator-session";

/** Cream copy bubble shared with the authenticator list. */
@Component({
  selector: "tools-generator-copy-notice",
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (message()) {
      <div data-zh-copy-toast role="status" aria-live="polite" data-testid="generator-copied">
        {{ message() }}
      </div>
    }
  `,
})
export class GeneratorCopyNoticeComponent implements OnDestroy {
  readonly message = signal<string | null>(null);
  private readonly timer = signal<ReturnType<typeof setTimeout> | null>(null);

  show(text: string): void {
    const current = this.timer();
    if (current != null) {
      clearTimeout(current);
    }
    this.message.set(text);
    this.timer.set(
      setTimeout(() => {
        this.message.set(null);
        this.timer.set(null);
      }, GENERATOR_COPY_TOAST_MS),
    );
  }

  ngOnDestroy(): void {
    const current = this.timer();
    if (current != null) {
      clearTimeout(current);
    }
  }
}
