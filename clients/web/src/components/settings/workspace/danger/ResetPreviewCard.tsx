import { component$, type QRL } from "@qwik.dev/core";
import { Button } from "~/components/ui/Button";
import { PanelCard } from "../shared";
import { confirmBox } from "./confirmBox";

export interface ResetPreviewCardProps {
  confirming: boolean;
  onStart$: QRL<() => void>;
  onCancel$: QRL<() => void>;
  onConfirm$: QRL<() => void>;
}

/** Two-step reset of all stored workspace preview data (preview role is kept). */
export const ResetPreviewCard = component$<ResetPreviewCardProps>((props) => (
  <PanelCard
    title="Reset preview data"
    description="Restore workspaces, channels, profile, roles, permissions, overrides, members, invites and the audit log to the original mock values. Your preview role is kept."
  >
    {!props.confirming ? (
      <div class="flex flex-wrap items-center gap-2.5">
        <Button class="h-auto! min-h-8 max-w-full shrink! whitespace-normal! py-1 text-center leading-tight" variant="secondary" size="sm" onClick$={() => props.onStart$()}>
          Reset workspace preview
        </Button>
        <p class="m-0 max-w-[44ch] text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
          Available in every preview role. Discards all saved workspace edits in this browser.
        </p>
      </div>
    ) : (
      <div role="group" aria-label="Confirm resetting preview data" class={confirmBox}>
        <p class="m-0 text-[12.5px] leading-relaxed text-[var(--text-primary)]">
          Discard all preview changes and restore the original mock workspaces, channels, roles,
          members, invites and audit log?
        </p>
        <div class="flex flex-wrap items-center gap-2">
          <Button class="h-auto! min-h-8 max-w-full shrink! whitespace-normal! py-1 text-center leading-tight" variant="ghost" size="sm" onClick$={() => props.onCancel$()}>
            Cancel
          </Button>
          <Button class="h-auto! min-h-8 max-w-full shrink! whitespace-normal! py-1 text-center leading-tight" variant="danger" size="sm" onClick$={() => props.onConfirm$()}>
            Reset everything
          </Button>
        </div>
      </div>
    )}
  </PanelCard>
));
