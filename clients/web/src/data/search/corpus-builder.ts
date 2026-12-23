/* Search corpus builder: combines deterministic seeds with optional browser storage snapshots. */
import { buildChatSeed } from "../../core/chat/seed.ts";
import type { ChatRoom, ChatSeed, ChatUser } from "../../core/chat/types.ts";
import type { DocumentRecord } from "../../core/documents/types.ts";
import {
  buildSearchIndex,
  plainTextFromMarkdown,
} from "../../core/search/index.ts";
import type { SearchDocument } from "../../core/search/types.ts";
import type { ForumState } from "../../core/forum/types.ts";
import { buildDocumentSeed } from "../documents/seed.ts";
import { restoreDocumentRecord } from "../documents/storage.ts";
import { buildForumSeed } from "../forum/seed.ts";
import { restoreForumState } from "../forum/storage.ts";
import {
  SEARCH_DOCUMENT_ROOM_ID,
  SEARCH_DOCUMENT_STORAGE_PREFIX,
  SEARCH_FORUM_ROOM_ID,
  SEARCH_FORUM_STORAGE_PREFIX,
  SEARCH_MOCK_STORAGE_KEY,
  SEARCH_REMOTE_STORAGE_KEY,
  type RawRecord,
  type SearchCorpus,
} from "./corpus-contract.ts";
import {
  addForumState,
  addMockForum,
  addMockMessages,
  addSeedMessages,
  type CorpusAdderContext,
} from "./corpus-adders.ts";
import {
  defaultRoomTopic,
  mergeMockUsers,
  parseMockRooms,
  parseMockSnapshot,
  readRaw,
  relativeLabel,
  roomKindLabel,
  str,
} from "./corpus-helpers.ts";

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
  for (const [id, user] of Object.entries(chatSeed.users))
    seedUsers[id] = { ...user };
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
  const adderCtx: CorpusAdderContext = {
    users,
    nowMs,
    labelForRoom,
    authorNameFor,
    add,
  };

  /* ---- messages + attachments ---- */
  if (remote?.hasMessages) addMockMessages(remote, adderCtx);
  else if (mock?.hasMessages) addMockMessages(mock, adderCtx);
  else addSeedMessages(chatSeed, adderCtx);

  /* ---- forum posts + comments ---- */
  const forumSeed = buildForumSeed(SEARCH_FORUM_ROOM_ID);
  let restoredForum: ForumState | null = null;
  if (storage) {
    try {
      restoredForum = restoreForumState(
        storage.getItem(
          `${SEARCH_FORUM_STORAGE_PREFIX}${SEARCH_FORUM_ROOM_ID}`,
        ),
        forumSeed,
      );
    } catch {
      restoredForum = null;
    }
  }

  if (restoredForum) addForumState(restoredForum, adderCtx);
  else if (mock?.hasForum) addMockForum(mock, adderCtx);
  else addForumState(forumSeed, adderCtx);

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
        storage.getItem(
          `${SEARCH_DOCUMENT_STORAGE_PREFIX}${SEARCH_DOCUMENT_ROOM_ID}`,
        ),
        SEARCH_DOCUMENT_ROOM_ID,
      );
    } catch {
      persistedDoc = null;
    }
  }

  const documentRooms: Record<string, true> = {};
  for (const [roomId, raw] of Object.entries(mockDocsByRoom)) {
    if (roomId === SEARCH_DOCUMENT_ROOM_ID && persistedDoc) continue;
    ensureRoom(roomId, {
      name: roomId,
      kind: "document",
      topic: "Shared document",
    });
    documentRooms[roomId] = true;
    addDocument({
      roomId,
      title: str(raw, "title") ?? "",
      bodyMarkdown: str(raw, "bodyMarkdown") ?? str(raw, "body") ?? "",
      updatedBy: str(raw, "updatedBy") ?? "",
      time:
        str(raw, "updatedAtLabel") ||
        relativeLabel(str(raw, "updatedAt") ?? "", nowMs),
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
      time:
        persistedDoc.updatedAtLabel ||
        relativeLabel(persistedDoc.updatedAt, nowMs),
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
      keywords: [
        user.id,
        user.handle ?? "",
        user.role ?? "",
        user.statusNote ?? "",
      ].filter(Boolean),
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
