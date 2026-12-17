/* Chat view-model types (the only shapes chat components know about). */
import type { Icon } from "~/components/Icon";

export type IconName = Parameters<typeof Icon>[0]["name"];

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

export interface ChatAttachment {
  id: string;
  kind: "image" | "file" | "voice";
  name: string;
  meta?: string;
  duration?: string;
}

export interface ChatReaction {
  emoji: string;
  count: number;
  mine?: boolean;
}

export interface ChatReplyRef {
  author: string;
  text: string;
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
  text: string;
  edited?: boolean;
  deleted?: boolean;
  pending?: boolean;
  failed?: boolean;
  replyTo?: ChatReplyRef | null;
  attachments?: ChatAttachment[];
  reactions?: ChatReaction[];
  thread?: ChatThreadRef | null;
  pinned?: boolean;
}

export type ChatRoomKind = "text" | "voice" | "dm";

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
