/* Framework-agnostic chat domain and view-model types. Pure TS, no Qwik/DOM. */

export type PresenceState = "online" | "idle" | "dnd" | "offline";

export type Tone = "accent" | "success" | "warning" | "danger" | "neutral";

export interface ChatUser {
  id: string;
  name: string;
  handle?: string;
  role?: string;
  presence: PresenceState;
  statusNote?: string;
  tone?: Tone;
}

export type ConnectionState = "connected" | "reconnecting" | "offline";

export type AttachmentUploadStatus = "pending" | "ready" | "failed";

export interface ChatAttachment {
  id: string;
  kind: "image" | "file" | "voice";
  name: string;
  meta?: string;
  duration?: string;
  /** Upload lifecycle for optimistic local attachments (default ready for seeded files). */
  status?: AttachmentUploadStatus;
  /** Upload progress 0..100 while status is pending. */
  progress?: number;
  sizeBytes?: number;
  contentType?: string;
  /** Remote download URL (real backend attachments). */
  url?: string;
}

export interface ChatReaction {
  emoji: string;
  count: number;
  mine?: boolean;
}

export interface ChatReplyRef {
  author: string;
  text: string;
  /** Optional selected phrase when replying to a specific excerpt. */
  quote?: string;
}

export interface ChatThreadRef {
  count: number;
  lastAt: string;
  unread?: boolean;
  participantIds?: string[];
}

export interface ChatMessage {
  id: string;
  authorId: string;
  time: string;
  day?: string;
  /** ISO timestamp from the real backend (search corpus, edits). */
  createdAt?: string;
  /** Monotonic room sequence from the real backend. */
  roomSeq?: number;
  text: string;
  edited?: boolean;
  deleted?: boolean;
  pending?: boolean;
  failed?: boolean;
  replyTo?: ChatReplyRef | null;
  /** Optional id of the parent message for thread replies from the backend. */
  replyToId?: string;
  attachments?: ChatAttachment[];
  reactions?: ChatReaction[];
  thread?: ChatThreadRef | null;
  pinned?: boolean;
}

export type ChatRoomKind = "text" | "voice" | "dm" | "forum" | "document";

export interface ChatRoom {
  id: string;
  name: string;
  kind: ChatRoomKind;
  topic?: string;
  unread?: number;
  mentions?: number;
  muted?: boolean;
  userId?: string;
  memberCount?: number;
  memberIds?: string[];
}

export interface ChatCategory {
  id: string;
  label: string;
  rooms: ChatRoom[];
}

export interface ChatWorkspace {
  id: string;
  name: string;
  initials: string;
  tone: Tone;
  role?: "owner" | "admin" | "member";
  memberCount?: number;
  unread?: boolean;
}

export interface ChatThreadSummaryView {
  id: string;
  parentId: string;
  roomId: string;
  roomName: string;
  title: string;
  authorId: string;
  lastReplyAuthorId: string;
  count: number;
  lastAt: string;
  unread?: boolean;
  snippet: string;
}

export interface ChatSearchResultView {
  id: string;
  roomId: string;
  roomLabel: string;
  authorId: string;
  text: string;
  time: string;
}

export type SearchScope = "all" | "messages" | "files";

export interface ChatVoiceParticipant {
  user: ChatUser;
  muted?: boolean;
}

export type ChannelNotifyMode = "all" | "mentions" | "none";

/** Local copy of the preview settings section union (avoids importing Qwik contract). */
export type SettingsSectionId =
  | "account"
  | "appearance"
  | "composer"
  | "notifications"
  | "privacy"
  | "security"
  | "advanced"
  | "general"
  | "members"
  | "permissions"
  | "audit"
  | "danger";

export const SETTINGS_DEFAULT_SECTION: SettingsSectionId = "account";

export const SETTINGS_SECTION_IDS: readonly SettingsSectionId[] = [
  "account",
  "appearance",
  "composer",
  "notifications",
  "privacy",
  "security",
  "advanced",
  "general",
  "members",
  "permissions",
  "audit",
  "danger",
];

export function isSettingsSectionId(value: unknown): value is SettingsSectionId {
  return typeof value === "string" && (SETTINGS_SECTION_IDS as readonly string[]).includes(value);
}

export interface RoomOverride {
  topic?: string;
  notify?: ChannelNotifyMode;
  /** Effective unread/mention counts after local read-state mutations. */
  unread?: number;
  mentions?: number;
}

export interface ChatSeed {
  workspaceName: string;
  workspaces: ChatWorkspace[];
  categories: ChatCategory[];
  users: Record<string, ChatUser>;
  currentUser: ChatUser;
  rooms: ChatRoom[];
  messages: Record<string, ChatMessage[]>;
  threadReplies: Record<string, ChatMessage[]>;
  threads: ChatThreadSummaryView[];
  primaryThreadParentId: string | null;
  searchResults: ChatSearchResultView[];
  voiceMembers: Record<string, string[]>;
  threadCount: number;
  mentionCount: number;
  pinnedCount: number;
  /** Optional initial per-room overrides (defaults to none). */
  roomOverrides?: Record<string, RoomOverride>;
}

export type WorkspaceTemplate = "chat" | "threads" | "search" | "voice" | "empty" | "settings";

export interface ChatInitOptions {
  template?: WorkspaceTemplate;
  initialRoomId?: string | null;
  initialThreadOpen?: boolean;
  initialThreadParentId?: string;
  initialSearchOpen?: boolean;
  initialVoice?: boolean | string;
  initialSettingsOpen?: boolean;
  initialToast?: string;
}

/** Compatibility alias matching the workspace component props shape. */
export type WorkspaceProps = ChatInitOptions;

export const DEFAULT_SEARCH = "design tokens";

/** Shape expected by EmptyStateView/selectors for recent room links. */
export interface EmptyStateRoom {
  id: string;
  name: string;
  kind: ChatRoomKind;
  unread?: number;
}
