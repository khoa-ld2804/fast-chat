import { Slot, component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx, focusRing } from "./cx";

export type CheckboxTone = "accent" | "success";

export interface CheckboxProps {
  checked: boolean;
  indeterminate?: boolean;
  /** Visual fill when checked. Accent is canonical; success matches checklist rows. */
  tone?: CheckboxTone;
  disabled?: boolean;
  onChange$?: QRL<(checked: boolean) => void>;
  class?: string;
  "aria-label"?: string;
}

const boxBase =
  "grid size-4 shrink-0 place-items-center rounded-[var(--radius-sm)] border transition-colors duration-150";

const tones: Record<CheckboxTone, { on: string; idleHover: string }> = {
  accent: {
    on: "border-[var(--accent)] bg-[var(--accent)] text-[var(--text-on-accent)]",
    idleHover: "hover:border-[var(--accent-border)]",
  },
  success: {
    on: "border-[var(--success)] bg-[var(--success)] text-[var(--surface-0)]",
    idleHover: "hover:border-[var(--accent-border)]",
  },
};

/** Accessible checkbox built on a button with `role="checkbox"`. */
export const Checkbox = component$<CheckboxProps>((props) => {
  const tone = tones[props.tone ?? "accent"];
  const active = props.checked || props.indeterminate === true;
  const boxClass = cx(
    boxBase,
    active
      ? tone.on
      : cx("border-[var(--border-strong)]", !props.disabled && tone.idleHover),
    props.disabled && "opacity-50",
  );

  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={props.indeterminate ? "mixed" : props.checked}
      aria-label={props["aria-label"]}
      disabled={props.disabled}
      onClick$={() => props.onChange$?.(!props.checked)}
      class={cx("cursor-pointer text-left disabled:cursor-not-allowed", focusRing, props.class)}
    >
      <span aria-hidden="true" class={boxClass}>
        {props.indeterminate ? (
          <Icon name="minus" size={11} strokeWidth={3} />
        ) : props.checked ? (
          <Icon name="check" size={11} strokeWidth={3} />
        ) : null}
      </span>
      <Slot />
    </button>
  );
});
