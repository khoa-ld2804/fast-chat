import { $, component$ } from "@qwik.dev/core";
import { requestDeleteWorkspace, transferOwnership } from "~/core/permissions";
import {
  resetWorkspaceState,
  saveWorkspaceState,
  usePreviewRole,
  useWorkspaceState,
} from "~/data/permissions/qwik";
import { DangerZonePanelView } from "./DangerZonePanelView";
import type { MutationFeedback, PanelProps } from "./shared";

/** Wrapper connecting ownership, deletion and reset actions to persisted state. */
export const DangerZonePanel = component$<PanelProps>((props) => {
  const state = useWorkspaceState();
  const role = usePreviewRole();

  const transfer = $((memberId: string): MutationFeedback => {
    const result = transferOwnership(state.value, role.value, memberId);
    if (!result.ok) return { ok: false, error: result.error };
    state.value = saveWorkspaceState(result.state);
    return { ok: true, changed: result.changed };
  });

  const deleteWorkspace = $((confirmation: string): MutationFeedback => {
    const result = requestDeleteWorkspace(state.value, role.value, confirmation);
    if (!result.ok) return { ok: false, error: result.error };
    state.value = saveWorkspaceState(result.state);
    return { ok: true, changed: result.changed };
  });

  const reset = $(() => {
    state.value = resetWorkspaceState();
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
