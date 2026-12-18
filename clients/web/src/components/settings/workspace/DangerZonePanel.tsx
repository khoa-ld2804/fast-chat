import { $, component$ } from "@qwik.dev/core";
import { requestDeleteWorkspace, transferOwnership } from "~/core/permissions";
import {
  usePreviewRole,
  useWorkspaceState,
} from "~/data/permissions/qwik";
import { workspaceActions } from "~/data/workspace/qwik";
import { DangerZonePanelView } from "./DangerZonePanelView";
import { persistWorkspaceAccess } from "./persist";
import type { MutationFeedback, PanelProps } from "./shared";

/** Wrapper connecting ownership, deletion and reset actions to persisted workspace state. */
export const DangerZonePanel = component$<PanelProps>((props) => {
  const state = useWorkspaceState();
  const role = usePreviewRole();

  const transfer = $((memberId: string): MutationFeedback => {
    const result = transferOwnership(state.value, role.value, memberId);
    if (!result.ok) return { ok: false, error: result.error };
    state.value = persistWorkspaceAccess(result.state);
    return { ok: true, changed: result.changed };
  });

  const deleteWorkspace = $((confirmation: string): MutationFeedback => {
    const result = requestDeleteWorkspace(state.value, role.value, confirmation);
    if (!result.ok) return { ok: false, error: result.error };
    const controller = workspaceActions();
    if (!controller) {
      return { ok: false, error: "Workspace deletion is only available in the browser." };
    }
    const deleted = controller.deleteWorkspace(controller.getSnapshot().activeWorkspaceId);
    if (!deleted.ok) return { ok: false, error: deleted.error };
    state.value = deleted.snapshot.access;
    return { ok: true, changed: true };
  });

  const reset = $(() => {
    const controller = workspaceActions();
    if (!controller) return;
    controller.reset();
    state.value = controller.getSnapshot().access;
  });

  return (
    <DangerZonePanelView
      class={props.class}
      state={state.value}
      role={role.value}
      onTransfer$={transfer}
      onRequestDelete$={deleteWorkspace}
      onReset$={reset}
    />
  );
});
