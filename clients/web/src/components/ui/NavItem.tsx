import { component$, type JSXChildren, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx, focusRing } from "./cx";

type IconName = Parameters<typeof Icon>[0]["name"];

export type NavItemActiveTone = "accent" | "surface";

export interface NavItemProps {
  label: string;
  icon?: IconName;
  active?: boolean;
  /** Active-state palette: accent (settings/docs) or surface (project sidebar). */
  activeTone?: NavItemActiveTone;
  /** Render as an anchor instead of a button. */
  href?: string;
  disabled?: boolean;
  trailing?: JSXChildren;
  class?: string;
  "aria-label"?: string;
  "data-settings-section"?: string;
  onMouseEnter$?: QRL<() => void>;
  onFocus$?: QRL<() => void>;
  onClick$?: QRL<() => void>;
}

const activeTones: Record<NavItemActiveTone, string> = {
  accent: "bg-[var(--accent-soft)] font-semibold text-[var(--accent-text)]",
  surface: "bg-[var(--surface-2)] font-semibold text-[var(--text-primary)]",
};

const idle =
  "font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]";

/** Sidebar / settings navigation row with leading glyph, active state and trailing slot. */
export const NavItem = component$<NavItemProps>((props) => {
  const {
    onMouseEnter$,
    onFocus$,
    onClick$,
    href,
    disabled = false,
  } = props;
  const active = props.active === true;
  const classes = cx(
    "flex min-h-8 w-full shrink-0 items-center gap-2 rounded-[var(--radius-sm)] px-2 py-1 text-left text-[12.5px] leading-tight transition-colors duration-150",
    focusRing,
    active ? activeTones[props.activeTone ?? "accent"] : idle,
    disabled && "pointer-events-none opacity-50",
    props.class,
  );
  const content = (
    <>
      {props.icon ? (
        <Icon
          name={props.icon}
          size={14}
          class={cx(
            "shrink-0",
            active ? "text-[var(--accent-text)]" : "text-[var(--text-tertiary)]",
          )}
        />
      ) : null}
      <span class="min-w-0 flex-1 truncate">{props.label}</span>
      {props.trailing}
    </>
  );

  if (href) {
    return (
      <a
        href={disabled ? undefined : href}
        aria-label={props["aria-label"]}
        aria-current={active ? "page" : undefined}
        aria-disabled={disabled ? "true" : undefined}
        data-settings-section={props["data-settings-section"]}
        onMouseEnter$={() => onMouseEnter$?.()}
        onFocus$={() => onFocus$?.()}
        onClick$={() => {
          if (!disabled) onClick$?.();
        }}
        class={classes}
      >
        {content}
      </a>
    );
  }

  return (
    <button
      type="button"
      aria-label={props["aria-label"]}
      aria-current={active ? "page" : undefined}
      data-settings-section={props["data-settings-section"]}
      disabled={disabled}
      onMouseEnter$={() => onMouseEnter$?.()}
      onFocus$={() => onFocus$?.()}
      onClick$={() => onClick$?.()}
      class={classes}
    >
      {content}
    </button>
  );
});
