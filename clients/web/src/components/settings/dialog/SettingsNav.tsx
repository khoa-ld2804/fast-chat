import { $, component$, type QRL, useSignal } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx, focusRing } from "~/components/ui/cx";
import {
  groupSettingsSections,
  type SettingsSectionId,
  type SettingsSectionMeta,
} from "~/components/settings/sections";
import { preloadSectionPanel } from "./sectionLoader";

export interface SettingsNavProps {
  query: string;
  sections: readonly SettingsSectionMeta[];
  activeId: SettingsSectionId;
  onQuery$: QRL<(query: string) => void>;
  onSelect$: QRL<(id: SettingsSectionId) => void>;
}

/** Left rail: search field, grouped section buttons, empty state and preview note. */
export const SettingsNav = component$<SettingsNavProps>((props) => {
  const searchRef = useSignal<HTMLInputElement>();
  const groups = groupSettingsSections(props.sections);

  const clearSearch = $(() => {
    props.onQuery$("");
    searchRef.value?.focus();
  });

  return (
    <aside class="flex w-[228px] shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--surface-0)] max-sm:w-full max-sm:flex-none max-sm:border-r-0 max-sm:border-b">
      <div class="px-3 pb-2 pt-3 max-sm:pb-1.5 max-sm:pt-2.5">
        <div class="relative">
          <Icon
            name="search"
            size={13}
            class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)]"
          />
          <input
            ref={searchRef}
            type="text"
            inputMode="search"
            value={props.query}
            placeholder="Search settings"
            aria-label="Search settings"
            autoComplete="off"
            onInput$={(_, el) => props.onQuery$(el.value)}
            class={cx(
              "h-8 w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-1)] pl-8 pr-7 text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] transition-colors duration-150 hover:border-[var(--border-strong)] focus:border-[var(--accent-border)]",
              focusRing,
            )}
          />
          {props.query ? (
            <button
              type="button"
              aria-label="Clear search"
              title="Clear search"
              onClick$={() => clearSearch()}
              class="absolute right-1.5 top-1/2 inline-flex size-5 -translate-y-1/2 items-center justify-center rounded-full text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            >
              <Icon name="x" size={11} />
            </button>
          ) : null}
        </div>
      </div>

      <nav
        aria-label="Settings sections"
        class="min-h-0 flex-1 overflow-y-auto px-2 pb-3 max-sm:flex max-sm:flex-none max-sm:items-center max-sm:gap-1 max-sm:overflow-x-auto max-sm:overflow-y-hidden max-sm:whitespace-nowrap max-sm:border-t max-sm:border-[var(--border-subtle)] max-sm:px-2 max-sm:py-1.5"
      >
        {groups.map((group) => (
          <div key={group.id} class="max-sm:flex max-sm:items-center max-sm:gap-1">
            <div class="mb-1 mt-2.5 px-2.5 text-[11px] font-semibold leading-none text-[var(--text-secondary)] max-sm:hidden">
              {group.label}
            </div>
            <div class="flex flex-col gap-0.5 max-sm:flex-row max-sm:items-center max-sm:gap-1">
              {group.items.map((item) => {
                const isActive = props.activeId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={isActive ? "page" : undefined}
                    data-settings-section={item.id}
                    onMouseEnter$={() => preloadSectionPanel(item.id)}
                    onFocus$={() => preloadSectionPanel(item.id)}
                    onClick$={() => props.onSelect$(item.id)}
                    class={cx(
                      "flex min-h-8 w-full shrink-0 items-center gap-2 rounded-[var(--radius-sm)] px-2.5 py-1 text-left text-[12.5px] leading-tight transition-colors duration-150 max-sm:w-auto",
                      focusRing,
                      isActive
                        ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent-text)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
                    )}
                  >
                    <Icon
                      name={item.icon}
                      size={14}
                      class={cx(
                        "shrink-0",
                        isActive
                          ? "text-[var(--accent-text)]"
                          : "text-[var(--text-tertiary)]",
                      )}
                    />
                    <span class="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}

        {groups.length === 0 ? (
          <div class="px-2.5 py-4 text-[12px] leading-relaxed text-[var(--text-tertiary)] max-sm:flex max-sm:items-center max-sm:gap-2 max-sm:py-1">
            <span>No sections match “{props.query.trim()}”.</span>
            <button
              type="button"
              onClick$={() => clearSearch()}
              class="font-medium text-[var(--accent-text)] underline decoration-[var(--accent-border)] underline-offset-2 hover:decoration-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            >
              Clear search
            </button>
          </div>
        ) : null}
      </nav>

      <div class="hidden border-t border-[var(--border-subtle)] px-3.5 py-2.5 text-[10.5px] leading-snug text-[var(--text-tertiary)] sm:block">
        Settings are stored in this browser. No network request is made.
      </div>
    </aside>
  );
});
