/* Seed adapter: maps the deterministic mock fixture to chat domain types. */

import {
  currentUser as mockCurrentUser,
  messagesByRoom as mockMessagesByRoom,
  notifications as mockNotifications,
  pinnedMessages as mockPinnedMessages,
  primaryThreadParentId as mockPrimaryThreadParentId,
  rooms as mockRooms,
  searchResults as mockSearchResults,
  threadReplies as mockThreadReplies,
  threads as mockThreads,
  users as mockUsers,
  workspaces as mockWorkspaces,
  type Message as MockMessage,
  type Presence as MockPresence,
  type Room as MockRoom,
  type ThreadSummary as MockThreadSummary,
} from "../../lib/mock";
import type {
  ChatAttachment,
  ChatCategory,
  ChatMessage,
  ChatReaction,
  ChatRoom,
  ChatRoomKind,
  ChatSeed,
  ChatThreadSummaryView,
  ChatUser,
  ChatWorkspace,
  PresenceState,
  RoomOverride,
  Tone,
} from "./types";

const TONES: Tone[] = ["accent", "danger", "success", "warning", "neutral"];

function toneFor(id: string): Tone {
  let sum = 0;
  for (let i = 0; i < id.length; i++) sum = (sum * 31 + id.charCodeAt(i)) >>> 0;
  return TONES[sum % TONES.length];
}

function mapPresence(p: MockPresence): PresenceState {
  return p === "away" ? "idle" : p === "busy" ? "dnd" : p;
}

function toRoomKind(kind: MockRoom["kind"]): ChatRoomKind {
  if (kind === "voice") return "voice";
  if (kind === "dm") return "dm";
  const raw: string = kind;
  if (raw === "forum") return "forum";
  if (raw === "document") return "document";
  return "text";
}

function attachmentMeta(att: NonNullable<MockMessage["attachments"]>[number]): string | undefined {
  if (att.kind === "image") return att.size ? `Image · ${att.size}` : "Image";
  if (att.kind === "file") return att.size ? `File · ${att.size}` : "File";
  return att.duration;
}

function toAttachment(att: NonNullable<MockMessage["attachments"]>[number]): ChatAttachment {
  return {
    id: att.id,
    kind: att.kind,
    name: att.name,
    meta: attachmentMeta(att),
    duration: att.kind === "voice" ? (att.duration ?? "0:00") : undefined,
  };
}

function toReaction(r: NonNullable<MockMessage["reactions"]>[number]): ChatReaction {
  return { emoji: r.emoji, count: r.count, mine: r.mine };
}

function toMessage(m: MockMessage, users: Record<string, ChatUser>): ChatMessage {
  const rawTs = m.ts ?? "";
  let day: string | undefined;
  let time = rawTs;

  const dayPrefix = rawTs.match(/^(Today|Yesterday)(?:\s*·\s*(.+))?$/);
  const clockOnly = rawTs.match(/^\d{1,2}:\d{2}/);
  if (dayPrefix) {
    day = dayPrefix[1];
    time = dayPrefix[2] ?? "";
  } else if (clockOnly) {
    day = "Today";
  }

  return {
    id: m.id,
    authorId: m.authorId,
    time,
    day,
    text: m.text,
    edited: m.edited,
    pending: m.pending,
    failed: m.failed,
    deleted: m.deleted,
    replyTo: m.replyTo
      ? { author: users[m.replyTo.authorId]?.name ?? "Unknown member", text: m.replyTo.text }
      : null,
    attachments: m.attachments?.map(toAttachment),
    reactions: m.reactions?.map(toReaction),
    thread: m.threadCount
      ? {
          count: m.threadCount,
          lastAt: m.threadLastAt ?? "",
          unread: mockThreads.find((t) => t.parentMessageId === m.id)?.unread,
          participantIds: [
            m.authorId,
            mockThreads.find((t) => t.parentMessageId === m.id)?.lastReplyAuthorId ?? "",
          ].filter(Boolean),
        }
      : null,
    pinned: false,
  };
}

function toThread(
  t: MockThreadSummary,
  roomNames: Record<string, string>,
  unread: boolean | undefined,
  replies: ChatMessage[],
): ChatThreadSummaryView {
  const last = replies[replies.length - 1];
  return {
    id: t.id,
    parentId: t.parentMessageId,
    roomId: t.roomId,
    roomName: roomNames[t.roomId] ?? t.roomId,
    title: t.title,
    authorId: t.authorId,
    lastReplyAuthorId: last?.authorId ?? t.lastReplyAuthorId,
    count: replies.length || t.replyCount,
    lastAt: last?.time || t.lastReplyAt,
    unread,
    snippet: t.snippet,
  };
}

