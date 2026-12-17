import { Slot, component$, type JSXChildren, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx } from "./cx";

type IconName = Parameters<typeof Icon>[0]["name"];

export type ToastTone = "neutral" | "info" | "success" | "warning" | "danger";

export interface ToastProps {
  title: string;
  description?: string;
  tone?: ToastTone;
  /** Override the tone icon. Pass null to hide the icon. */
  icon?: IconName | null;
  /** Show a close button. Pair with `onDismiss$`. */
  dismissible?: boolean;
  onDismiss$?: QRL<() => void>;
  class?: string;
}

const toneIcon: Record<ToastTone, IconName> = {
  neutral: "bell",
  info: "bell",
  success: "check",
  warning: "alert-circle",
  danger: "alert-circle",
};

const toneBadge: Record<ToastTone, string> = {
  neutral: "bg-[var(--surface-2)] text-[var(--text-secondary)]",
  info: "bg-[var(--accent-soft)] text-[var(--accent-text)]",
  success: "bg-[var(--success-soft)] text-[var(--success)]",
  warning: "bg-[var(--warning-soft)] text-[var(--warning)]",
  danger: "bg-[var(--danger-soft)] text-[var(--danger)]",
};

const toneEdge: Record<ToastTone, string> = {
  neutral: "bg-[var(--border-strong)]",
  info: "bg-[var(--accent)]",
  success: "bg-[var(--success)]",
  warning: "bg-[var(--warning)]",
  danger: "bg-[var(--danger)]",
};

/** Result or alert notification. Presentational: place it inside your own fixed stack. */
export const Toast = component$<ToastProps>((props) => {
  const tone = props.tone ?? "neutral";
  const icon = props.icon === undefined ? toneIcon[tone] : props.icon;
  return (
    <div
      role={tone === "danger" || tone === "warning" ? "alert" : "status"}
      class={cx(
        "ui-toast pointer-events-auto relative flex w-full items-start gap-3 overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-1)] py-3 pr-3 pl-4 shadow-[var(--shadow-2)]",
        props.class,
      )}
    >
      <span aria-hidden="true" class={cx("absolute inset-y-0 left-0 w-[3px]", toneEdge[tone])} />
      {icon ? (
        <span
          aria-hidden="true"
          class={cx("mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full", toneBadge[tone])}
        >
          <Icon name={icon} size={13} strokeWidth={2.25} />
        </span>
      ) : null}
      <div class="min-w-0 flex-1">
        <p class="text-[13px] leading-snug font-medium text-[var(--text-primary)]">{props.title}</p>
        {props.description ? (
          <p class="mt-0.5 text-[12.5px] leading-snug text-[var(--text-secondary)]">
            {props.description}
          </p>
        ) : null}
      </div>
      {props.dismissible ? (
        <button
          type="button"
          aria-label="Dismiss notification"
          onClick$={() => props.onDismiss$?.()}
          class="-mt-0.5 -mr-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)]"
        >
          <Icon name="x" size={14} />
        </button>
      ) : null}
    </div>
  );
});

export interface ToastStackProps {
  /** Corner of the viewport to anchor the stack to. Defaults to bottom-right. */
  position?: "bottom-right" | "top-right";
  class?: string;
  children?: JSXChildren;
}

const stackPositions: Record<NonNullable<ToastStackProps["position"]>, string> = {
  "bottom-right": "right-5 bottom-5",
  "top-right": "top-5 right-5",
};

/** Fixed viewport region that stacks toasts. Render `<Toast />` items as children. */
export const ToastStack = component$<ToastStackProps>((props) => (
  <div
    class={cx(
      "pointer-events-none fixed z-[60] flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2.5",
      stackPositions[props.position ?? "bottom-right"],
      props.class,
    )}
  >
    <Slot />
  </div>
));
