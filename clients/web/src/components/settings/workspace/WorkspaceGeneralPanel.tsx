import { $, component$ } from "@qwik.dev/core";
import {
  updateWorkspaceGeneral,
  type WorkspaceGeneralDraft,
} from "~/core/permissions";
import {
  saveWorkspaceState,
  usePreviewRole,
  useWorkspaceState,
} from "~/data/permissions/qwik";
import type { MutationFeedback } from "./shared";
import { WorkspaceGeneralPanelView } from "./WorkspaceGeneralPanelView";
import type { PanelProps } from "./shared";

/** Wrapper supplying persisted workspace state and preview role to the general view. */
export const WorkspaceGeneralPanel = component$<PanelProps>((props) => {
  const state = useWorkspaceState();
  const role = usePreviewRole();

  const save = $((draft: WorkspaceGeneralDraft): MutationFeedback => {
    const result = updateWorkspaceGeneral(state.value, role.value, draft);
    if (!result.ok) return { ok: false, error: result.error };
    if (result.changed) state.value = saveWorkspaceState(result.state);
    return { ok: true, changed: result.changed };
  });

  return (
    <WorkspaceGeneralPanelView
      class={props.class}
      state={state.value}
      role={role.value}
      onSave$={save}
    />
  );
});
