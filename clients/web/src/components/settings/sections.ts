import type { IconName } from "~/components/Icon";

export type SettingsGroupId = "personal" | "workspace";

export type SettingsSectionId =
  | "account"
  | "appearance"
  | "composer"
  | "notifications"
  | "privacy"
  | "advanced"
  | "general"
  | "members"
  | "permissions"
  | "audit"
  | "danger";

export interface SettingsSectionMeta {
  id: SettingsSectionId;
  group: SettingsGroupId;
  label: string;
  description: string;
  icon: IconName;
  /** Extra search terms beyond label + description. */
  keywords: readonly string[];
}

export const SETTINGS_GROUPS: readonly { id: SettingsGroupId; label: string }[] = [
  { id: "personal", label: "Personal" },
  { id: "workspace", label: "Workspace" },
];

export const SETTINGS_SECTIONS: readonly SettingsSectionMeta[] = [
  {
    id: "account",
    group: "personal",
    label: "Account & Profile",
    description: "Your display name, handle, bio and status. Changes save only when you press Save profile.",
    icon: "at-sign",
    keywords: ["profile", "name", "handle", "bio", "status", "presence", "avatar", "sign out"],
  },
  {
    id: "appearance",
    group: "personal",
    label: "Appearance",
    description: "Theme, corners, density, pointer size, language and motion. Applied instantly.",
    icon: "sun",
    keywords: ["theme", "palette", "color", "dark", "light", "corners", "radius", "density", "cursor", "language", "reduce motion"],
  },
  {
    id: "composer",
    group: "personal",
    label: "Composer & Messages",
    description: "Message layout, bubble style, timestamps and how Enter sends.",
    icon: "message-square",
    keywords: ["send", "enter", "layout", "bubbles", "stream", "timestamps", "composer"],
  },
  {
    id: "notifications",
    group: "personal",
    label: "Notifications",
    description: "Choose what pings you: direct messages, mentions, sounds and summaries.",
    icon: "bell",
    keywords: ["dms", "mentions", "sounds", "desktop", "alerts", "digest", "email"],
  },
  {
    id: "privacy",
    group: "personal",
    label: "Privacy & Safety",
    description: "Read receipts, typing indicators, presence and who can message you.",
    icon: "lock",
    keywords: ["read receipts", "typing", "presence", "direct messages", "safety", "block"],
  },
  {
    id: "advanced",
    group: "personal",
    label: "Advanced",
    description: "Diagnostics, downloads, developer tools and resetting preview preferences.",
    icon: "sliders",
    keywords: ["telemetry", "developer", "downloads", "reset", "about", "version"],
  },
  {
    id: "general",
    group: "workspace",
    label: "General",
    description: "Workspace name, icon and invite link.",
    icon: "settings",
    keywords: ["workspace", "name", "icon", "invite", "link"],
  },
  {
    id: "members",
    group: "workspace",
    label: "Members",
    description: "People in the workspace, their roles and pending invites.",
    icon: "users",
    keywords: ["people", "invite", "roles", "remove", "directory"],
  },
  {
    id: "permissions",
    group: "workspace",
    label: "Roles & Permissions",
    description: "Decide what each role can do and fine-tune channel overrides.",
    icon: "check-check",
    keywords: ["roles", "permissions", "moderator", "guest", "overrides", "access"],
  },
  {
    id: "audit",
    group: "workspace",
    label: "Audit",
    description: "Every workspace change made in this preview, newest first.",
    icon: "file-text",
    keywords: ["audit log", "history", "activity", "changes"],
  },
  {
    id: "danger",
    group: "workspace",
    label: "Danger zone",
    description: "Transfer ownership, request deletion or reset preview data.",
    icon: "alert-circle",
    keywords: ["delete", "transfer", "ownership", "reset", "owner"],
  },
];

const SECTION_IDS = new Set<string>(SETTINGS_SECTIONS.map((section) => section.id));

export function isSettingsSectionId(value: unknown): value is SettingsSectionId {
  return typeof value === "string" && SECTION_IDS.has(value);
}

export function getSettingsSection(id: SettingsSectionId): SettingsSectionMeta {
  return SETTINGS_SECTIONS.find((section) => section.id === id) ?? SETTINGS_SECTIONS[0]!;
}

/** Case-insensitive search over label, description and keywords. */
export function searchSettingsSections(query: string): SettingsSectionMeta[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...SETTINGS_SECTIONS];
  const tokens = q.split(/\s+/).filter(Boolean);
  return SETTINGS_SECTIONS.filter((section) => {
    const haystack = [section.label, section.description, ...section.keywords].join(" ").toLowerCase();
    return tokens.every((token) => haystack.includes(token));
  });
}
