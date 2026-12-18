import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Button } from "~/components/ui/Button";
import { Input } from "~/components/ui/Input";
import { ROLE_LABELS, type RoleId } from "~/core/permissions";
import { PanelCard } from "../shared";
import { confirmBox } from "./confirmBox";

export interface DeleteWorkspaceCardProps {
  actorRole: RoleId;
  isOwner: boolean;
  workspaceName: string;
  confirmName: string;
  confirming: boolean;
  nameMatches: boolean;
  onStart$: QRL<() => void>;
  onCancel$: QRL<() => void>;
  onConfirmName$: QRL<(value: string) => void>;
  onConfirm$: QRL<() => void>;
}

/** Owner-only delete request with typed workspace-name confirmation (mock only). */
export const DeleteWorkspaceCard = component$<DeleteWorkspaceCardProps>((props) => (
  <PanelCard
    title="Delete workspace"
    description="Permanently remove the workspace, its channels and messages. This is a preview, so nothing is actually deleted."
  >
    {!props.confirming ? (
      <div class="flex flex-wrap items-center gap-2.5">
        <Button
          class="h-auto! min-h-8 max-w-full shrink! whitespace-normal! py-1 text-center leading-tight"
          variant="danger"
          size="sm"
          disabled={!props.isOwner}
          onClick$={() => props.onStart$()}
        >
          <Icon name="trash-2" size={13} />
          Delete workspace
        </Button>
        <p class="m-0 max-w-[44ch] text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
          {props.isOwner
            ? "You'll be asked to type the workspace name before the mock deletion step is confirmed."
            : `Disabled while previewing ${ROLE_LABELS[props.actorRole]}. Only the Owner can request deletion.`}
        </p>
      </div>
    ) : (
      <div role="group" aria-label="Confirm workspace deletion" class={confirmBox}>
        <p class="m-0 text-[12.5px] leading-relaxed text-[var(--text-primary)]">
          This is a preview: nothing will be deleted and no data leaves this browser. Confirming
          only logs a mock deletion request in the audit log.
        </p>
        <Input
          label={`Type ${props.workspaceName} to confirm`}
          value={props.confirmName}
          onValue$={(value) => props.onConfirmName$(value)}
          placeholder={props.workspaceName}
          maxLength={48}
          hint="The confirm button unlocks when the name matches exactly."
          class="max-w-[320px]"
        />
        <div class="flex flex-wrap items-center gap-2">
          <Button class="h-auto! min-h-8 max-w-full shrink! whitespace-normal! py-1 text-center leading-tight" variant="ghost" size="sm" onClick$={() => props.onCancel$()}>
            Cancel
          </Button>
          <Button
          class="h-auto! min-h-8 max-w-full shrink! whitespace-normal! py-1 text-center leading-tight"
            variant="danger"
            size="sm"
            disabled={!props.nameMatches}
            onClick$={() => props.onConfirm$()}
          >
            Confirm deletion
          </Button>
        </div>
      </div>
    )}
  </PanelCard>
));