const THREAD_LINES = [
  "Following this — worth keeping the detail out of the main channel.",
  "Checked on the preview branch and it holds up.",
  "One small thing: keep the tighter spacing so scanning stays quick.",
  "Added this outcome to the notes before the review.",
  "Sounds right — let's keep the thread open until then.",
  "Confirmed on my side; nothing else blocking.",
];

function clockMinus(label: string, minutes: number): string {
  const m = label.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return label;
  const total = Math.max(0, Number(m[1]) * 60 + Number(m[2]) - minutes);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/** Deterministic replies for the summary-only parts of a thread the mock left sparse. */
function synthesizeReplies(
  t: MockThreadSummary,
  authorIds: string[],
  opts: { prefix: string; count: number; anchor?: string; snippetLast?: boolean },
): MockMessage[] {
  const count = Math.max(1, opts.count);
  const pool = authorIds.filter((id) => id !== t.authorId);
  const out: MockMessage[] = [];
  for (let i = 0; i < count; i++) {
    const last = i === count - 1;
    const useSnippet = last && opts.snippetLast !== false;
    const authorId = useSnippet
      ? t.lastReplyAuthorId
      : (pool[(i + 1) % Math.max(1, pool.length)] ?? t.authorId);
    const text = useSnippet ? t.snippet : (THREAD_LINES[i % THREAD_LINES.length] ?? t.snippet);
    const offset = opts.anchor ? (count - i) * 3 : (count - 1 - i) * 3;
    out.push({
      id: `${t.id}-${opts.prefix}-${i + 1}`,
      roomId: t.roomId,
      authorId,
      text,
      ts: clockMinus(opts.anchor ?? t.lastReplyAt, offset),
    });
  }
  return out;
}

export function buildChatSeed(): ChatSeed {
  const users: Record<string, ChatUser> = {};
  for (const u of mockUsers) {
    users[u.id] = {
      id: u.id,
      name: u.name,
      handle: u.handle,
      role: u.role,
      presence: mapPresence(u.presence),
      tone: u.id === mockCurrentUser.id ? "accent" : toneFor(u.id),
    };
  }
  const currentUser: ChatUser = users[mockCurrentUser.id] ?? {
    id: mockCurrentUser.id,
    name: mockCurrentUser.name,
    handle: mockCurrentUser.handle,
    role: mockCurrentUser.role,
    presence: mapPresence(mockCurrentUser.presence),
    tone: "accent",
  };

  const rooms: ChatRoom[] = mockRooms.map((r) => {
    const kind = toRoomKind(r.kind);
    let peerId: string | undefined;
    if (kind === "dm") {
      peerId = r.memberIds?.find((id) => id !== currentUser.id);
    }
    return {
      id: r.id,
      name: r.name,
      kind,
      topic: r.topic,
      unread: r.unread,
      mentions: r.mentions,
      muted: r.muted,
      userId: peerId,
      memberCount: r.memberIds?.length,
      memberIds: r.memberIds ? [...r.memberIds] : undefined,
    };
  });

  const categoryOrder: string[] = [];
  const byCategory = new Map<string, ChatRoom[]>();
  mockRooms.forEach((r, i) => {
    const label = r.category ?? (toRoomKind(r.kind) === "dm" ? "Direct Messages" : "Channels");
    if (!byCategory.has(label)) {
      byCategory.set(label, []);
      categoryOrder.push(label);
    }
    byCategory.get(label)!.push(rooms[i]!);
  });
  const categories: ChatCategory[] = categoryOrder.map((label, i) => ({
    id: `cat-${i}`,
    label,
    rooms: byCategory.get(label) ?? [],
  }));

  const roomNames: Record<string, string> = {};
  const voiceMembers: Record<string, string[]> = {};
  for (const r of mockRooms) {
    roomNames[r.id] = r.name;
    if (r.voiceUserIds) voiceMembers[r.id] = r.voiceUserIds;
  }

  const messages: Record<string, ChatMessage[]> = {};
  for (const [roomId, list] of Object.entries(mockMessagesByRoom)) {
    messages[roomId] = list.map((m) => toMessage(m, users));
  }

  const threadReplies: Record<string, ChatMessage[]> = {};
  for (const [parentId, list] of Object.entries(mockThreadReplies)) {
    threadReplies[parentId] = list.map((m) => toMessage(m, users));
  }
  const authorIds = mockUsers.map((u) => u.id);
  for (const t of mockThreads) {
    const existing = threadReplies[t.parentMessageId] ?? [];
    const missing = t.replyCount - existing.length;
    if (missing <= 0) continue;
    if (existing.length === 0) {
      threadReplies[t.parentMessageId] = synthesizeReplies(t, authorIds, {
        prefix: "reply",
        count: missing,
      }).map((m) => toMessage(m, users));
    } else {
      const pre = synthesizeReplies(t, authorIds, {
        prefix: "pre",
        count: missing,
        anchor: existing[0]?.time || t.lastReplyAt,
        snippetLast: false,
      }).map((m) => toMessage(m, users));
      threadReplies[t.parentMessageId] = [...pre, ...existing];
    }
  }

  const threads = mockThreads.map((t) =>
    toThread(
      t,
      roomNames,
      t.unread ?? t.id === mockPrimaryThreadParentId,
      threadReplies[t.parentMessageId] ?? [],
    ),
  );
  // Ensure the primary thread is flagged unread in the gallery's threads view.
  const primaryKey = mockPrimaryThreadParentId;
  if (primaryKey) {
    const primary = threads.find((t) => t.parentId === primaryKey);
    if (primary) primary.unread = true;
  }

  const workspaces: ChatWorkspace[] = mockWorkspaces.map((w, i) => ({
    id: w.id,
    name: w.name,
    initials: w.initials,
    tone: i === 0 ? "accent" : toneFor(w.id),
    unread: w.unread,
  }));

  return {
    workspaceName: mockWorkspaces.find((w) => w.active)?.name ?? workspaces[0]?.name ?? "Chat",
    workspaces,
    categories,
    users,
    currentUser,
    rooms,
    messages,
    threadReplies,
    threads,
    primaryThreadParentId: mockPrimaryThreadParentId ?? null,
    searchResults: mockSearchResults.map((r) => ({
      id: r.id,
      roomId: r.roomId,
      roomLabel: r.roomId.startsWith("dm-") ? `@${r.roomName}` : `#${r.roomName}`,
      authorId: r.authorId,
      text: r.text,
      time: r.ts,
    })),
    voiceMembers,
    threadCount: mockThreads.length,
    mentionCount: mockNotifications.filter((n) => n.unread).length,
    pinnedCount: mockPinnedMessages.length,
    roomOverrides: {},
  };
}

/** Compatibility alias for the legacy mockView export name. */
export const buildSeed = buildChatSeed;

/** Plain-value copies keep the workspace's editable stores isolated from the seed. */
export function cloneMessage(m: ChatMessage): ChatMessage {
  return {
    ...m,
    replyTo: m.replyTo ? { ...m.replyTo } : null,
    attachments: m.attachments?.map((a) => ({ ...a })),
    reactions: m.reactions?.map((r) => ({ ...r })),
    thread: m.thread
      ? {
          ...m.thread,
          participantIds: m.thread.participantIds ? [...m.thread.participantIds] : undefined,
        }
      : null,
  };
}

export function cloneUser(u: ChatUser): ChatUser {
  return { ...u };
}

export function cloneRoom(r: ChatRoom): ChatRoom {
  return { ...r, memberIds: r.memberIds ? [...r.memberIds] : undefined };
}

export function cloneThread(t: ChatThreadSummaryView): ChatThreadSummaryView {
  return { ...t };
}

export function cloneRoomOverride(o: RoomOverride): RoomOverride {
  return { ...o };
}

/** Deep-enough copy so the store never mutates the caller's seed object. */
export function cloneSeed(seed: ChatSeed): ChatSeed {
  const users: Record<string, ChatUser> = {};
  for (const [id, u] of Object.entries(seed.users)) users[id] = cloneUser(u);

  const messages: Record<string, ChatMessage[]> = {};
  for (const [rid, list] of Object.entries(seed.messages)) messages[rid] = list.map(cloneMessage);

  const threadReplies: Record<string, ChatMessage[]> = {};
  for (const [pid, list] of Object.entries(seed.threadReplies)) {
    threadReplies[pid] = list.map(cloneMessage);
  }

  const rooms = seed.rooms.map(cloneRoom);
  const roomById = new Map(rooms.map((r) => [r.id, r]));
  const categories = seed.categories.map((c) => ({
    ...c,
    rooms: c.rooms.map((r) => roomById.get(r.id) ?? cloneRoom(r)),
  }));

  const voiceMembers: Record<string, string[]> = {};
  for (const [rid, ids] of Object.entries(seed.voiceMembers)) voiceMembers[rid] = [...ids];

  const roomOverrides: Record<string, RoomOverride> = {};
  for (const [rid, o] of Object.entries(seed.roomOverrides ?? {})) {
    roomOverrides[rid] = cloneRoomOverride(o);
  }

  return {
    ...seed,
    workspaces: seed.workspaces.map((w) => ({ ...w })),
    categories,
    users,
    currentUser: cloneUser(users[seed.currentUser.id] ?? seed.currentUser),
    rooms,
    messages,
    threadReplies,
    threads: seed.threads.map(cloneThread),
    searchResults: seed.searchResults.map((r) => ({ ...r })),
    voiceMembers,
    roomOverrides,
  };
}

export { toneFor as toneForId };
