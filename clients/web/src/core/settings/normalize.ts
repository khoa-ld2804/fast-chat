/* Yes/unknown normalization helpers for persisted personal settings. */
import {
  DEFAULT_SETTINGS,
  type DmPolicy,
  type PresenceStatus,
  type SettingsState,
} from "./types";

const PRESENCE_STATUSES = new Set<string>(["online", "idle", "dnd", "offline"]);
const DM_POLICIES = new Set<string>(["everyone", "members", "nobody"]);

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
  return typeof value === "string" && PRESENCE_STATUSES.has(value);
}

export function isDmPolicy(value: unknown): value is DmPolicy {
  return typeof value === "string" && DM_POLICIES.has(value);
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
