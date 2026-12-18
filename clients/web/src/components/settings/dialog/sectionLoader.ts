import type { Component } from "@qwik.dev/core";
import { isSettingsSectionId, type SettingsSectionId } from "~/components/settings/sections";

export type SectionPanelComponent = Component<{ class?: string }>;

/* Every section except Account is loaded on demand (per-section dynamic import)
 * so opening Settings only pays for the active section. Account stays eager
 * because it is the default/first paint. Vite/Qwik split each import into its
 * own chunk; hovering/focusing a nav item warms it early. */
export async function loadSectionPanel(
  id: SettingsSectionId,
): Promise<SectionPanelComponent | null> {
  switch (id) {
    case "appearance":
      return (await import("~/components/settings/personal/AppearancePanel")).AppearancePanel;
    case "composer":
      return (await import("~/components/settings/personal/ComposerPanel")).ComposerPanel;
    case "notifications":
      return (await import("~/components/settings/personal/NotificationsPanel")).NotificationsPanel;
    case "privacy":
      return (await import("~/components/settings/personal/PrivacyPanel")).PrivacyPanel;
    case "security":
      return (await import("~/components/settings/security/SecurityPanel")).SecurityPanel;
    case "advanced":
      return (await import("~/components/settings/personal/AdvancedPanel")).AdvancedPanel;
    case "general":
      return (await import("~/components/settings/workspace/WorkspaceGeneralPanel")).WorkspaceGeneralPanel;
    case "members":
      return (await import("~/components/settings/workspace/MembersPanel")).MembersPanel;
    case "permissions":
      return (await import("~/components/settings/workspace/PermissionsPanel")).PermissionsPanel;
    case "audit":
      return (await import("~/components/settings/workspace/AuditPanel")).AuditPanel;
    case "danger":
      return (await import("~/components/settings/workspace/DangerZonePanel")).DangerZonePanel;
    default:
      return null;
  }
}

/** Warm a section chunk on hover/focus without awaiting it. */
export function preloadSectionPanel(id: SettingsSectionId): void {
  if (!isSettingsSectionId(id) || id === "account") return;
  void loadSectionPanel(id);
}
