import { component$, useId } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx } from "~/components/ui/cx";
import {
  ROLE_IDS,
  ROLE_LABELS,
  parsePreviewRole,
  savePreviewRole,
  usePreviewRole,
} from "~/lib/permissions";
import { selectClass, type PanelProps } from "./shared";

/**
 * Compact "Preview as" selector. Changes only the preview gating role,
 * persisted in localStorage under `chat.preview.role`.
 */
export const WorkspaceRoleSwitcher = component$<PanelProps>((props) => {
  const role = usePreviewRole();
  const selectId = useId();

  return (
    <div
      class={cx(
        "flex flex-wrap items-center gap-x-2.5 gap-y-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-2)] px-3 py-2",
        props.class,
      )}
    >
      <label
        for={selectId}
        class="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--text-primary)]"
      >
        <Icon name="sparkles" size={13} class="shrink-0 text-[var(--accent-text)]" />
        Preview as
      </label>
      <div class="relative inline-flex items-center">
        <select
          id={selectId}
          value={role.value}
          aria-describedby={`${selectId}-hint`}
          onChange$={(event) => {
            const next = parsePreviewRole((event.target as HTMLSelectElement).value);
            role.value = next;
            savePreviewRole(next);
          }}
          class={cx(selectClass, "w-auto min-w-[104px] pr-7")}
        >
          {ROLE_IDS.map((id) => (
            <option key={id} value={id}>
              {ROLE_LABELS[id]}
            </option>
          ))}
        </select>
        <Icon
          name="chevron-down"
          size={12}
          class="pointer-events-none absolute right-2 text-[var(--text-tertiary)]"
        />
      </div>
      <span
        id={`${selectId}-hint`}
        class="text-[11px] leading-snug text-[var(--text-tertiary)]"
      >
        Preview only. Your real role doesn't change.
      </span>
    </div>
  );
});
