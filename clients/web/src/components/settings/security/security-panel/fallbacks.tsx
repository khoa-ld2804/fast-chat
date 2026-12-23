/* SecurityPanel fallback screens: loading skeleton, signed-out prompt and load error. */
import { component$, type QRL } from "@qwik.dev/core";
import { Link } from "@qwik.dev/router";
import { Icon } from "~/components/Icon";
import { Button } from "~/components/ui/Button";
import { cx, focusRing } from "~/components/ui/cx";
import { errorCopy } from "~/core/auth/labels";
import type { AuthError } from "~/core/auth/types";

const cardSurface =
  "rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-1)]";
const skeletonBar =
  "rounded-full bg-[var(--surface-2)] motion-reduce:animate-none";

/** Loading placeholder matching SecurityPanelView card rhythm. */
export const SecurityPanelLoading = component$(() => (
  <div
    class="mx-auto flex w-full max-w-[720px] flex-col gap-4"
    role="status"
    aria-live="polite"
  >
    <span class="sr-only">Loading security settings…</span>
    <div class="flex flex-col gap-2">
      <div class={cx("h-5 w-32 animate-pulse", skeletonBar)} />
      <div class={cx("h-3 w-72 max-w-full animate-pulse", skeletonBar)} />
    </div>
    <div
      class={cx(
        "h-[132px] animate-pulse",
        cardSurface,
        "motion-reduce:animate-none",
      )}
    />
    {[0, 1, 2].map((index) => (
      <div
        key={index}
        class={cx(
          "h-[112px] animate-pulse",
          cardSurface,
          "motion-reduce:animate-none",
        )}
      />
    ))}
  </div>
));

export const SecuritySignInFallback = component$<{ class?: string }>(
  (props) => (
    <div
      class={cx(
        "mx-auto flex w-full max-w-[720px] flex-col gap-4",
        props.class,
      )}
    >
      <div class={cx(cardSurface, "flex flex-col items-start gap-3 p-5")}>
        <span class="flex size-10 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)]">
          <Icon name="lock" size={18} />
        </span>
        <div>
          <h2 class="m-0 font-display text-[18px] leading-snug font-bold tracking-[-0.02em] text-[var(--text-primary)]">
            Sign in to manage security
          </h2>
          <p class="mt-1 mb-0 max-w-[52ch] text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
            Sign-in methods, passkeys, authenticator codes and active sessions
            show up here after you sign in. This preview keeps them in this
            browser.
          </p>
        </div>
        <Link
          href="/login/"
          class={cx(
            "inline-flex h-9 items-center justify-center rounded-full bg-[var(--accent)] px-4 text-[12.5px] font-medium text-[var(--text-on-accent)] no-underline transition-colors duration-150 hover:bg-[var(--accent-hover)]",
            focusRing,
          )}
        >
          Go to sign in
        </Link>
      </div>
    </div>
  ),
);

export const SecurityLoadErrorFallback = component$<{
  class?: string;
  error: AuthError | null;
  onRetry$: QRL<() => Promise<void>>;
}>((props) => {
  const copy = props.error ? errorCopy(props.error) : null;
  return (
    <div
      class={cx(
        "mx-auto flex w-full max-w-[720px] flex-col gap-4",
        props.class,
      )}
    >
      <div class={cx(cardSurface, "flex flex-col items-start gap-3 p-5")}>
        <h2 class="m-0 font-display text-[18px] leading-snug font-bold tracking-[-0.02em] text-[var(--text-primary)]">
          {copy ? copy.title : "Security settings aren’t available"}
        </h2>
        <p class="mt-0 mb-0 max-w-[52ch] text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
          {copy ? copy.detail : "Try loading this section again."}
        </p>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick$={props.onRetry$}
        >
          Try again
        </Button>
      </div>
    </div>
  );
});
