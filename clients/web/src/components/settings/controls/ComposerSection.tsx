import { component$, type QRL } from "@qwik.dev/core";
import { cx } from "~/components/ui/cx";
import type { SendModeId } from "~/core/appearance/design";
import { SwitchPill, sectionLabel, switchRow } from "./shared";

export interface ComposerSectionProps {
  sendMode: SendModeId;
  onChange$: QRL<(mode: SendModeId) => void>;
}

/** "Press Enter to send" switch (editor mode flips Enter/Shift+Enter behavior). */
export const ComposerSection = component$<ComposerSectionProps>((props) => {
  const enterSends = props.sendMode === "enter";
  return (
    <div>
      <h4 class={sectionLabel}>Composer</h4>
      <button
        type="button"
        role="switch"
        aria-checked={enterSends}
        onClick$={() => props.onChange$(enterSends ? "editor" : "enter")}
        class={cx("mt-2", switchRow)}
      >
        <span class="min-w-0">
          <span class="block text-[11.5px] font-semibold leading-tight text-[var(--text-primary)]">
            Press Enter to send
          </span>
          <span class="mt-0.5 block text-[9.5px] leading-snug text-[var(--text-tertiary)]">
            {enterSends
              ? "Shift+Enter adds a new line."
              : "Enter adds a new line — use the Send button or Ctrl/⌘+Enter."}
          </span>
        </span>
        <SwitchPill on={enterSends} />
      </button>
    </div>
  );
});
