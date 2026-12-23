import { buildChatSeed } from "../../../core/chat/seed.ts";
import {
  createDefaultWorkspaceDirectory,
  createWorkspaceAccessState,
} from "../../../core/workspace/index.ts";
import { createSeedProjectsState } from "../../projects/mock-backend.ts";
import type {
  Attachment,
  Document,
  ForumComment,
  ForumPost,
  Message,
  ReadState,
  Room,
  RoomMember,
  User,
  UserPreferences,
} from "../../../core/api/types.ts";
import type { WorkspaceState } from "../../../core/permissions/types.ts";
import {
  DEFAULT_PREFERENCES_VERSION,
  DEMO_EMAIL,
  DEMO_MFA_EMAIL,
  DEMO_MFA_PASSWORD,
  DEMO_PASSWORD,
  DEMO_RECOVERY_CODES,
  DOCUMENT_ROOM_ID,
  FORUM_ROOM_ID,
  type MockState,
} from "./types.ts";
import { defaultAppearance, iso } from "./utils.ts";

/* ---------------- seed data ---------------- */

export function createSeedState(nowMs: number): MockState {
  const chatSeed = buildChatSeed();
  const meId = chatSeed.currentUser.id;
  const users: Record<string, User> = {};
  for (const [id, user] of Object.entries(chatSeed.users)) {
    users[id] = {
      id,
      handle: user.handle ?? id,
      displayName: user.name,
      team: user.role,
      presence: user.presence,
      statusNote: user.statusNote,
      createdAt: iso(nowMs - 90 * 24 * 60 * 60 * 1000),
      ...(id === meId
        ? {
            email: DEMO_EMAIL,
            emailVerified: true,
            mfaEnabled: false,
          }
        : {}),
    };
  }
  users.mfa = {
    id: "mfa",
    handle: "mfa_demo",
    displayName: "MFA Demo",
    team: "Security",
    presence: "online",
    email: DEMO_MFA_EMAIL,
    emailVerified: true,
    mfaEnabled: true,
    createdAt: iso(nowMs - 30 * 24 * 60 * 60 * 1000),
  };

  const credentials: MockState["credentials"] = {
    [DEMO_EMAIL]: { userId: meId, password: DEMO_PASSWORD },
    [DEMO_MFA_EMAIL]: { userId: "mfa", password: DEMO_MFA_PASSWORD },
  };
  const emailIndex: Record<string, string> = {
    [DEMO_EMAIL]: meId,
    [DEMO_MFA_EMAIL]: "mfa",
  };

  const rooms: Room[] = [];
  const members: RoomMember[] = [];
  const messages: Record<string, Message[]> = {};
  const readStates: Record<string, ReadState> = {};
  const seq = 100;

  const mapKind = (kind: string): Room["kind"] => {
    if (kind === "dm") return "direct";
    if (kind === "forum") return "forum";
    if (kind === "document") return "document";
    return "group";
  };

  const appendMembers = (room: Room, memberIds: string[], ownerId: string) => {
    for (const userId of memberIds) {
      if (!users[userId]) continue;
      members.push({
        roomId: room.id,
        userId,
        role: userId === ownerId ? "owner" : "member",
        joinedAt: room.createdAt,
      });
    }
  };

  chatSeed.rooms.forEach((room, roomIndex) => {
    const kind = mapKind(room.kind);
    const memberIds =
      room.memberIds && room.memberIds.length > 0
        ? room.memberIds.filter((id) => !!users[id])
        : room.userId
          ? [meId, room.userId].filter(
              (id, i, all) => !!users[id] && all.indexOf(id) === i,
            )
          : Object.keys(users).filter((id) => id !== "mfa");
    const ownerId = memberIds.includes(meId) ? meId : (memberIds[0] ?? meId);
    const roomMessages = (chatSeed.messages[room.id] ?? []).map(
      (message, index): Message => {
        const attachments: Attachment[] = (message.attachments ?? []).map(
          (att) => {
            const contentType =
              att.kind === "image"
                ? "image/png"
                : att.kind === "voice"
                  ? "audio/webm"
                  : "application/octet-stream";
            return {
              id: att.id,
              filename: att.name,
              contentType,
              size: 1024 + index * 128,
              status: "ready",
              downloadUrl: `mock://files/${att.id}/${encodeURIComponent(att.name)}`,
              kind: att.kind,
              durationMs: att.duration ? 1200 : undefined,
              createdAt: iso(nowMs - (roomIndex + 2) * 60_000 + index * 1000),
            };
          },
        );
        return {
          id: message.id,
          roomId: room.id,
          roomSeq: index + 1,
          senderId: message.authorId,
          clientMessageId: message.id,
          kind: "text",
          text: message.text,
          attachments,
          createdAt: iso(nowMs - (roomIndex + 2) * 60_000 + index * 1000),
          ...(message.edited ? { editedAt: iso(nowMs - 60_000) } : {}),
          ...(message.deleted
            ? { deletedAt: iso(nowMs - 60_000), text: "" }
            : {}),
          ...(message.pinned ? { pinned: true } : {}),
          ...(message.reactions
            ? {
                reactions: message.reactions.map((reaction) => ({
                  emoji: reaction.emoji,
                  count: reaction.count,
                  mine: reaction.mine,
                })),
              }
            : {}),
        };
      },
    );
    const lastSeq = roomMessages.length;
    const createdAt = iso(nowMs - (30 - roomIndex) * 24 * 60 * 60 * 1000);
    const apiRoom: Room = {
      id: room.id,
      kind,
      name: room.name,
      topic: room.topic ?? "",
      ownerId,
      lastSeq,
      lastActivityAtMs: nowMs - (roomIndex + 1) * 60_000,
      createdAt,
      memberIds,
      unread: room.unread,
      mentions: room.mentions,
      muted: room.muted,
    };
    rooms.push(apiRoom);
    appendMembers(apiRoom, memberIds, ownerId);
    messages[room.id] = roomMessages;
    for (const userId of memberIds) {
      const unread = userId === meId ? Math.min(room.unread ?? 0, lastSeq) : 0;
      const lastReadSeq = Math.max(0, lastSeq - unread);
      readStates[`${room.id}:${userId}`] = {
        roomId: room.id,
        userId,
        lastReadSeq,
        updatedAt: iso(nowMs - 15 * 60_000),
      };
    }
  });

  /* Forum room + seeded posts/comments. */
  const forumRoom: Room = {
    id: FORUM_ROOM_ID,
    kind: "forum",
    name: FORUM_ROOM_ID,
    topic: "Share work-in-progress and review threads",
    ownerId: meId,
    lastSeq: 0,
    lastActivityAtMs: nowMs - 5 * 60_000,
    createdAt: iso(nowMs - 12 * 24 * 60 * 60 * 1000),
    memberIds: [meId, "maya", "jonas", "priya", "theo", "sofia"].filter(
      (id) => !!users[id],
    ),
  };
  rooms.push(forumRoom);
  appendMembers(forumRoom, forumRoom.memberIds ?? [], meId);

  const forumPosts: Record<string, ForumPost> = {};
  const forumComments: Record<string, ForumComment> = {};
  const nextForumSeq = () => {
    forumRoom.lastSeq += 1;
    return forumRoom.lastSeq;
  };
  forumPosts["fp-1"] = {
    id: "fp-1",
    roomId: FORUM_ROOM_ID,
    roomSeq: nextForumSeq(),
    authorId: "maya",
    clientPostId: "seed-fp-1",
    title: "Type scale: one step deeper for secondary panels",
    body: "The **rail** and secondary panels now share one deeper surface step. Feedback welcome on compact density.",
    score: 7,
    upvotes: 8,
    downvotes: 1,
    myVote: "up",
    commentCount: 2,
    pinned: true,
    tags: ["tokens", "type"],
    createdAt: iso(nowMs - 3 * 60 * 60 * 1000),
  };
  forumComments["fc-1"] = {
    id: "fc-1",
    roomId: FORUM_ROOM_ID,
    postId: "fp-1",
    roomSeq: nextForumSeq(),
    authorId: "jonas",
    clientCommentId: "seed-fc-1",
    parentCommentId: "",
    depth: 1,
    body: "Reads much calmer at 1440. Does it hold up at 390?",
    score: 4,
    upvotes: 4,
    downvotes: 0,
    myVote: "none",
    replyCount: 1,
    createdAt: iso(nowMs - 2 * 60 * 60 * 1000),
  };
  forumComments["fc-2"] = {
    id: "fc-2",
    roomId: FORUM_ROOM_ID,
    postId: "fp-1",
    roomSeq: nextForumSeq(),
    authorId: "maya",
    clientCommentId: "seed-fc-2",
    parentCommentId: "fc-1",
    depth: 2,
    body: "Yes — compact density drops one more step on mobile.",
    score: 1,
    upvotes: 1,
    downvotes: 0,
    myVote: "none",
    replyCount: 0,
    createdAt: iso(nowMs - 90 * 60 * 1000),
  };
  forumPosts["fp-2"] = {
    id: "fp-2",
    roomId: FORUM_ROOM_ID,
    roomSeq: nextForumSeq(),
    authorId: "jonas",
    clientPostId: "seed-fp-2",
    title: "Proposal: keyboard-first quick switcher",
    body: "`Ctrl/Cmd+K` opens rooms, actions, and recent threads with fuzzy matching.",
    score: 2,
    upvotes: 2,
    downvotes: 0,
    myVote: "none",
    commentCount: 0,
    pinned: false,
    tags: ["keyboard", "navigation"],
    createdAt: iso(nowMs - 45 * 60 * 1000),
  };
  forumRoom.lastActivityAtMs = nowMs - 45 * 60 * 1000;
  forumRoom.memberIds?.forEach((userId) => {
    readStates[`${FORUM_ROOM_ID}:${userId}`] = {
      roomId: FORUM_ROOM_ID,
      userId,
      lastReadSeq: forumRoom.lastSeq,
      updatedAt: iso(nowMs - 20 * 60_000),
    };
  });

  /* Document room. */
  const docRoom: Room = {
    id: DOCUMENT_ROOM_ID,
    kind: "document",
    name: DOCUMENT_ROOM_ID,
    topic: "Living design system notes",
    ownerId: meId,
    lastSeq: 1,
    lastActivityAtMs: nowMs - 10 * 60 * 1000,
    createdAt: iso(nowMs - 15 * 24 * 60 * 60 * 1000),
    memberIds: [meId, "maya", "jonas", "priya"].filter((id) => !!users[id]),
  };
  rooms.push(docRoom);
  appendMembers(docRoom, docRoom.memberIds ?? [], meId);
  const documents: Record<string, Document> = {
    [DOCUMENT_ROOM_ID]: {
      roomId: DOCUMENT_ROOM_ID,
      title: "Design system notes",
      bodyMarkdown:
        "# Design system notes\n\n- One accent per view; let hierarchy breathe.\n- Compact density trims spacing, never contrast.\n- Reduced motion keeps transitions instantaneous.\n",
      revision: 1,
      updatedBy: "alex",
      updatedAt: iso(nowMs - 10 * 60 * 1000),
      createdAt: iso(nowMs - 15 * 24 * 60 * 60 * 1000),
    },
  };
  docRoom.memberIds?.forEach((userId) => {
    readStates[`${DOCUMENT_ROOM_ID}:${userId}`] = {
      roomId: DOCUMENT_ROOM_ID,
      userId,
      lastReadSeq: 1,
      updatedAt: iso(nowMs - 10 * 60 * 60 * 1000),
    };
  });

  const preferences: Record<string, UserPreferences> = {};
  for (const user of Object.values(users)) {
    preferences[user.id] = {
      appearance: defaultAppearance(),
      version: DEFAULT_PREFERENCES_VERSION,
      updatedAt: iso(nowMs - 24 * 60 * 60 * 1000),
    };
  }

  const workspaceDirectory = createDefaultWorkspaceDirectory();
  const workspaceAccess: Record<string, WorkspaceState> = {};
  for (const workspace of workspaceDirectory.workspaces) {
    workspaceAccess[workspace.id] = createWorkspaceAccessState(workspace);
  }
  return {
    schema: 1,
    seq,
    users,
    credentials,
    emailIndex,
    sessions: {},
    activeToken: null,
    rooms,
    activeWorkspaceId: workspaceDirectory.activeWorkspaceId,
    workspaces: workspaceDirectory.workspaces,
    channels: workspaceDirectory.channels,
    workspaceAccess,
    members,
    messages,
    readStates,
    forumPosts,
    forumComments,
    documents,
    preferences,
    preferenceRequests: {},
    passkeys: {
      alex: [
        {
          id: "pk-demo-1",
          name: "MacBook Touch ID",
          transports: ["internal"],
          backupEligible: true,
          backupState: false,
          createdAt: iso(nowMs - 20 * 24 * 60 * 60 * 1000),
          lastUsedAt: iso(nowMs - 2 * 24 * 60 * 60 * 1000),
        },
      ],
    },
    identities: {
      alex: [
        {
          provider: "github",
          email: DEMO_EMAIL,
          emailVerified: true,
          createdAt: iso(nowMs - 40 * 24 * 60 * 60 * 1000),
        },
      ],
    },
    recoveryCodes: { mfa: [...DEMO_RECOVERY_CODES] },
    mfaChallenges: {},
    ceremonies: {},
    verifications: {},
    passwordResets: {},
    uploads: {},
    roomRequests: {},
    projects: createSeedProjectsState(
      {
        nowMs: () => nowMs,
        currentUserId: () => meId,
        getUser: (userId) => users[userId],
      },
      { workspaceId: workspaceDirectory.activeWorkspaceId },
    ),
  };
}
