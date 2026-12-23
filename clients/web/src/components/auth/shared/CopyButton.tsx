/** Inline clipboard copy button for secrets and recovery codes. */
import { $, component$, useSignal } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx, focusRing } from "~/components/ui/cx";

export const CopyButton = component$<{
  value: string;
  label: string;
  copiedLabel?: string;
  class?: string;
  "aria-label"?: string;
}>((props) => {
  const state = useSignal<"idle" | "copied" | "failed">("idle");
  const copy = $(async () => {
    try {
      await navigator.clipboard.writeText(props.value);
      state.value = "copied";
    } catch {
      state.value = "failed";
    }
    window.setTimeout(() => {
      state.value = "idle";
    }, 2000);
  });
  return (
    <button
      type="button"
      aria-label={props["aria-label"] ?? props.label}
      class={cx(
        "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-1)] px-2.5 text-[12px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
        focusRing,
        props.class,
      )}
      onClick$={copy}
    >
      <Icon name={state.value === "copied" ? "check" : "copy"} size={13} />
      <span aria-live="polite">
        {state.value === "copied"
          ? (props.copiedLabel ?? "Copied")
          : state.value === "failed"
            ? "Copy blocked"
            : props.label}
      </span>
    </button>
  );
});
