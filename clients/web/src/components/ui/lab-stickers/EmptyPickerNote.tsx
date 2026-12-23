/* Shared empty-state note rendered inside picker panels. */
import { component$, type JSXChildren } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import type { IconName } from "./types";

interface EmptyPickerNoteProps {
  message: string;
  title?: string;
  icon?: IconName;
  action?: JSXChildren;
}

export const EmptyPickerNote = component$<EmptyPickerNoteProps>((props) => (
  <div class="mt-2 flex min-h-[150px] flex-col items-center justify-center gap-2 rounded-[var(--radius-lg)] border border-dashed border-[var(--border-subtle)] bg-[var(--surface-0)] p-4 text-center">
    <span
      aria-hidden="true"
      class="inline-flex size-9 items-center justify-center rounded-full bg-[var(--surface-2)] text-[var(--text-tertiary)]"
    >
      <Icon name={props.icon ?? "search"} size={16} />
    </span>
    {props.title ? (
      <p class="text-[12px] font-semibold text-[var(--text-primary)]">
        {props.title}
      </p>
    ) : null}
    <p class="max-w-[240px] text-[11px] leading-snug text-[var(--text-tertiary)]">
      {props.message}
    </p>
    {props.action}
  </div>
));
