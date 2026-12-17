/* Per-user runtime settings types, options and defaults (persisted at `chat.settings.v1`).
 * Appearance prefs stay in their own keys (`chat.design`, `chat.mode`, `chat.palette`,
 * `chat.cursor.v2`); workspace permissions stay in `chat.workspace.v1` / `chat.preview.role`.
 */

export const SETTINGS_STORAGE_KEY = "chat.settings.v1";
export const SETTINGS_EVENT = "chat:settings-change";

export type PresenceStatus = "online" | "idle" | "dnd" | "offline";
export type DmPolicy = "everyone" | "members" | "nobody";

export const PRESENCE_OPTIONS = [
  { id: "online", label: "Online", hint: "Available to chat" },
  { id: "idle", label: "Away", hint: "Away from keyboard" },
  { id: "dnd", label: "Do not disturb", hint: "Mute incoming notifications" },
  { id: "offline", label: "Invisible", hint: "Appear offline to others" },
] as const satisfies readonly { id: PresenceStatus; label: string; hint: string }[];

export const DM_POLICY_OPTIONS = [
  { id: "everyone", label: "Everyone", hint: "Anyone in the workspace can message you." },
  { id: "members", label: "Workspace members", hint: "Only people in your workspaces can message you." },
  { id: "nobody", label: "Nobody", hint: "Only people you message first can reach you." },
] as const satisfies readonly { id: DmPolicy; label: string; hint: string }[];

export const PRESENCE_LABELS: Record<PresenceStatus, string> = {
  online: "Online",
  idle: "Away",
  dnd: "Do not disturb",
  offline: "Invisible",
};

export interface ProfileSettings {
  displayName: string;
  handle: string;
  bio: string;
  presence: PresenceStatus;
  statusNote: string;
}

export interface NotificationSettings {
  directMessages: boolean;
  mentions: boolean;
  messageSounds: boolean;
  desktopAlerts: boolean;
  weeklyDigest: boolean;
}

export interface PrivacySettings {
  readReceipts: boolean;
  typingIndicators: boolean;
  showPresence: boolean;
  dmPolicy: DmPolicy;
}

export interface AdvancedSettings {
  telemetry: boolean;
  autoDownload: boolean;
  developerMode: boolean;
}

export interface SettingsState {
  profile: ProfileSettings;
  notifications: NotificationSettings;
  privacy: PrivacySettings;
  advanced: AdvancedSettings;
}

export interface SettingsPatch {
  profile?: Partial<ProfileSettings>;
  notifications?: Partial<NotificationSettings>;
  privacy?: Partial<PrivacySettings>;
  advanced?: Partial<AdvancedSettings>;
}

export const DEFAULT_SETTINGS: SettingsState = {
  profile: {
    displayName: "Alex Kim",
    handle: "alex",
    bio: "Design lead. Making chat feel calm and fast.",
    presence: "online",
    statusNote: "",
  },
  notifications: {
    directMessages: true,
    mentions: true,
    messageSounds: false,
    desktopAlerts: false,
    weeklyDigest: false,
  },
  privacy: {
    readReceipts: true,
    typingIndicators: true,
    showPresence: true,
    dmPolicy: "everyone",
  },
  advanced: {
    telemetry: false,
    autoDownload: true,
    developerMode: false,
  },
};
