import { Slot, component$, type JSXChildren } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx } from "./cx";

type IconName = Parameters<typeof Icon>[0]["name"];

export type CalloutTone = "neutral" | "warning" | "danger" | "success";

export interface CalloutProps {
  tone?: CalloutTone;
  title?: string;
  /** Leading status icon. Omit for canonical text-only callouts. */
  icon?: IconName;
  role?: "status" | "alert";
  /** Trailing actions (dismiss, retry, links). */
  actions?: JSXChildren;
  class?: string;
}

const tones: Record<CalloutTone, { box: string; title: string; body: string }> = {
  neutral: {
    box: "border-[var(--border-subtle)] bg-[var(--surface-2)] text-[var(--text-secondary)]",
    title: "text-[var(--text-primary)]",
    body: "text-[var(--text-secondary)]",
  },
  warning: {
    box: "border-[var(--warning)] bg-[var(--warning-soft)] text-[var(--warning)]",
    title: "text-[var(--warning)]",
    body: "text-[var(--warning)]",
  },
  danger: {
    box: "border-[var(--danger)] bg-[var(--danger-soft)] text-[var(--danger)]",
    title: "text-[var(--danger)]",
    body: "text-[var(--danger)]",
  },
  success: {
    box: "border-[var(--success)] bg-[var(--success-soft)] text-[var(--success)]",
    title: "text-[var(--success)]",
    body: "text-[var(--success)]",
  },
};

/** Tinted notice panel for errors, sync warnings, hints and docs blockquotes. */
export const Callout = component$<CalloutProps>((props) => {
  const tone = props.tone ?? "neutral";
  const styles = tones[tone];
  const dashed =
    tone === "neutral" || tone === "warning"
      ? "[[data-palette=notebook]_&]:border-dashed"
      : undefined;
  return (
    <div
      role={props.role}
      aria-live={
        props.role === "alert"
          ? "assertive"
          : props.role === "status"
            ? "polite"
            : undefined
      }
      class={cx(
        "flex w-full items-start gap-2.5 rounded-[var(--radius-md)] border px-3 py-2.5 text-[12.5px] leading-relaxed",
        styles.box,
        dashed,
        props.class,
      )}
    >
      {props.icon ? (
        <Icon name={props.icon} size={14} class="mt-0.5 shrink-0" />
      ) : null}
      <div class="min-w-0 flex-1">
        {props.title ? (
          <div
            class={cx(
              "font-display text-[13.5px] leading-snug font-semibold",
              styles.title,
            )}
          >
            {props.title}
          </div>
        ) : null}
        <div class={cx("min-w-0", styles.body, props.title && "mt-0.5")}>
          <Slot />
        </div>
      </div>
      {props.actions ? (
        <div class="flex shrink-0 items-center gap-1.5">{props.actions}</div>
      ) : null}
    </div>
  );
});
