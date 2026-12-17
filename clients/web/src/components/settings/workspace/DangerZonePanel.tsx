import { $, component$, useComputed$, useId, useSignal, useTask$ } from "@qwik.dev/core";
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
import { PanelHeader, PanelNotice, StatusLine, type PanelProps } from "./shared";
import { DeleteWorkspaceCard } from "./danger/DeleteWorkspaceCard";
import { ResetPreviewCard } from "./danger/ResetPreviewCard";
import { TransferOwnershipCard } from "./danger/TransferOwnershipCard";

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
    () => workspaceName.value.length > 0 && confirmName.value.trim() === workspaceName.value,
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

  const setTarget = $((memberId: string) => {
    transferTarget.value = memberId;
    confirmTransfer.value = false;
  });

  const reviewTransfer = $(() => {
    confirmDelete.value = false;
    confirmTransfer.value = true;
  });

  const confirmTransferNow = $(() => {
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
  });

  const startDelete = $(() => {
    confirmTransfer.value = false;
    confirmName.value = "";
    confirmDelete.value = true;
  });

  const cancelDelete = $(() => {
    confirmDelete.value = false;
    confirmName.value = "";
  });

  const confirmDeleteNow = $(() => {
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
  });

  const confirmReset = $(() => {
    state.value = resetWorkspaceState();
    resetConfirm.value = false;
    confirmDelete.value = false;
    confirmTransfer.value = false;
    confirmName.value = "";
    transferTarget.value = "";
    feedbackError.value = false;
    feedback.value = "Workspace preview reset to the original mock defaults.";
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

      <TransferOwnershipCard
        actorRole={role.value}
        isOwner={isOwner.value}
        ownerName={ownerName.value}
        candidates={candidates.value}
        effectiveTarget={effectiveTarget.value}
        target={target.value}
        confirming={confirmTransfer.value}
        selectId={targetSelectId}
        onTargetChange$={setTarget}
        onReview$={reviewTransfer}
        onCancel$={() => {
          confirmTransfer.value = false;
        }}
        onConfirm$={confirmTransferNow}
      />

      <DeleteWorkspaceCard
        actorRole={role.value}
        isOwner={isOwner.value}
        workspaceName={workspaceName.value}
        confirmName={confirmName.value}
        confirming={confirmDelete.value}
        nameMatches={nameMatches.value}
        onStart$={startDelete}
        onCancel$={cancelDelete}
        onConfirmName$={(value) => {
          confirmName.value = value;
        }}
        onConfirm$={confirmDeleteNow}
      />

      <ResetPreviewCard
        confirming={resetConfirm.value}
        onStart$={() => {
          resetConfirm.value = true;
        }}
        onCancel$={() => {
          resetConfirm.value = false;
        }}
        onConfirm$={confirmReset}
      />

      <p class="m-0 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
        Preview only: no workspace, channel or member is removed, and no network request is made.
        The deletion confirmation only appends an audit entry.
      </p>
    </div>
  );
});
