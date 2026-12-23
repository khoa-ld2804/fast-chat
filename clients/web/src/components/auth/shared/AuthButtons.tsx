/** Link and submit button actions used across auth forms. */
import {
  $,
  Slot,
  component$,
  type JSXChildren,
  type QRL,
} from "@qwik.dev/core";
import { Link } from "@qwik.dev/router";
import { Button } from "~/components/ui/Button";
import { cx, focusRing } from "~/components/ui/cx";

/** Link styled as a secondary button (for full-width navigation actions). */
export const AuthLinkButton = component$<{
  href: string;
  variant?: "primary" | "secondary";
  /** Plain anchor: forces a fresh document, e.g. one-time email links with a hash token. */
  reload?: boolean;
  children?: JSXChildren;
  class?: string;
}>((props) => {
  const base =
    "inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-full px-4 text-[13px] font-medium no-underline transition-colors duration-150";
  const tone =
    props.variant === "primary"
      ? "bg-[var(--accent)] text-[var(--text-on-accent)] hover:bg-[var(--accent-hover)]"
      : "border border-[var(--border-strong)] bg-[var(--surface-1)] text-[var(--text-primary)] hover:bg-[var(--surface-2)]";
  const href = props.href;
  const reloadTo = $((href: string) => {
    const target = new URL(href, window.location.href);
    if (
      target.pathname === window.location.pathname &&
      target.search === window.location.search
    ) {
      window.location.hash = target.hash;
      window.location.reload();
      return;
    }
    window.location.assign(target.href);
  });
  if (props.reload) {
    return (
      <a
        href={href}
        class={cx(base, tone, focusRing, props.class)}
        preventdefault:click
        onClick$={() => reloadTo(href)}
      >
        <Slot />
      </a>
    );
  }
  return (
    <Link href={props.href} class={cx(base, tone, focusRing, props.class)}>
      <Slot />
    </Link>
  );
});

/** Primary full-width submit button for auth forms. */
export const AuthSubmit = component$<{
  type?: "submit" | "button";
  loading?: boolean;
  disabled?: boolean;
  fullWidth?: boolean;
  variant?: "primary" | "secondary" | "danger" | "subtle";
  size?: "sm" | "md" | "lg";
  children?: JSXChildren;
  onClick$?: QRL<() => void>;
  class?: string;
}>((props) => (
  <Button
    type={props.type ?? "submit"}
    loading={props.loading}
    disabled={props.disabled}
    fullWidth={props.fullWidth ?? true}
    variant={props.variant ?? "primary"}
    size={props.size ?? "lg"}
    class={props.class}
    onClick$={props.onClick$}
  >
    <Slot />
  </Button>
));
