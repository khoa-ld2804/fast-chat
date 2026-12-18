/* Builds the searchable global corpus from deterministic seeds plus the
 * browser mock app's localStorage snapshot (read-only). SSR gets the seed
 * corpus only; nothing here mutates stored state. */

import { buildChatSeed, toneForId } from "../../core/chat/seed.ts";
import type {
  ChatRoom,
  ChatRoomKind,
  ChatSeed,
  ChatUser,
  PresenceState,
} from "../../core/chat/types.ts";
import type { DocumentRecord } from "../../core/documents/types.ts";
import { buildSearchIndex, plainTextFromMarkdown } from "../../core/search/index.ts";
import type { SearchDocument, SearchIndex } from "../../core/search/types.ts";
import type { ForumState } from "../../core/forum/types.ts";
import { buildDocumentSeed } from "../documents/seed.ts";
import { restoreDocumentRecord } from "../documents/storage.ts";
import { buildForumSeed } from "../forum/seed.ts";
import { restoreForumState } from "../forum/storage.ts";

export const SEARCH_MOCK_STORAGE_KEY = "chat.mock.api.v1";
export const SEARCH_REMOTE_STORAGE_KEY = "chat.search.remote.v1";
export const SEARCH_FORUM_ROOM_ID = "design-review";
export const SEARCH_DOCUMENT_ROOM_ID = "design-notes";
export const SEARCH_FORUM_STORAGE_PREFIX = "chat.forum.v1.";
export const SEARCH_DOCUMENT_STORAGE_PREFIX = "chat.document.v1.";

export interface SearchCorpus {
  index: SearchIndex;
  users: Record<string, ChatUser>;
  documents: SearchDocument[];
}

type RawRecord = Record<string, unknown>;

interface MockSnapshot {
  users: RawRecord;
  rooms: RawRecord[] | null;
  messageList: RawRecord[];
  hasMessages: boolean;
  forumPosts: RawRecord[];
  forumComments: RawRecord[];
  hasForum: boolean;
  documents: RawRecord[];
}

function isRecord(value: unknown): value is RawRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function str(record: RawRecord, key: string): string | undefined {
  const value = record[key];
  return typeof value === "string" ? value : undefined;
}

function readRaw(storage: Storage | null, key: string): unknown {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}

function parseMockSnapshot(value: unknown): MockSnapshot | null {
  if (!isRecord(value) || value.schema !== 1 || !isRecord(value.users)) return null;

  const messageList: RawRecord[] = [];
  let hasMessages = false;
  if (isRecord(value.messages)) {
    hasMessages = true;
    for (const [roomId, list] of Object.entries(value.messages)) {
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        if (!isRecord(item)) continue;
        messageList.push(
          typeof item.roomId === "string" ? item : { ...item, roomId },
        );
      }
    }
  }

  const forumPosts = isRecord(value.forumPosts)
    ? Object.values(value.forumPosts).filter(isRecord)
    : [];
  const forumComments = isRecord(value.forumComments)
    ? Object.values(value.forumComments).filter(isRecord)
    : [];
  const documents = isRecord(value.documents)
    ? Object.values(value.documents).filter(isRecord)
    : [];

  return {
    users: value.users,
    rooms: Array.isArray(value.rooms) ? value.rooms.filter(isRecord) : null,
    messageList,
    hasMessages,
    forumPosts,
    forumComments,
    hasForum: isRecord(value.forumPosts) || isRecord(value.forumComments),
    documents,
  };
}

function parsePresence(value: unknown): PresenceState {
  if (value === "online" || value === "idle" || value === "dnd" || value === "offline") {
    return value;
  }
  if (value === "away") return "idle";
  if (value === "busy") return "dnd";
  return "offline";
}

