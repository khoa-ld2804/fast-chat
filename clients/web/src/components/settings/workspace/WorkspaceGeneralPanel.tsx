import { $, component$ } from "@qwik.dev/core";
import type { WorkspaceGeneralDraft } from "~/core/permissions";
import {
  usePreviewRole,
  useWorkspaceState,
} from "~/data/permissions/qwik";
import { workspaceActions } from "~/data/workspace/qwik";
import type { MutationFeedback } from "./shared";
import { WorkspaceGeneralPanelView } from "./WorkspaceGeneralPanelView";
import type { PanelProps } from "./shared";

/** Wrapper binding the general/company panel to the active persisted workspace. */
export const WorkspaceGeneralPanel = component$<PanelProps>((props) => {
  const state = useWorkspaceState();
  const role = usePreviewRole();

  const save = $((draft: WorkspaceGeneralDraft): MutationFeedback => {
    const controller = workspaceActions();
    if (!controller) {
      return { ok: false, error: "Workspace settings are only available in the browser." };
    }
    const result = controller.updateGeneral(draft, role.value);
    if (!result.ok) return { ok: false, error: result.error };
    if (result.changed) state.value = result.snapshot.access;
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
