import { component$, useComputed$, useId, useSignal, useTask$ } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Button } from "~/components/ui/Button";
import { Input } from "~/components/ui/Input";
import { cx } from "~/components/ui/cx";
import {
  ROLE_LABELS,
  requestDeleteWorkspace,
  resetWorkspaceState,
  saveWorkspaceState,
  transferOwnership,
  usePreviewRole,
  useWorkspaceState,
} from "~/lib/permissions";
import {
  PanelCard,
  PanelHeader,
  PanelNotice,
  StatusLine,
  selectClass,
  type PanelProps,
} from "./shared";

const confirmBox =
  "mt-3 flex flex-col gap-3 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--surface-2)] p-3.5";

/** Owner-only transfer + delete flows and a preview-data reset. Mock only: nothing is deleted. */
export const DangerZonePanel = component$<PanelProps>((props) => {
  const state = useWorkspaceState();
  const role = usePreviewRole();
  const targetSelectId = useId();

  const transferTarget = useSignal("");
  const confirmTransfer = useSignal(false);
  const confirmDelete = useSignal(false);
  const confirmName = useSignal("");
  const resetConfirm = useSignal(false);
  const feedback = useSignal("");
  const feedbackError = useSignal(false);

  const isOwner = useComputed$(() => role.value === "owner");
  const ownerName = useComputed$(
    () => state.value.members.find((member) => member.role === "owner")?.name ?? "the current Owner",
  );
  const candidates = useComputed$(() =>
    state.value.members.filter((member) => member.role !== "owner"),
  );
  const effectiveTarget = useComputed$(() =>
    candidates.value.some((member) => member.id === transferTarget.value)
      ? transferTarget.value
      : "",
  );
  const target = useComputed$(() =>
    candidates.value.find((member) => member.id === effectiveTarget.value),
  );
  const workspaceName = useComputed$(() => state.value.general.name);
  const nameMatches = useComputed$(
    () =>
      workspaceName.value.length > 0 && confirmName.value.trim() === workspaceName.value,
  );

  // Close open confirm steps whenever the preview role or target list changes.
  useTask$(({ track }) => {
    track(() => role.value);
    confirmTransfer.value = false;
    confirmDelete.value = false;
    confirmName.value = "";
    resetConfirm.value = false;
  });

  useTask$(({ track }) => {
    const targetId = track(() => effectiveTarget.value);
    if (!targetId) confirmTransfer.value = false;
  });

  return (
    <div class={cx("flex flex-col gap-5", props.class)}>
      <PanelHeader
        title="Danger zone"
        description="Transfer ownership or request workspace deletion. Both actions are guarded and stay inside this preview."
      />

      {!isOwner.value ? (
        <PanelNotice
          tone="locked"
          title="Owner-only controls"
          message={`Only the workspace Owner can transfer ownership or delete the workspace. You're previewing ${ROLE_LABELS[role.value]}, so these actions are disabled. Switch the preview role to Owner to try them.`}
        />
      ) : null}

      <StatusLine message={feedback.value} tone={feedbackError.value ? "error" : "ok"} />

      <PanelCard
        title="Transfer ownership"
        description="Move workspace ownership to another member. They become Owner with full control; the current Owner becomes Admin."
      >
        <label
          for={targetSelectId}
          class="text-[12.5px] leading-none font-medium text-[var(--text-primary)]"
        >
          New owner
        </label>
        <div class="relative mt-1.5 max-w-[300px]">
          <select
            id={targetSelectId}
            value={effectiveTarget.value}
            disabled={!isOwner.value}
            onChange$={(event) => {
              transferTarget.value = (event.target as HTMLSelectElement).value;
              confirmTransfer.value = false;
            }}
            class={cx(selectClass, "h-9")}
          >
            <option value="">Choose a member</option>
            {candidates.value.map((member) => (
              <option key={member.id} value={member.id}>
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
            variant="secondary"
            size="sm"
            disabled={!isOwner.value || !target.value}
            onClick$={() => {
              confirmDelete.value = false;
              confirmTransfer.value = true;
            }}
          >
            Review transfer
          </Button>
          {!isOwner.value ? (
            <p class="m-0 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
              Disabled while previewing {ROLE_LABELS[role.value]}. Ownership transfer is limited to
              the Owner.
            </p>
          ) : !target.value ? (
            <p class="m-0 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
              Pick a member to review the transfer.
            </p>
          ) : null}
        </div>

        {isOwner.value && confirmTransfer.value && target.value ? (
          <div role="group" aria-label="Confirm ownership transfer" class={confirmBox}>
            <p class="m-0 text-[12.5px] leading-relaxed text-[var(--text-primary)]">
              Transfer ownership to <strong class="font-semibold">{target.value.name}</strong>?
              They become the Owner with full control, including deletion. {ownerName.value}{" "}
              becomes an Admin.
            </p>
            <p class="m-0 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
              Preview only: this updates the mock roles in this browser. Reset preview data below
              to undo it.
            </p>
            <div class="flex flex-wrap items-center gap-2">
              <Button variant="ghost" size="sm" onClick$={() => (confirmTransfer.value = false)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick$={() => {
                  const chosen = target.value;
                  if (!chosen) return;
                  const previousOwnerName = ownerName.value;
                  const result = transferOwnership(state.value, role.value, chosen.id);
                  confirmTransfer.value = false;
                  transferTarget.value = "";
                  if (!result.ok) {
                    feedbackError.value = true;
                    feedback.value = result.error ?? "Couldn't transfer ownership.";
                    return;
                  }
                  state.value = saveWorkspaceState(result.state);
                  feedbackError.value = false;
                  feedback.value = `${chosen.name} is now the workspace Owner. ${previousOwnerName} is now an Admin.`;
                }}
              >
                Confirm transfer
              </Button>
            </div>
          </div>
        ) : null}
      </PanelCard>

      <PanelCard
        title="Delete workspace"
        description="Permanently remove the workspace, its channels and messages. This is a preview, so nothing is actually deleted."
      >
        {!confirmDelete.value ? (
          <div class="flex flex-wrap items-center gap-2.5">
            <Button
              variant="danger"
              size="sm"
              disabled={!isOwner.value}
              onClick$={() => {
                confirmTransfer.value = false;
                confirmName.value = "";
                confirmDelete.value = true;
              }}
            >
              <Icon name="trash-2" size={13} />
              Delete workspace
            </Button>
            <p class="m-0 max-w-[44ch] text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
              {isOwner.value
                ? "You'll be asked to type the workspace name before the mock deletion step is confirmed."
                : `Disabled while previewing ${ROLE_LABELS[role.value]}. Only the Owner can request deletion.`}
            </p>
          </div>
        ) : (
          <div role="group" aria-label="Confirm workspace deletion" class={confirmBox}>
            <p class="m-0 text-[12.5px] leading-relaxed text-[var(--text-primary)]">
              This is a preview: nothing will be deleted and no data leaves this browser.
              Confirming only logs a mock deletion request in the audit log.
            </p>
            <Input
              label={`Type ${workspaceName.value} to confirm`}
              value={confirmName.value}
              onValue$={(value) => {
                confirmName.value = value;
              }}
              placeholder={workspaceName.value}
              maxLength={48}
              hint="The confirm button unlocks when the name matches exactly."
              class="max-w-[320px]"
            />
            <div class="flex flex-wrap items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick$={() => {
                  confirmDelete.value = false;
                  confirmName.value = "";
                }}
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={!nameMatches.value}
                onClick$={() => {
                  const result = requestDeleteWorkspace(state.value, role.value, confirmName.value);
                  if (!result.ok) {
                    feedbackError.value = true;
                    feedback.value = result.error ?? "Couldn't confirm deletion.";
                    return;
                  }
                  state.value = saveWorkspaceState(result.state);
                  confirmDelete.value = false;
                  confirmName.value = "";
                  feedbackError.value = false;
                  feedback.value =
                    "Deletion confirmed in the preview. Nothing was deleted: the workspace and its data are untouched.";
                }}
              >
                Confirm deletion
              </Button>
            </div>
          </div>
        )}
      </PanelCard>

      <PanelCard
        title="Reset preview data"
        description="Restore workspace profile, roles, permissions, overrides, members, invites and the audit log to the original mock values. Your preview role is kept."
      >
        {!resetConfirm.value ? (
          <div class="flex flex-wrap items-center gap-2.5">
            <Button variant="secondary" size="sm" onClick$={() => (resetConfirm.value = true)}>
              Reset workspace preview
            </Button>
            <p class="m-0 max-w-[44ch] text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
              Available in every preview role. Discards all saved workspace edits in this browser.
            </p>
          </div>
        ) : (
          <div role="group" aria-label="Confirm resetting preview data" class={confirmBox}>
            <p class="m-0 text-[12.5px] leading-relaxed text-[var(--text-primary)]">
              Discard all preview changes and restore the original mock workspace, roles, members,
              invites and audit log?
            </p>
            <div class="flex flex-wrap items-center gap-2">
              <Button variant="ghost" size="sm" onClick$={() => (resetConfirm.value = false)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick$={() => {
                  state.value = resetWorkspaceState();
                  resetConfirm.value = false;
                  confirmDelete.value = false;
                  confirmTransfer.value = false;
                  confirmName.value = "";
                  transferTarget.value = "";
                  feedbackError.value = false;
                  feedback.value = "Workspace preview reset to the original mock defaults.";
                }}
              >
                Reset everything
              </Button>
            </div>
          </div>
        )}
      </PanelCard>

      <p class="m-0 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
        Preview only: no workspace, channel or member is removed, and no network request is made.
        The deletion confirmation only appends an audit entry.
      </p>
    </div>
  );
});
