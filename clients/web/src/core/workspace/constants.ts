/* Workspace/company constants shared by domain, adapters and mock backend. */
import type { WorkspaceChannelKind, WorkspaceCreateChannelKind, WorkspaceTone } from "./types";

export const WORKSPACE_SCHEMA = 1 as const;
export const DEFAULT_WORKSPACE_ID = "chat";
export const DEFAULT_OWNER_ID = "alex";
export const WORKSPACE_NAME_MIN = 2;
export const WORKSPACE_NAME_MAX = 40;
export const WORKSPACE_ICON_MAX = 2;
export const WORKSPACE_CHANNEL_NAME_MIN = 2;
export const WORKSPACE_CHANNEL_NAME_MAX = 32;
export const WORKSPACE_CHANNEL_TOPIC_MAX = 160;

export const WORKSPACE_TONES: readonly WorkspaceTone[] = [
  "accent",
  "success",
  "warning",
  "danger",
  "neutral",
];

export const WORKSPACE_CHANNEL_KINDS: readonly WorkspaceChannelKind[] = [
  "text",
  "voice",
  "forum",
  "document",
  "dm",
];

export const CREATABLE_CHANNEL_KINDS: readonly WorkspaceCreateChannelKind[] = [
  "text",
  "voice",
  "forum",
  "document",
];

export const CHANNEL_CATEGORY_BY_KIND: Record<WorkspaceChannelKind, string> = {
  text: "Channels",
  voice: "Voice",
  forum: "Forum",
  document: "Documents",
  dm: "Direct Messages",
};

export const DEFAULT_CHANNEL_KIND: WorkspaceCreateChannelKind = "text";

/** Fixed deterministic fallback timestamp for seeded/legacy records. */
export const WORKSPACE_SEED_ISO = "2026-11-20T09:00:00.000Z";

