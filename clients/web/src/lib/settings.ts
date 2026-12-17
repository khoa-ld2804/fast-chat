/* Per-user runtime settings (preview) + composer send strategy factory.
 * Persisted under `chat.settings.v1`. Appearance prefs stay in their own keys
 * (`chat.design`, `chat.mode`, `chat.palette`, `chat.cursor.v2`); workspace
 * permissions stay in `chat.workspace.v1` / `chat.preview.role`.
 * SSR-safe: localStorage/window are only touched inside browser guards.
 */
import { isBrowser, useSignal, useVisibleTask$, type Signal } from "@qwik.dev/core";
import type { SendModeId } from "./send-strategy";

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

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function readString(value: unknown, fallback: string, max: number): string {
  return typeof value === "string" ? value.slice(0, max) : fallback;
}

function readBool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

export function isPresenceStatus(value: unknown): value is PresenceStatus {
  return value === "online" || value === "idle" || value === "dnd" || value === "offline";
}

export function isDmPolicy(value: unknown): value is DmPolicy {
  return value === "everyone" || value === "members" || value === "nobody";
}

/** Strip a leading @, lowercase, and keep handle-safe characters. */
export function normalizeHandle(raw: string, fallback: string): string {
  const cleaned = raw
    .trim()
    .replace(/^@+/, "")
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, "")
    .slice(0, 32);
  return cleaned || fallback;
}

export function normalizeSettings(raw: unknown): SettingsState {
  const root = asRecord(raw);
  const profile = asRecord(root.profile);
  const notifications = asRecord(root.notifications);
  const privacy = asRecord(root.privacy);
  const advanced = asRecord(root.advanced);

  const d: SettingsState = DEFAULT_SETTINGS;
  const displayName = readString(profile.displayName, d.profile.displayName, 48);
  const handle = normalizeHandle(
    readString(profile.handle, d.profile.handle, 40),
    d.profile.handle,
  );

  return {
    profile: {
      displayName: displayName.trim() ? displayName : d.profile.displayName,
      handle,
      bio: readString(profile.bio, d.profile.bio, 160),
      presence: isPresenceStatus(profile.presence) ? profile.presence : d.profile.presence,
      statusNote: readString(profile.statusNote, d.profile.statusNote, 80),
    },
    notifications: {
      directMessages: readBool(notifications.directMessages, d.notifications.directMessages),
      mentions: readBool(notifications.mentions, d.notifications.mentions),
      messageSounds: readBool(notifications.messageSounds, d.notifications.messageSounds),
      desktopAlerts: readBool(notifications.desktopAlerts, d.notifications.desktopAlerts),
      weeklyDigest: readBool(notifications.weeklyDigest, d.notifications.weeklyDigest),
    },
    privacy: {
      readReceipts: readBool(privacy.readReceipts, d.privacy.readReceipts),
      typingIndicators: readBool(privacy.typingIndicators, d.privacy.typingIndicators),
      showPresence: readBool(privacy.showPresence, d.privacy.showPresence),
      dmPolicy: isDmPolicy(privacy.dmPolicy) ? privacy.dmPolicy : d.privacy.dmPolicy,
    },
    advanced: {
      telemetry: readBool(advanced.telemetry, d.advanced.telemetry),
      autoDownload: readBool(advanced.autoDownload, d.advanced.autoDownload),
      developerMode: readBool(advanced.developerMode, d.advanced.developerMode),
    },
  };
}

export function parseSettings(json: string | null): SettingsState {
  if (!json) return normalizeSettings(null);
  try {
    return normalizeSettings(JSON.parse(json));
  } catch {
    return normalizeSettings(null);
  }
}

export function loadSettings(): SettingsState {
  if (!isBrowser) return normalizeSettings(null);
  try {
    return parseSettings(localStorage.getItem(SETTINGS_STORAGE_KEY));
  } catch {
    return normalizeSettings(null);
  }
}

/** Persist, notify listeners, and mirror cross-tab updates via storage events. */
export function saveSettings(settings: SettingsState): SettingsState {
  const normalized = normalizeSettings(settings);
  if (!isBrowser) return normalized;
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    /* Storage can be unavailable; the live event still notifies this tab. */
  }
  window.dispatchEvent(
    new CustomEvent<SettingsState>(SETTINGS_EVENT, { detail: normalized }),
  );
  return normalized;
}

/** Deep-merge a partial patch onto the stored settings and persist. */
export function updateSettings(patch: SettingsPatch): SettingsState {
  const current = loadSettings();
  return saveSettings({
    profile: { ...current.profile, ...(patch.profile ?? {}) },
    notifications: { ...current.notifications, ...(patch.notifications ?? {}) },
    privacy: { ...current.privacy, ...(patch.privacy ?? {}) },
    advanced: { ...current.advanced, ...(patch.advanced ?? {}) },
  });
}

export function resetSettings(): SettingsState {
  return saveSettings(normalizeSettings(null));
}

/** Reactive settings shared by panels via events + storage (SSR default first). */
export function useSettings(): Signal<SettingsState> {
  const settings = useSignal<SettingsState>(normalizeSettings(null));
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    if (!isBrowser) return;
    const sync = (next?: SettingsState) => {
      settings.value = next ?? loadSettings();
    };
    sync();
    const onSettings = (event: Event) => {
      sync(normalizeSettings((event as CustomEvent<unknown>).detail));
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key !== SETTINGS_STORAGE_KEY) return;
      settings.value = parseSettings(event.newValue);
    };
    window.addEventListener(SETTINGS_EVENT, onSettings);
    window.addEventListener("storage", onStorage);
    cleanup(() => {
      window.removeEventListener(SETTINGS_EVENT, onSettings);
      window.removeEventListener("storage", onStorage);
    });
  });
  return settings;
}

/* Send strategy lives in product-safe ~/lib/send-strategy; re-exported here for preview callers. */
export {
  SEND_STRATEGIES,
  createSendStrategy,
  type SendKeyInput,
  type SendStrategy,
} from "./send-strategy";
