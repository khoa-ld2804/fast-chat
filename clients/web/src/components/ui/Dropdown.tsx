import { $, component$, useOnDocument, useSignal, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx, focusRing } from "./cx";

type IconName = Parameters<typeof Icon>[0]["name"];

export interface DropdownItem {
  id: string;
  label: string;
  icon?: IconName;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  onSelect$?: QRL<() => void>;
}

export interface DropdownProps {
  /** Visible trigger label. */
  label: string;
  items: DropdownItem[];
  /** Called with the chosen item id. Per-item `onSelect$` runs first. */
  onSelect$?: QRL<(id: string) => void>;
  /** Leading icon on the trigger button. Omit for a plain text trigger. */
  icon?: IconName;
  size?: "sm" | "md";
  /** Menu edge alignment relative to the trigger. */
  align?: "start" | "end";
  class?: string;
  "aria-label"?: string;
}

const triggerSizes: Record<"sm" | "md", string> = {
  sm: "h-8 px-2.5 text-[13px]",
  md: "h-9 px-3 text-[13px]",
};

/** Menu button with outside-click and Escape dismissal. */
export const Dropdown = component$<DropdownProps>((props) => {
  const open = useSignal(false);
  const rootRef = useSignal<HTMLDivElement>();
  const menuRef = useSignal<HTMLDivElement>();
  const triggerRef = useSignal<HTMLButtonElement>();

  useOnDocument(
    "keydown",
    $((event) => {
      if (open.value && event.key === "Escape") {
        open.value = false;
        triggerRef.value?.focus();
      }
    }),
  );

  useOnDocument(
    "pointerdown",
    $((event) => {
      const root = rootRef.value;
      if (open.value && root && !root.contains(event.target as Node)) open.value = false;
    }),
  );

  const triggerTone = open.value
    ? cx(
        "border-[var(--border-strong)] bg-[var(--surface-2)] text-[var(--text-primary)]",
        props.icon && "shadow-[var(--shadow-1)]",
      )
    : props.icon
      ? "border-[var(--border-subtle)] bg-[var(--surface-1)] text-[var(--text-primary)] shadow-[var(--shadow-1)] hover:bg-[var(--surface-2)]"
      : "border-transparent text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]";

  return (
    <div ref={rootRef} class={cx("relative inline-block", props.class)}>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open.value}
        aria-label={props["aria-label"]}
        onClick$={() => {
          open.value = !open.value;
        }}
        class={cx(
          "inline-flex items-center gap-1.5 rounded-[var(--radius-md)] border font-medium whitespace-nowrap transition-colors duration-150",
          focusRing,
          triggerSizes[props.size ?? "md"],
          triggerTone,
        )}
      >
        {props.icon ? <Icon name={props.icon} size={15} /> : null}
        <span>{props.label}</span>
        <Icon
          name="chevron-down"
          size={14}
          class={cx(
            "text-[var(--text-tertiary)] transition-transform duration-150",
            open.value && "rotate-180",
          )}
        />
      </button>

      <div
        ref={menuRef}
        role="menu"
        aria-label={props["aria-label"] ?? props.label}
        hidden={!open.value}
        class={cx(
          "absolute top-full z-40 mt-1.5 min-w-[208px] rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-1 shadow-[var(--shadow-2)]",
          props.align === "end" ? "right-0" : "left-0",
        )}
        onKeyDown$={(event) => {
          const keys = ["ArrowDown", "ArrowUp", "Home", "End"];
          if (!keys.includes(event.key)) return;
          const menu = menuRef.value;
          if (!menu) return;
          const items = Array.from(
            menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])'),
          );
          if (items.length === 0) return;
          event.preventDefault();
          const current = items.findIndex((item) => item === document.activeElement);
          let next: number;
          if (event.key === "Home") next = 0;
          else if (event.key === "End") next = items.length - 1;
          else if (event.key === "ArrowDown") next = current < 0 ? 0 : (current + 1) % items.length;
          else next = current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length;
          items[next]?.focus();
        }}
      >
        {props.items.map((item) => (
          <button
            key={item.id}
            type="button"
            role="menuitem"
            disabled={item.disabled}
            onClick$={() => {
              open.value = false;
              item.onSelect$?.();
              props.onSelect$?.(item.id);
            }}
            class={cx(
              "flex w-full items-center gap-2.5 rounded-[var(--radius-sm)] px-2 py-1.5 text-left text-[13px] transition-colors duration-150 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--focus-ring)] disabled:cursor-not-allowed disabled:opacity-40",
              item.danger
                ? "text-[var(--danger)] hover:bg-[var(--danger-soft)]"
                : "text-[var(--text-primary)] hover:bg-[var(--surface-2)]",
            )}
          >
            {item.icon ? (
              <Icon
                name={item.icon}
                size={15}
                class={item.danger ? "text-[var(--danger)]" : "text-[var(--text-tertiary)]"}
              />
            ) : null}
            <span class="flex-1 truncate">{item.label}</span>
            {item.shortcut ? (
              <span class="font-mono text-[11px] text-[var(--text-tertiary)]">{item.shortcut}</span>
            ) : null}
          </button>
        ))}
      </div>
    </div>
  );
});
