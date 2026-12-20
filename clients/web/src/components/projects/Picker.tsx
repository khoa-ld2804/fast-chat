/* Popover listbox property picker + reusable menu building blocks. */
import {
  $,
  Slot,
  component$,
  useOnDocument,
  useSignal,
  type JSXChildren,
  type QRL,
} from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx } from "~/components/ui/cx";
import { SectionDot } from "./badges";
import type { SectionKind } from "~/core/projects/types.ts";

export interface PickerOption {
  id: string;
  label: string;
  selected?: boolean;
  disabled?: boolean;
  danger?: boolean;
  /** Optional section-kind dot before the label. */
  kind?: Exclude<SectionKind, "unspecified">;
  hint?: string;
}

export interface PickerProps {
  label: string;
  value: string;
  icon?: "columns" | "flag" | "users" | "calendar" | "tag";
  options: PickerOption[];
  onSelect$: QRL<(id: string) => void>;
  disabled?: boolean;
  placeholder?: string;
  emptyLabel?: string;
  children?: JSXChildren;
  class?: string;
}

/** 32px property row (44px on touch) with a listbox popover. */
export const PropertyPicker = component$<PickerProps>((props) => {
  const open = useSignal(false);
  const rootRef = useSignal<HTMLDivElement>();
  const disabled = props.disabled === true;
  const label = props.label;
  const value = props.value;
  const icon = props.icon;
  const options = props.options;
  const emptyLabel = props.emptyLabel ?? "No options";
  const placeholder = props.placeholder ?? "None";
  const onSelect$ = props.onSelect$;

  useOnDocument(
    "click",
    $((event) => {
      if (!open.value) return;
      if (!rootRef.value?.contains(event.target as Node)) open.value = false;
    }),
  );

  return (
    <div ref={rootRef} class={cx("relative", props.class)}>
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open.value}
        aria-label={`${label}: ${value}`}
        onClick$={() => {
          if (!disabled) open.value = !open.value;
        }}
        onKeyDown$={(event) => {
          if (event.key === "Escape") open.value = false;
        }}
        class="flex min-h-8 w-full items-center gap-2 rounded-[var(--radius-sm)] px-1.5 py-1 text-left transition-colors hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:cursor-not-allowed disabled:opacity-60 max-sm:min-h-11"
      >
        {icon ? <Icon name={icon} size={13} class="shrink-0 text-[var(--text-tertiary)]" /> : null}
        <span class="w-[78px] shrink-0 text-[12px] text-[var(--text-tertiary)]">{label}</span>
        <span
          class={cx(
            "min-w-0 flex-1 truncate text-[12.5px]",
            value ? "text-[var(--text-primary)]" : "text-[var(--text-tertiary)]",
          )}
        >
          {value || placeholder}
        </span>
        {!disabled ? (
          <Icon name="chevron-down" size={12} class="shrink-0 text-[var(--text-tertiary)]" />
        ) : null}
      </button>
      {open.value ? (
        <div
          role="listbox"
          aria-label={label}
          class="ui-pop-in absolute top-[calc(100%+4px)] right-0 left-0 z-50 max-h-[280px] overflow-y-auto rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface-1)] p-1 shadow-[var(--shadow-1)]"
        >
          {options.length === 0 ? (
            <p class="px-2 py-1.5 text-[12px] text-[var(--text-tertiary)]">{emptyLabel}</p>
          ) : (
            options.map((option) => (
              <button
                key={option.id}
                type="button"
                role="option"
                aria-selected={option.selected === true}
                disabled={option.disabled}
                onClick$={() => {
                  open.value = false;
                  onSelect$(option.id);
                }}
                class={cx(
                  "flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-2 py-1.5 text-left text-[12.5px] hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:opacity-40",
                  option.danger
                    ? "text-[var(--danger)]"
                    : option.selected
                      ? "text-[var(--text-primary)]"
                      : "text-[var(--text-secondary)]",
                )}
              >
                {option.kind ? <SectionDot kind={option.kind} /> : null}
                <span class="min-w-0 flex-1 truncate">{option.label}</span>
                {option.hint ? (
                  <span class="font-mono text-[10px] text-[var(--text-tertiary)]">{option.hint}</span>
                ) : null}
                {option.selected ? <Icon name="check" size={12} class="shrink-0 text-[var(--accent-text)]" /> : null}
              </button>
            ))
          )}
          {props.children ? (
            <div class="mt-1 border-t border-[var(--border-subtle)] pt-1">
              <Slot />
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
});

/** Lightweight anchored menu wrapper used for pickers/dialogs in the panel. */
export const PopoverShell = component$<{
  triggerLabel: string;
  icon?: "plus" | "tag" | "link" | "paperclip";
  align?: "start" | "end";
}>((props) => {
  const open = useSignal(false);
  const rootRef = useSignal<HTMLDivElement>();
  const triggerLabel = props.triggerLabel;
  const icon = props.icon;
  const align = props.align;
  useOnDocument(
    "click",
    $((event) => {
      if (!open.value) return;
      if (!rootRef.value?.contains(event.target as Node)) open.value = false;
    }),
  );
  return (
    <div ref={rootRef} class="relative">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open.value}
        onClick$={() => (open.value = !open.value)}
        class="inline-flex h-7 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-1)] px-2 text-[12px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
      >
        {icon ? <Icon name={icon} size={12} /> : null}
        {triggerLabel}
      </button>
      {open.value ? (
        <div
          class={cx(
            "ui-pop-in absolute top-[calc(100%+6px)] z-50 w-[260px] rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface-1)] p-2.5 shadow-[var(--shadow-1)]",
            align === "end" ? "right-0" : "left-0",
          )}
        >
          <Slot />
        </div>
      ) : null}
    </div>
  );
});
