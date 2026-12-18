import { $, component$ } from "@qwik.dev/core";
import {
  parsePreviewRole,
  savePreviewRole,
  usePreviewRole,
} from "~/data/permissions/qwik";
import { WorkspaceRoleSwitcherView } from "./WorkspaceRoleSwitcherView";
import type { PanelProps } from "./shared";

/** Wrapper binding the preview-role selector to the persisted preview role. */
export const WorkspaceRoleSwitcher = component$<PanelProps>((props) => {
  const role = usePreviewRole();

  const setRole = $((raw: string) => {
    const next = parsePreviewRole(raw);
    role.value = next;
    savePreviewRole(next);
  });

  return <WorkspaceRoleSwitcherView class={props.class} role={role.value} onRoleChange$={setRole} />;
});