function relativeLabel(iso: string, nowMs: number): string {
  if (!iso) return "";
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return "";
  const diff = Math.max(0, nowMs - time);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (diff < 45_000) return "just now";
  if (diff < hour) return `${Math.max(1, Math.round(diff / minute))}m ago`;
  if (diff < day) return `${Math.max(1, Math.round(diff / hour))}h ago`;
  if (diff < 7 * day) return `${Math.max(1, Math.round(diff / day))}d ago`;
  const date = new Date(time);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function fileKindLabel(kind: string): string {
  if (kind === "image") return "Image";
  if (kind === "voice") return "Voice note";
  return "File";
}

function roomKindLabel(kind: ChatRoomKind): string {
  switch (kind) {
    case "voice":
      return "Voice room";
    case "dm":
      return "Direct message";
    case "forum":
      return "Forum";
    case "document":
      return "Document";
    default:
      return "Channel";
  }
}

function defaultRoomTopic(kind: ChatRoomKind): string {
  switch (kind) {
    case "voice":
      return "Voice room";
    case "dm":
      return "Direct message";
    case "forum":
      return "Discussion threads";
    case "document":
      return "Shared document";
    default:
      return "Channel";
  }
}

function attachmentKind(value: unknown, contentType: unknown): "image" | "file" | "voice" {
  if (value === "image" || value === "file" || value === "voice") return value;
  if (typeof contentType === "string") {
    if (contentType.startsWith("image/")) return "image";
    if (contentType.startsWith("audio/")) return "voice";
  }
  return "file";
}

function mergeMockUsers(
  users: Record<string, ChatUser>,
  seedUsers: Record<string, ChatUser>,
  rawUsers: RawRecord,
): void {
  for (const [id, value] of Object.entries(rawUsers)) {
    if (!id || id === "mfa" || id.startsWith("mfa_")) continue;
    if (!isRecord(value)) continue;
    const base = seedUsers[id];
    const name =
      (str(value, "displayName") ?? "").trim() ||
      (str(value, "name") ?? "").trim() ||
      base?.name ||
      id;
    const handle = (str(value, "handle") ?? "").trim() || base?.handle || id;
    const team = (str(value, "team") ?? "").trim();
    const statusNote = (str(value, "statusNote") ?? "").trim();
    const presence = parsePresence(value.presence ?? base?.presence);
    users[id] = {
      id,
      name,
      handle,
      role: team || base?.role,
      presence,
      tone: base?.tone ?? toneForId(id),
      ...(statusNote ? { statusNote } : {}),
    };
  }
}

function parseMockRooms(
  rawRooms: RawRecord[],
  seedRoomsById: Record<string, ChatRoom>,
  currentUserId: string,
): ChatRoom[] {
  const rooms: ChatRoom[] = [];
  for (const raw of rawRooms) {
    const id = (str(raw, "id") ?? "").trim();
    if (!id) continue;
    const seedRoom = seedRoomsById[id];
    const rawKind = str(raw, "kind");
    let kind: ChatRoomKind;
    if (rawKind === "direct") kind = "dm";
    else if (rawKind === "forum") kind = "forum";
    else if (rawKind === "document") kind = "document";
    else if (seedRoom && (seedRoom.kind === "voice" || seedRoom.kind === "dm")) {
      kind = seedRoom.kind;
    } else kind = seedRoom?.kind ?? "text";

    const memberIds = Array.isArray(raw.memberIds)
      ? raw.memberIds.filter((entry): entry is string => typeof entry === "string")
      : undefined;
    const name = (str(raw, "name") ?? "").trim() || seedRoom?.name || id;
    const topic = (str(raw, "topic") ?? "").trim() || seedRoom?.topic;
    const userId =
      kind === "dm"
        ? (seedRoom?.userId ?? memberIds?.find((member) => member !== currentUserId))
        : undefined;
    const room: ChatRoom = {
      id,
      name,
      kind,
      ...(topic ? { topic } : {}),
      ...(userId ? { userId } : {}),
      ...(memberIds ? { memberIds: [...memberIds], memberCount: memberIds.length } : {}),
    };
    rooms.push(room);
  }
  return rooms;
}

/**
 * Builds the search corpus from optional browser storage plus deterministic
 * seeds. Pass `null` during SSR or tests to get the seed-only corpus.
 */
export function buildSearchCorpusFromStorage(
  storage: Storage | null,
  nowMs: number = Date.now(),
): SearchCorpus {
  const chatSeed: ChatSeed = buildChatSeed();
  const seedUsers: Record<string, ChatUser> = {};
  const seedRoomsById: Record<string, ChatRoom> = {};
  for (const [id, user] of Object.entries(chatSeed.users)) seedUsers[id] = { ...user };
  for (const room of chatSeed.rooms) seedRoomsById[room.id] = room;

  const mock = parseMockSnapshot(readRaw(storage, SEARCH_MOCK_STORAGE_KEY));
  const remote = parseMockSnapshot(readRaw(storage, SEARCH_REMOTE_STORAGE_KEY));

  const users: Record<string, ChatUser> = {};
  for (const [id, user] of Object.entries(seedUsers)) users[id] = { ...user };
  if (mock) mergeMockUsers(users, seedUsers, mock.users);
  if (remote) mergeMockUsers(users, seedUsers, remote.users);

  /* ---- rooms ---- */
  const remoteRooms = remote?.rooms
    ? parseMockRooms(remote.rooms, seedRoomsById, chatSeed.currentUser.id)
    : [];
  const parsedMockRooms =
    remoteRooms.length > 0
      ? remoteRooms
      : mock?.rooms
        ? parseMockRooms(mock.rooms, seedRoomsById, chatSeed.currentUser.id)
        : [];
  const rooms: ChatRoom[] =
    parsedMockRooms.length > 0
      ? parsedMockRooms
      : chatSeed.rooms.map((room) => ({
          ...room,
          ...(room.memberIds ? { memberIds: [...room.memberIds] } : {}),
        }));
  const roomsById: Record<string, ChatRoom> = {};
  for (const room of rooms) roomsById[room.id] = room;

  const ensureRoom = (id: string, fallback: Omit<ChatRoom, "id">): void => {
    if (roomsById[id]) return;
    const room: ChatRoom = { id, ...fallback };
    rooms.push(room);
    roomsById[id] = room;
  };
  ensureRoom(SEARCH_FORUM_ROOM_ID, {
    name: SEARCH_FORUM_ROOM_ID,
    kind: "forum",
    topic: "Share work-in-progress and review threads",
  });
  ensureRoom(SEARCH_DOCUMENT_ROOM_ID, {
    name: SEARCH_DOCUMENT_ROOM_ID,
    kind: "document",
    topic: "Living design system notes",
  });

  const labelForRoom = (roomId: string): string => {
    const room = roomsById[roomId];
    if (!room) return roomId ? `#${roomId}` : "";
    return room.kind === "dm" ? `@${room.name}` : `#${room.name}`;
  };

  const authorNameFor = (authorId: string, fallback?: string): string =>
    users[authorId]?.name ?? (fallback && fallback.trim()) ?? "Unknown member";

  const documents: SearchDocument[] = [];
  const add = (doc: SearchDocument): void => {
    documents.push(doc);
  };

  /* ---- messages + attachments ---- */
  const addSeedMessages = (): void => {
    for (const [roomId, list] of Object.entries(chatSeed.messages)) {
      const roomLabel = labelForRoom(roomId);
      for (const message of list) {
        if (message.deleted) continue;
        const authorName = authorNameFor(message.authorId);
        const body = plainTextFromMarkdown(message.text);
        const time = message.day ? `${message.day} · ${message.time}` : message.time;
        if (body) {
          add({
            id: `message:${message.id}`,
            kind: "message",
            title: authorName,
            body,
            meta: roomLabel,
            keywords: [users[message.authorId]?.handle ?? "", message.authorId],
            roomId,
            roomLabel,
            authorId: message.authorId,
            authorName,
            time,
            text: body,
          });
        }
        for (const attachment of message.attachments ?? []) {
          add({
            id: `file:${message.id}:${attachment.id}`,
            kind: "file",
            title: attachment.name,
            body: `Shared in ${roomLabel} by ${authorName}`,
            meta: `${roomLabel} · ${fileKindLabel(attachment.kind)}`,
            tags: [attachment.kind, fileKindLabel(attachment.kind)],
            keywords: [
              attachment.kind,
              attachment.meta ?? "",
              attachment.name.split(".").pop() ?? "",
            ],
            roomId,
            roomLabel,
            authorId: message.authorId,
            authorName,
            time,
            fileKind: attachment.kind,
          });
        }
      }
    }
  };

  const addMockMessages = (snapshot: MockSnapshot): void => {
    for (const raw of snapshot.messageList) {
      const id = (str(raw, "id") ?? "").trim();
      const roomId = (str(raw, "roomId") ?? "").trim();
      if (!id || !roomId) continue;
      const deletedAt = str(raw, "deletedAt");
      if (deletedAt) continue;
      const authorId = (str(raw, "senderId") ?? str(raw, "authorId") ?? "").trim();
      const authorName = authorNameFor(authorId);
      const createdAt = str(raw, "createdAt") ?? "";
      const time = relativeLabel(createdAt, nowMs);
      const roomLabel = labelForRoom(roomId);
      const plain = plainTextFromMarkdown(str(raw, "text") ?? "");
      if (plain) {
        add({
          id: `message:${id}`,
          kind: "message",
          title: authorName,
          body: plain,
          meta: roomLabel,
          keywords: [users[authorId]?.handle ?? "", authorId],
          roomId,
          roomLabel,
          authorId,
          authorName,
          time,
          text: plain,
        });
      }
      const attachments = Array.isArray(raw.attachments) ? raw.attachments : [];
      for (const entry of attachments) {
        if (!isRecord(entry)) continue;
        const attachmentId = (str(entry, "id") ?? "").trim();
        const filename = (str(entry, "filename") ?? str(entry, "name") ?? "").trim();
        if (!attachmentId || !filename) continue;
        const kind = attachmentKind(entry.kind, entry.contentType);
        add({
          id: `file:${id}:${attachmentId}`,
          kind: "file",
          title: filename,
          body: `Shared in ${roomLabel} by ${authorName}`,
          meta: `${roomLabel} · ${fileKindLabel(kind)}`,
          tags: [kind, fileKindLabel(kind)],
          keywords: [kind, str(entry, "contentType") ?? "", filename.split(".").pop() ?? ""],
          roomId,
          roomLabel,
          authorId,
          authorName,
          time,
          fileKind: kind,
        });
      }
    }
  };

  if (remote?.hasMessages) addMockMessages(remote);
  else if (mock?.hasMessages) addMockMessages(mock);
  else addSeedMessages();

  /* ---- forum posts + comments ---- */
  const forumSeed = buildForumSeed(SEARCH_FORUM_ROOM_ID);
  let restoredForum: ForumState | null = null;
  if (storage) {
    try {
      restoredForum = restoreForumState(
        storage.getItem(`${SEARCH_FORUM_STORAGE_PREFIX}${SEARCH_FORUM_ROOM_ID}`),
        forumSeed,
      );
    } catch {
      restoredForum = null;
    }
  }

  const addForumState = (state: ForumState): void => {
    const postTitles: Record<string, string> = {};
    for (const post of Object.values(state.postsById)) {
      if (post.deletedAt) continue;
      const roomLabel = labelForRoom(post.roomId);
      const body = plainTextFromMarkdown(post.bodyMarkdown ?? "");
      const authorName = post.authorName || authorNameFor(post.authorId);
      postTitles[post.id] = post.title;
      add({
        id: `forum-post:${post.id}`,
        kind: "forum-post",
        title: post.title,
        body,
        snippet: body,
        meta: `${roomLabel} · Post`,
        tags: [...(post.tags ?? [])],
        keywords: [post.authorName ?? "", users[post.authorId]?.handle ?? ""],
        roomId: post.roomId,
        roomLabel,
        authorId: post.authorId,
        authorName,
        time: post.createdAtLabel || relativeLabel(post.createdAt, nowMs),
      });
    }
    for (const thread of Object.values(state.commentsByPost)) {
      for (const comment of Object.values(thread.byId)) {
        if (comment.deletedAt) continue;
        const body = plainTextFromMarkdown(comment.bodyMarkdown ?? "");
        if (!body) continue;
        const post = state.postsById[comment.postId];
        const roomId = post?.roomId ?? state.roomId;
        const roomLabel = labelForRoom(roomId);
        const authorName = comment.authorName || authorNameFor(comment.authorId);
        add({
          id: `forum-comment:${comment.id}`,
          kind: "forum-comment",
          title: authorName,
          body,
          snippet: body,
          meta: `${roomLabel} · Comment`,
          tags: ["comment"],
          keywords: [postTitles[comment.postId] ?? post?.title ?? "", users[comment.authorId]?.handle ?? ""],
          roomId,
          roomLabel,
          authorId: comment.authorId,
          authorName,
          time: comment.createdAtLabel || relativeLabel(comment.createdAt, nowMs),
        });
      }
    }
  };

  const addMockForum = (snapshot: MockSnapshot): void => {
    const postTitles: Record<string, string> = {};
    const postRooms: Record<string, string> = {};
    for (const raw of snapshot.forumPosts) {
      const id = (str(raw, "id") ?? "").trim();
      if (!id) continue;
      if (str(raw, "deletedAt")) continue;
      const title = (str(raw, "title") ?? "").trim();
      const roomId = (str(raw, "roomId") ?? SEARCH_FORUM_ROOM_ID).trim();
      const rawBody =
        str(raw, "body") ?? str(raw, "bodyMarkdown") ?? "";
      const body = plainTextFromMarkdown(rawBody);
      if (!title && !body) continue;
      postTitles[id] = title;
      postRooms[id] = roomId;
      const authorId = str(raw, "authorId") ?? "";
      const authorName = authorNameFor(authorId, str(raw, "authorName"));
      const tags = Array.isArray(raw.tags)
        ? raw.tags.filter((tag): tag is string => typeof tag === "string")
        : [];
      const roomLabel = labelForRoom(roomId);
      const createdAt = str(raw, "createdAt") ?? "";
      add({
        id: `forum-post:${id}`,
        kind: "forum-post",
        title: title || "Untitled post",
        body,
        snippet: body,
        meta: `${roomLabel} · Post`,
        tags,
        keywords: [authorName, users[authorId]?.handle ?? ""],
        roomId,
        roomLabel,
        authorId,
        authorName,
        time: str(raw, "createdAtLabel") || relativeLabel(createdAt, nowMs),
      });
    }
    for (const raw of snapshot.forumComments) {
      const id = (str(raw, "id") ?? "").trim();
      if (!id) continue;
      if (str(raw, "deletedAt")) continue;
      const postId = (str(raw, "postId") ?? "").trim();
      const body = plainTextFromMarkdown(
        str(raw, "body") ?? str(raw, "bodyMarkdown") ?? "",
      );
      if (!body) continue;
      const roomId = (str(raw, "roomId") ?? postRooms[postId] ?? SEARCH_FORUM_ROOM_ID).trim();
      const roomLabel = labelForRoom(roomId);
      const authorId = (str(raw, "authorId") ?? "").trim();
      const authorName = authorNameFor(authorId, str(raw, "authorName"));
      const createdAt = str(raw, "createdAt") ?? "";
      add({
        id: `forum-comment:${id}`,
        kind: "forum-comment",
        title: authorName,
        body,
        snippet: body,
        meta: `${roomLabel} · Comment`,
        tags: ["comment"],
        keywords: [postTitles[postId] ?? "", users[authorId]?.handle ?? ""],
        roomId,
        roomLabel,
        authorId,
        authorName,
        time: str(raw, "createdAtLabel") || relativeLabel(createdAt, nowMs),
      });
    }
  };

  if (restoredForum) addForumState(restoredForum);
  else if (mock?.hasForum) addMockForum(mock);
  else addForumState(forumSeed);

  /* ---- documents ---- */
  const addDocument = (input: {
    roomId: string;
    title: string;
    bodyMarkdown: string;
    updatedBy: string;
    time: string;
  }): void => {
    const roomLabel = labelForRoom(input.roomId);
    const body = plainTextFromMarkdown(input.bodyMarkdown);
    const title = input.title.trim() || "Untitled document";
    if (!body && title === "Untitled document") return;
    const updatedBy = input.updatedBy.trim();
    add({
      id: `document:${input.roomId}`,
      kind: "document",
      title,
      body,
      snippet: body,
      meta: `${roomLabel} · Document`,
      tags: ["document"],
      keywords: [updatedBy, roomLabel, "document"],
      roomId: input.roomId,
      roomLabel,
      authorId: "",
      authorName: updatedBy || undefined,
      time: input.time,
    });
  };

  const mockDocsByRoom: Record<string, RawRecord> = {};
  if (mock) {
    for (const raw of mock.documents) {
      const roomId = (str(raw, "roomId") ?? "").trim();
      if (roomId) mockDocsByRoom[roomId] = raw;
    }
  }

  let persistedDoc: DocumentRecord | null = null;
  if (storage) {
    try {
      persistedDoc = restoreDocumentRecord(
        storage.getItem(`${SEARCH_DOCUMENT_STORAGE_PREFIX}${SEARCH_DOCUMENT_ROOM_ID}`),
        SEARCH_DOCUMENT_ROOM_ID,
      );
    } catch {
      persistedDoc = null;
    }
  }

  const documentRooms: Record<string, true> = {};
  for (const [roomId, raw] of Object.entries(mockDocsByRoom)) {
    if (roomId === SEARCH_DOCUMENT_ROOM_ID && persistedDoc) continue;
    ensureRoom(roomId, { name: roomId, kind: "document", topic: "Shared document" });
    documentRooms[roomId] = true;
    addDocument({
      roomId,
      title: str(raw, "title") ?? "",
      bodyMarkdown: str(raw, "bodyMarkdown") ?? str(raw, "body") ?? "",
      updatedBy: str(raw, "updatedBy") ?? "",
      time: str(raw, "updatedAtLabel") || relativeLabel(str(raw, "updatedAt") ?? "", nowMs),
    });
  }
  if (persistedDoc) {
    ensureRoom(persistedDoc.roomId, {
      name: persistedDoc.roomId,
      kind: "document",
      topic: "Shared document",
    });
    documentRooms[SEARCH_DOCUMENT_ROOM_ID] = true;
    addDocument({
      roomId: persistedDoc.roomId,
      title: persistedDoc.title,
      bodyMarkdown: persistedDoc.bodyMarkdown,
      updatedBy: persistedDoc.updatedBy,
      time: persistedDoc.updatedAtLabel || relativeLabel(persistedDoc.updatedAt, nowMs),
    });
  }
  if (!documentRooms[SEARCH_DOCUMENT_ROOM_ID]) {
    const seedDoc = buildDocumentSeed(SEARCH_DOCUMENT_ROOM_ID);
    addDocument({
      roomId: seedDoc.roomId,
      title: seedDoc.title,
      bodyMarkdown: seedDoc.bodyMarkdown,
      updatedBy: seedDoc.updatedBy,
      time: seedDoc.updatedAtLabel || relativeLabel(seedDoc.updatedAt, nowMs),
    });
  }

  /* ---- people ---- */
  for (const user of Object.values(users)) {
    if (!user.id || user.id === "mfa" || user.id.startsWith("mfa_")) continue;
    const dmRoom = rooms.find(
      (room) =>
        room.kind === "dm" &&
        (room.userId === user.id || room.name === user.name),
    );
    const body =
      [user.role ?? "", user.statusNote ?? ""].filter(Boolean).join(" · ") ||
      "Workspace member";
    add({
      id: `person:${user.id}`,
      kind: "person",
      title: user.name,
      body,
      meta: `@${user.handle ?? user.id}`,
      keywords: [user.id, user.handle ?? "", user.role ?? "", user.statusNote ?? ""].filter(Boolean),
      roomId: dmRoom?.id ?? "",
      roomLabel: dmRoom ? labelForRoom(dmRoom.id) : "",
      authorId: user.id,
      authorName: user.name,
    });
  }

  /* ---- rooms ---- */
  for (const room of rooms) {
    add({
      id: `room:${room.id}`,
      kind: "room",
      title: room.name,
      body: (room.topic ?? "").trim() || defaultRoomTopic(room.kind),
      meta: roomKindLabel(room.kind),
      tags: [room.kind, roomKindLabel(room.kind)],
      keywords: [room.id, room.kind, roomKindLabel(room.kind)],
      roomId: room.id,
      roomLabel: labelForRoom(room.id),
      roomKind: room.kind,
    });
  }

  return {
    index: buildSearchIndex(documents),
    users,
    documents,
  };
}
