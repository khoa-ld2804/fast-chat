import { component$, useSignal, type QRL } from "@qwik.dev/core";
import { cx } from "./cx";

export interface TabItem {
  id: string;
  label: string;
  count?: number;
  disabled?: boolean;
}

export interface TabsProps {
  items: TabItem[];
  /** Controlled active tab id. */
  value?: string;
  defaultValue?: string;
  onChange$?: QRL<(id: string) => void>;
  size?: "sm" | "md";
  class?: string;
  "aria-label"?: string;
}

const sizes: Record<"sm" | "md", string> = {
  sm: "h-9 px-3 text-[13px]",
  md: "h-10 px-3.5 text-[13px]",
};

/** Underlined tab bar. Controlled via `value` + `onChange$`, or uncontrolled via `defaultValue`. */
export const Tabs = component$<TabsProps>((props) => {
  const state = useSignal(props.defaultValue ?? props.items[0]?.id ?? "");
  const active = props.value !== undefined ? props.value : state.value;
  const size = props.size ?? "md";

  return (
    <div
      role="tablist"
      aria-label={props["aria-label"]}
      class={cx(
        "flex items-center gap-1 overflow-x-auto border-b border-[var(--border-subtle)]",
        props.class,
      )}
      onKeyDown$={(event) => {
        const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
        if (!keys.includes(event.key)) return;
        const root = event.currentTarget as HTMLElement;
        const tabs = Array.from(root.querySelectorAll<HTMLButtonElement>('[role="tab"]:not([disabled])'));
        if (tabs.length === 0) return;
        event.preventDefault();
        const current = tabs.findIndex((tab) => tab === document.activeElement);
        let next = 0;
        if (event.key === "End") next = tabs.length - 1;
        else if (event.key === "ArrowRight") next = current < 0 ? 0 : (current + 1) % tabs.length;
        else if (event.key === "ArrowLeft") next = current < 0 ? tabs.length - 1 : (current - 1 + tabs.length) % tabs.length;
        const target = tabs[next]!;
        target.focus();
        const id = target.dataset.tabId;
        if (id) {
          if (props.value === undefined) state.value = id;
          props.onChange$?.(id);
        }
      }}
    >
      {props.items.map((item) => {
        const selected = item.id === active;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={selected}
            data-tab-id={item.id}
            disabled={item.disabled}
            onClick$={() => {
              if (props.value === undefined) state.value = item.id;
              props.onChange$?.(item.id);
            }}
            class={cx(
              "relative inline-flex shrink-0 items-center gap-1.5 rounded-t-[var(--radius-sm)] font-medium whitespace-nowrap transition-colors duration-150 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--focus-ring)] disabled:cursor-not-allowed disabled:opacity-40",
              sizes[size],
              selected
                ? "text-[var(--text-primary)]"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
            )}
          >
            <span
              aria-hidden="true"
              class={cx(
                "absolute inset-x-2.5 -bottom-px h-0.5 rounded-full transition-opacity duration-150",
                selected ? "bg-[var(--accent)] opacity-100" : "opacity-0",
              )}
            />
            {item.label}
            {item.count !== undefined ? (
              <span
                class={cx(
                  "inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1.5 text-[11px] leading-none font-semibold tabular-nums",
                  selected
                    ? "bg-[var(--accent-soft)] text-[var(--accent-text)]"
                    : "bg-[var(--surface-2)] text-[var(--text-tertiary)]",
                )}
              >
                {item.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
});
