/** Surface card framing auth steps, plus its props contract. */
import { Slot, component$, type JSXChildren } from "@qwik.dev/core";
import { cx } from "~/components/ui/cx";

export interface AuthCardProps {
  title: string;
  description?: string;
  eyebrow?: string;
  /** Back affordance shown above the heading (e.g. “Sign in instead”). */
  back?: JSXChildren;
  children?: JSXChildren;
  footer?: JSXChildren;
  class?: string;
}

/** Surface card framing every auth step. */
export const AuthCard = component$<AuthCardProps>((props) => (
  <section
    aria-label={props.title}
    class={cx(
      "w-full rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-5 shadow-[var(--shadow-2)] sm:p-7",
      props.class,
    )}
  >
    {props.back ? (
      <div class="mb-3 text-[12.5px] leading-none">{props.back}</div>
    ) : null}
    {props.eyebrow ? (
      <p class="m-0 mb-1.5 font-mono text-[10.5px] font-semibold tracking-[0.12em] text-[var(--text-tertiary)] uppercase">
        {props.eyebrow}
      </p>
    ) : null}
    <h2 class="m-0 font-display text-[24px] leading-[1.15] font-bold tracking-[-0.025em] text-[var(--text-primary)] sm:text-[27px]">
      {props.title}
    </h2>
    {props.description ? (
      <p class="mt-2 mb-0 text-[13px] leading-relaxed text-[var(--text-secondary)]">
        {props.description}
      </p>
    ) : null}
    <div class="mt-5 flex flex-col gap-4">
      <Slot />
    </div>
    {props.footer ? (
      <div class="mt-5 border-t border-[var(--border-subtle)] pt-4 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
        {props.footer}
      </div>
    ) : null}
  </section>
));
