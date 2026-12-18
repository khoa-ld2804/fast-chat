import { component$, type QRL } from "@qwik.dev/core";
import { cx, focusRing } from "~/components/ui/cx";
import { MESSAGE_LAYOUT_OPTIONS, type MessageLayoutId } from "~/core/appearance/design";
import { sectionLabel } from "./shared";

export interface LayoutSectionProps {
  messageLayout: MessageLayoutId;
  onChange$: QRL<(layout: MessageLayoutId) => void>;
}

/** Message layout picker (bubbles, flat stream, teams) with tiny structural previews. */
export const LayoutSection = component$<LayoutSectionProps>((props) => (
  <div>
    <h4 class={sectionLabel}>Message layout</h4>
    <div role="group" aria-label="Message layout" class="mt-2 grid grid-cols-2 gap-1.5">
      {MESSAGE_LAYOUT_OPTIONS.map((option) => {
        const active = props.messageLayout === option.id;
        const isBubbles = option.id === "bubbles";
        const isTeams = option.id === "teams";
        return (
          <button
            key={option.id}
            type="button"
            aria-pressed={active}
            title={option.blurb}
            onClick$={() => props.onChange$(option.id)}
            class={cx(
              "flex min-w-0 items-center gap-2 rounded-[var(--radius-md)] border px-2 py-1.5 text-left transition-colors duration-150",
              isTeams && "col-span-2",
              focusRing,
              active
                ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
                : "border-[var(--border-subtle)] bg-[var(--surface-0)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]",
            )}
          >
            <span
              aria-hidden="true"
              class={cx(
                "flex h-7 w-9 shrink-0 flex-col justify-center gap-[3px] rounded-[5px] border p-1",
                active
                  ? "border-[var(--accent-border)] bg-[var(--surface-0)]"
                  : "border-[var(--border-subtle)] bg-[var(--surface-1)]",
              )}
            >
              {isBubbles ? (
                <>
                  <span class="block h-[5px] w-5 self-start rounded-[2px] bg-[var(--text-tertiary)] opacity-70" />
                  <span class="block h-[5px] w-5 self-end rounded-[2px] bg-[var(--accent)]" />
                  <span class="block h-[5px] w-4 self-start rounded-[2px] bg-[var(--text-tertiary)] opacity-70" />
                </>
              ) : isTeams ? (
                <>
                  <span class="block h-[5px] w-5 self-start rounded-[2px] bg-[var(--text-tertiary)] opacity-70" />
                  <span class="block h-[5px] w-5 self-end rounded-[2px] bg-[var(--accent)]" />
                  <span class="block h-[5px] w-4 self-end rounded-[2px] bg-[var(--accent)] opacity-60" />
                </>
              ) : (
                <>
                  <span class="flex items-center gap-1">
                    <span class="block size-1.5 shrink-0 rounded-full bg-[var(--accent)]" />
                    <span class="block h-[3px] w-5 rounded-full bg-[var(--text-tertiary)] opacity-75" />
                  </span>
                  <span class="flex items-center gap-1">
                    <span class="block size-1.5 shrink-0 rounded-full bg-[var(--text-tertiary)] opacity-60" />
                    <span class="block h-[3px] w-5 rounded-full bg-[var(--text-tertiary)] opacity-75" />
                  </span>
                </>
              )}
            </span>
            <span class="min-w-0">
              <span class="block text-[11.5px] font-semibold leading-tight break-words">
                {option.label}
              </span>
              <span class="mt-0.5 block text-[9px] leading-tight break-words">{option.hint}</span>
              {isTeams && (
                <span class="mt-0.5 block text-[9px] leading-tight text-[var(--text-tertiary)]">
                  Your team right · other teams left
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  </div>
));
