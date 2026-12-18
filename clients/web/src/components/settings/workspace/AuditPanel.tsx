import { component$ } from "@qwik.dev/core";
import { usePreviewRole, useWorkspaceState } from "~/data/permissions/qwik";
import { AuditPanelView } from "./AuditPanelView";
import type { PanelProps } from "./shared";

/** Wrapper supplying persisted workspace audit entries and preview role. */
export const AuditPanel = component$<PanelProps>((props) => {
  const state = useWorkspaceState();
  const role = usePreviewRole();

  return <AuditPanelView class={props.class} state={state.value} role={role.value} />;
});
