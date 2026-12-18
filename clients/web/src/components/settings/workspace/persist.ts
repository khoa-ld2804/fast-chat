/* Small bridge between settings panels and the workspace controller. */
import type { WorkspaceState } from "~/core/permissions";
import { workspaceActions } from "~/data/workspace/qwik";

/** Persist member/role/invite/audit state for the active workspace (and mirror legacy key). */
export function persistWorkspaceAccess(state: WorkspaceState): WorkspaceState {
  const controller = workspaceActions();
  return controller ? controller.saveAccess(state) : state;
}
