/** Full-surface auth result panel with icon, copy, slot and actions. */
import { Slot, component$, type JSXChildren } from "@qwik.dev/core";
import { Icon, type IconName } from "~/components/Icon";
import { cx } from "~/components/ui/cx";

export const AuthResultPanel = component$<{
  tone?: "success" | "info" | "warning";
  icon: IconName;
  title: string;
  description?: JSXChildren;
  children?: JSXChildren;
  actions?: JSXChildren;
}>((props) => {
  const tone = props.tone ?? "success";
  const iconTone =
    tone === "success"
      ? "bg-[var(--success-soft)] text-[var(--success)]"
      : tone === "warning"
        ? "bg-[var(--warning-soft)] text-[var(--warning)]"
        : "bg-[var(--accent-soft)] text-[var(--accent-text)]";
  return (
    <div class="flex flex-col items-start gap-3">
      <span
        class={cx(
          "flex size-11 items-center justify-center rounded-full",
          iconTone,
        )}
      >
        <Icon name={props.icon} size={20} />
      </span>
      <div class="min-w-0">
        <h3 class="m-0 font-display text-[18px] leading-snug font-bold tracking-[-0.015em] text-[var(--text-primary)]">
          {props.title}
        </h3>
        {props.description ? (
          <div class="mt-1.5 text-[13px] leading-relaxed text-[var(--text-secondary)]">
            {props.description}
          </div>
        ) : null}
      </div>
      <div class="flex w-full flex-col gap-3 empty:hidden">
        <Slot />
      </div>
      {props.actions ? (
        <div class="mt-1 flex w-full flex-wrap gap-2">{props.actions}</div>
      ) : null}
    </div>
  );
});
