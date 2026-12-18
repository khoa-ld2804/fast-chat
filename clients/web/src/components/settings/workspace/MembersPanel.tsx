import { $, component$ } from "@qwik.dev/core";
import {
  inviteMember,
  removeMember,
  revokeInvite,
  setMemberRole,
  type WorkspaceMember,
  type WorkspaceRole,
} from "~/core/permissions";
import {
  usePreviewRole,
  useWorkspaceState,
} from "~/data/permissions/qwik";
import { currentUser } from "~/data/permissions/fixtures";
import type { MutationFeedback } from "./shared";
import { persistWorkspaceAccess } from "./persist";
import { MembersPanelView } from "./MembersPanelView";
import type { PanelProps } from "./shared";

/** Wrapper connecting member mutations to persisted preview state. */
export const MembersPanel = component$<PanelProps>((props) => {
  const state = useWorkspaceState();
  const role = usePreviewRole();

  const changeRole = $(
    (member: WorkspaceMember, nextRole: WorkspaceRole): MutationFeedback => {
      const result = setMemberRole(state.value, role.value, member.id, nextRole);
      if (!result.ok) return { ok: false, error: result.error };
      if (result.changed) state.value = persistWorkspaceAccess(result.state);
      return { ok: true, changed: result.changed };
    },
  );

  const remove = $((memberId: string): MutationFeedback => {
    const result = removeMember(state.value, role.value, memberId);
    if (!result.ok) return { ok: false, error: result.error };
    state.value = persistWorkspaceAccess(result.state);
    return { ok: true, changed: result.changed };
  });

  const invite = $((email: string, nextRole: WorkspaceRole): MutationFeedback => {
    const result = inviteMember(state.value, role.value, email, nextRole);
    if (!result.ok) return { ok: false, error: result.error };
    state.value = persistWorkspaceAccess(result.state);
    return { ok: true, changed: result.changed };
  });

  const revoke = $((inviteId: string): MutationFeedback => {
    const result = revokeInvite(state.value, role.value, inviteId);
    if (!result.ok) return { ok: false, error: result.error };
    state.value = persistWorkspaceAccess(result.state);
    return { ok: true, changed: result.changed };
  });

  return (
    <MembersPanelView
      class={props.class}
      state={state.value}
      role={role.value}
      currentUserId={currentUser.id}
      onChangeRole$={changeRole}
      onRemoveMember$={remove}
      onInvite$={invite}
      onRevokeInvite$={revoke}
    />
  );
});
