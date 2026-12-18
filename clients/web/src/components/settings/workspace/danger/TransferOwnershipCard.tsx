import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Button } from "~/components/ui/Button";
import { cx } from "~/components/ui/cx";
import { ROLE_LABELS, type RoleId, type WorkspaceMember } from "~/core/permissions";
import { PanelCard, selectClass } from "../shared";
import { confirmBox } from "./confirmBox";

export interface TransferOwnershipCardProps {
  actorRole: RoleId;
  isOwner: boolean;
  ownerName: string;
  candidates: readonly WorkspaceMember[];
  effectiveTarget: string;
  target: WorkspaceMember | undefined;
  confirming: boolean;
  selectId: string;
  onTargetChange$: QRL<(memberId: string) => void>;
  onReview$: QRL<() => void>;
  onCancel$: QRL<() => void>;
  onConfirm$: QRL<() => void>;
}

/** Owner transfer select + guarded review step. */
export const TransferOwnershipCard = component$<TransferOwnershipCardProps>((props) => (
  <PanelCard
    title="Transfer ownership"
    description="Move workspace ownership to another member. They become Owner with full control; the current Owner becomes Admin."
  >
    <label
      for={props.selectId}
      class="text-[12.5px] leading-none font-medium text-[var(--text-primary)]"
    >
      New owner
    </label>
    <div class="relative mt-1.5 max-w-[300px]">
      <select
        id={props.selectId}
        value={props.effectiveTarget}
        disabled={!props.isOwner}
        onChange$={(event) => props.onTargetChange$((event.target as HTMLSelectElement).value)}
        class={cx(selectClass, "h-9")}
      >
        <option value="" selected={props.effectiveTarget === ""}>
          Choose a member
        </option>
        {props.candidates.map((member) => (
          <option
            key={member.id}
            value={member.id}
            selected={member.id === props.effectiveTarget}
          >
            {`${member.name} (${ROLE_LABELS[member.role]})`}
          </option>
        ))}
      </select>
      <Icon
        name="chevron-down"
        size={12}
        class="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-[var(--text-tertiary)]"
      />
    </div>

    <div class="mt-3 flex flex-wrap items-center gap-2">
      <Button
          class="h-auto! min-h-8 max-w-full shrink! whitespace-normal! py-1 text-center leading-tight"
        variant="secondary"
        size="sm"
        disabled={!props.isOwner || !props.target}
        onClick$={() => props.onReview$()}
      >
        Review transfer
      </Button>
      {!props.isOwner ? (
        <p class="m-0 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
          Disabled while previewing {ROLE_LABELS[props.actorRole]}. Ownership transfer is limited
          to the Owner.
        </p>
      ) : !props.target ? (
        <p class="m-0 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
          Pick a member to review the transfer.
        </p>
      ) : null}
    </div>

    {props.isOwner && props.confirming && props.target ? (
      <div role="group" aria-label="Confirm ownership transfer" class={confirmBox}>
        <p class="m-0 text-[12.5px] leading-relaxed text-[var(--text-primary)]">
          Transfer ownership to <strong class="font-semibold">{props.target.name}</strong>? They
          become the Owner with full control, including deletion. {props.ownerName} becomes an
          Admin.
        </p>
        <p class="m-0 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
          Preview only: this updates the mock roles in this browser. Reset preview data below to
          undo it.
        </p>
        <div class="flex flex-wrap items-center gap-2">
          <Button class="h-auto! min-h-8 max-w-full shrink! whitespace-normal! py-1 text-center leading-tight" variant="ghost" size="sm" onClick$={() => props.onCancel$()}>
            Cancel
          </Button>
          <Button class="h-auto! min-h-8 max-w-full shrink! whitespace-normal! py-1 text-center leading-tight" variant="danger" size="sm" onClick$={() => props.onConfirm$()}>
            Confirm transfer
          </Button>
        </div>
      </div>
    ) : null}
  </PanelCard>
));
