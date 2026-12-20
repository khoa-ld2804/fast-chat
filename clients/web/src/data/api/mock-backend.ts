/* In-memory deterministic mock backend implementing the proto-shaped ChatApi.
 * Pure TS (no Qwik/DOM): browser storage is injectable, SSR creates fresh
 * instances, and all mutations are synchronous internally with optional
 * deterministic latency. */
import { buildChatSeed } from "../../core/chat/seed.ts";
import {
  ChatApiError,
  apiErrors,
  normalizeEmail,
  validateDeviceId,
  validateDisplayName,
  validateDocumentBody,
  validateDocumentTitle,
  validateEmail,
  validateForumBody,
  validateForumComment,
  validateForumTitle,
  validateHandle,
  validatePassword,
  validateTotpCode,
} from "../../core/api/index.ts";
import { normalizeAppearancePreferences } from "../../core/appearance/preferences.ts";
import {
  foldText,
  makeSnippet,
  plainTextFromMarkdown,
  termVariants,
  tokenizeQuery,
} from "../../core/search/text.ts";
import { normalizeWorkspaceState } from "../../core/permissions/seed.ts";
import type { WorkspaceState } from "../../core/permissions/types.ts";
import {
  createChannel as createWorkspaceChannelOp,
  createDefaultWorkspaceDirectory,
  createWorkspace as createWorkspaceOp,
  createWorkspaceAccessState,
  deleteWorkspace as deleteWorkspaceOp,
  findWorkspace as findWorkspaceRecord,
  normalizeWorkspaceDirectory,
  openDirectMessage as openWorkspaceDmOp,
  renameWorkspace as renameWorkspaceOp,
  selectWorkspace as selectWorkspaceOp,
  updateWorkspaceGeneral as updateWorkspaceGeneralOp,
  type WorkspaceDirectory,
} from "../../core/workspace/index.ts";
import type {
  ApiTransport,
} from "../../core/api/client.ts";
import {
  MockProjectsBackend,
  createSeedProjectsState,
  type MockProjectsHost,
  type MockProjectsState,
} from "../projects/mock-backend.ts";
import type {
  AppearancePreferences,
  Attachment,
  AuthResult,
  AuthMethod,
  ChatApi,
  CompleteUploadRequest,
  CreateForumCommentRequest,
  CreateForumPostRequest,
  CreateRoomRequest,
  CreateUploadRequest,
  DeleteForumCommentRequest,
  DeleteForumPostRequest,
  DeleteMessageRequest,
  DeletePasskeyRequest,
  DisableTotpRequest,
  Document,
  EditMessageRequest,
  EmptyResponse,
  FinishPasskeyAssertionRequest,
  FinishPasskeyRegistrationRequest,
  ForumComment,
  ForumPost,
  ForumPostSort,
  ForumVoteResult,
  ForumVoteValue,
  GetHistoryRequest,
  GetHistoryResponse,
  GetPresenceRequest,
  GetPresenceResponse,
  GetReadStatesRequest,
  ListForumCommentsRequest,
  ListForumPostsRequest,
  ListRoomsRequest,
  LoginEmailRequest,
  MfaChallenge,
  MfaMethod,
  Message,
  PasskeyAssertionResult,
  PasskeyInfo,
  PinMessageRequest,
  PinMessageResponse,
  ReadState,
  RefreshSessionResponse,
  RegisterEmailRequest,
  RealtimeEvent,
  ResetPasswordRequest,
  RevokeSessionRequest,
  Room,
  RoomEvent,
  RoomMember,
  SearchMessagesRequest,
  SearchMessagesResponse,
  SendMessageRequest,
  SendTypingRequest,
  SessionGrant,
  SessionInfo,
  SetForumVoteRequest,
  StepUpRequest,
  StepUpResponse,
  UpdateDocumentRequest,
  UpdateForumCommentRequest,
  UpdateForumPostRequest,
  ToggleMessageReactionRequest,
  ToggleMessageReactionResponse,
  UpdatePreferencesRequest,
  User,
  UserEvent,
  UserPreferences,
  Workspace,
  WorkspaceChannel,
  WorkspaceDirectoryView,
  WorkspaceMutationResponse,
  SelectWorkspaceRequest,
  CreateWorkspaceRequest,
  UpdateWorkspaceGeneralRequest,
  RenameWorkspaceRequest,
  DeleteWorkspaceRequest,
  CreateWorkspaceChannelRequest,
  OpenWorkspaceDmRequest,
  GetWorkspaceAccessRequest,
  UpdateWorkspaceAccessRequest,
  WorkspaceAccessResponse,
  RealtimeSubscriptionHooks,
} from "../../core/api/types.ts";

export interface ApiStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface MockBackendOptions {
  /** Deterministic artificial latency in ms (default 12; use 0 in tests). */
  latencyMs?: number;
  /** Injectable clock (epoch ms). */
  now?: () => number;
  /** Injectable storage; pass null to disable persistence. */
  storage?: ApiStorage | null;
  storageKey?: string;
  /** Debug helper to retrieve verification/reset tokens in tests. */
  exposeTokens?: boolean;
}

export const DEMO_EMAIL = "alex@example.com";
export const DEMO_PASSWORD = "demo-password";
export const DEMO_MFA_EMAIL = "mfa@example.com";
export const DEMO_MFA_PASSWORD = "mfa-password";
export const DEMO_TOTP_CODE = "123456";
export const DEMO_RECOVERY_CODES = [
  "recovery-0001",
  "recovery-0002",
  "recovery-0003",
  "recovery-0004",
  "recovery-0005",
  "recovery-0006",
  "recovery-0007",
  "recovery-0008",
  "recovery-0009",
  "recovery-0010",
];

export const FORUM_ROOM_ID = "design-review";
export const DOCUMENT_ROOM_ID = "design-notes";
export const DEFAULT_STORAGE_KEY = "chat.mock.api.v1";
export const DEFAULT_PREFERENCES_VERSION = 1;

interface StoredSession {
  token: string;
  info: SessionInfo;
  userId: string;
}

interface StoredUpload {
  attachment: Attachment;
  userId: string;
  roomId?: string;
}

interface StoredCeremony {
  kind: "passkey-register" | "passkey-assert" | "totp-enroll";
  userId?: string;
  purpose?: "login" | "step_up";
  name?: string;
  expiresAtMs: number;
  secret?: string;
}

interface MockState {
  schema: 1;
  seq: number;
  users: Record<string, User>;
  credentials: Record<string, { userId: string; password: string }>;
  emailIndex: Record<string, string>;
  sessions: Record<string, StoredSession>;
  activeToken: string | null;
  rooms: Room[];
  activeWorkspaceId: string;
  workspaces: Workspace[];
  channels: WorkspaceChannel[];
  workspaceAccess: Record<string, WorkspaceState>;
  members: RoomMember[];
  messages: Record<string, Message[]>;
  readStates: Record<string, ReadState>;
  forumPosts: Record<string, ForumPost>;
  forumComments: Record<string, ForumComment>;
  documents: Record<string, Document>;
  preferences: Record<string, UserPreferences>;
  preferenceRequests: Record<string, UserPreferences>;
  passkeys: Record<string, PasskeyInfo[]>;
  identities: Record<string, { provider: string; email?: string; emailVerified: boolean; createdAt: string }[]>;
  recoveryCodes: Record<string, string[]>;
  mfaChallenges: Record<string, { userId: string; expiresAtMs: number; methods: MfaMethod[] }>;
  ceremonies: Record<string, StoredCeremony>;
  verifications: Record<string, { userId: string; email: string; expiresAtMs: number }>;
  passwordResets: Record<string, { userId: string; expiresAtMs: number }>;
  uploads: Record<string, StoredUpload>;
  roomRequests: Record<string, string>;
  projects: MockProjectsState;
}

const encoder = new TextEncoder();

function utf8(value: string): number {
  return encoder.encode(value).length;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function defaultAppearance(): AppearancePreferences {
  return normalizeAppearancePreferences({});
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function safeStorage(options: MockBackendOptions): ApiStorage | null {
  if (options.storage !== undefined) return options.storage;
  try {
    if (typeof localStorage !== "undefined") return localStorage;
  } catch {
    /* storage blocked */
  }
  return null;
}

function defaultNow(): number {
  return Date.now();
}

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

function idempotencyKey(value: string | undefined, field: string): string | null {
  if (value === undefined || value === "") return null;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(value)) {
    throw apiErrors.invalidArgument("Request id must be 1–64 letters, digits, _ or -", field);
  }
  return value;
}

/* ---------------- seed data ---------------- */

function createSeedState(nowMs: number): MockState {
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
          ? [meId, room.userId].filter((id, i, all) => !!users[id] && all.indexOf(id) === i)
          : Object.keys(users).filter((id) => id !== "mfa");
    const ownerId = memberIds.includes(meId) ? meId : (memberIds[0] ?? meId);
    const roomMessages = (chatSeed.messages[room.id] ?? []).map((message, index): Message => {
      const attachments: Attachment[] = (message.attachments ?? []).map((att) => {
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
      });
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
        ...(message.deleted ? { deletedAt: iso(nowMs - 60_000), text: "" } : {}),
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
    });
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
    memberIds: [meId, "maya", "jonas", "priya", "theo", "sofia"].filter((id) => !!users[id]),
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

/* ---------------- mock keyword search helpers ---------------- */

function searchScoreText(text: string, tokens: readonly string[]): number {
  if (!text || tokens.length === 0) return 0;
  const folded = foldText(text);
  let score = 0;
  for (const token of tokens) {
    const variants = termVariants(token);
    let matched = "";
    for (const variant of variants) {
      if (variant && folded.includes(variant)) {
        matched = variant;
        break;
      }
    }
    if (!matched) return 0;
    let from = 0;
    let count = 0;
    while (from <= folded.length - matched.length) {
      const index = folded.indexOf(matched, from);
      if (index < 0) break;
      count += 1;
      from = index + matched.length;
    }
    score += count;
  }
  return Math.round(score * 100) / 100;
}

function decodeSearchCursor(raw: string | undefined): number | null {
  if (!raw) return 0;
  const match = /^o:(\d+)$/.exec(raw);
  if (!match) return null;
  const offset = Number(match[1]);
  return Number.isSafeInteger(offset) && offset >= 0 ? offset : null;
}

function encodeSearchCursor(offset: number): string {
  return `o:${offset}`;
}

/* ---------------- mock backend ---------------- */

export class MockChatBackend implements ChatApi {
  private state: MockState;
  private storage: ApiStorage | null;
  private readonly storageKey: string;
  private readonly nowFn: () => number;
  private latencyMs: number;
  private readonly projectsBackend: MockProjectsBackend;
  private readonly listeners = new Set<{
    rooms: Set<string>;
    projects: Set<string>;
    userId: string;
    onEvent: (event: RealtimeEvent) => void;
    active: boolean;
  }>();

  readonly auth: ChatApi["auth"];
  readonly session: ChatApi["session"];
  readonly rooms: ChatApi["rooms"];
  readonly messages: ChatApi["messages"];
  readonly forum: ChatApi["forum"];
  readonly documents: ChatApi["documents"];
  readonly attachments: ChatApi["attachments"];
  readonly realtime: ChatApi["realtime"];
  readonly search: ChatApi["search"];
  readonly workspaces: ChatApi["workspaces"];
  readonly projects: ChatApi["projects"];

  constructor(options: MockBackendOptions = {}) {
    this.nowFn = options.now ?? defaultNow;
    this.latencyMs = Math.max(0, options.latencyMs ?? 12);
    this.storage = safeStorage(options);
    this.storageKey = options.storageKey ?? DEFAULT_STORAGE_KEY;
    this.state = this.loadOrSeed();
    if (!this.state.projects) {
      const userId = Object.keys(this.state.users)[0] ?? "alex";
      this.state.projects = createSeedProjectsState(
        {
          nowMs: () => this.nowFn(),
          currentUserId: () => userId,
          getUser: (id) => this.state.users[id],
        },
        { workspaceId: this.state.activeWorkspaceId },
      );
    }
    this.projectsBackend = new MockProjectsBackend(this.createProjectsHost(), this.state.projects);
    const projectCall = <T>(fn: () => T): Promise<T> =>
      this.arrive().then(() => fn());
    this.projects = {
      createProject: (req) => projectCall(() => this.projectsBackend.createProject(req)),
      getProject: (req) => projectCall(() => this.projectsBackend.getProject(req)),
      listProjects: (req) => projectCall(() => this.projectsBackend.listProjects(req)),
      updateProject: (req) => projectCall(() => this.projectsBackend.updateProject(req)),
      archiveProject: (req) => projectCall(() => this.projectsBackend.archiveProject(req)),
      unarchiveProject: (req) => projectCall(() => this.projectsBackend.unarchiveProject(req)),
      deleteProject: (req) => projectCall(() => this.projectsBackend.deleteProject(req)),
      joinProject: (req) => projectCall(() => this.projectsBackend.joinProject(req)),
      listProjectMembers: (req) => projectCall(() => this.projectsBackend.listProjectMembers(req)),
      setProjectMember: (req) => projectCall(() => this.projectsBackend.setProjectMember(req)),
      removeProjectMember: (req) => projectCall(() => this.projectsBackend.removeProjectMember(req)),
      createSection: (req) => projectCall(() => this.projectsBackend.createSection(req)),
      updateSection: (req) => projectCall(() => this.projectsBackend.updateSection(req)),
      moveSection: (req) => projectCall(() => this.projectsBackend.moveSection(req)),
      deleteSection: (req) => projectCall(() => this.projectsBackend.deleteSection(req)),
      createLabel: (req) => projectCall(() => this.projectsBackend.createLabel(req)),
      updateLabel: (req) => projectCall(() => this.projectsBackend.updateLabel(req)),
      deleteLabel: (req) => projectCall(() => this.projectsBackend.deleteLabel(req)),
      createTask: (req) => projectCall(() => this.projectsBackend.createTask(req)),
      getTask: (req) => projectCall(() => this.projectsBackend.getTask(req)),
      listTasks: (req) => projectCall(() => this.projectsBackend.listTasks(req)),
      listMyTasks: (req) => projectCall(() => this.projectsBackend.listMyTasks(req)),
      updateTask: (req) => projectCall(() => this.projectsBackend.updateTask(req)),
      moveTask: (req) => projectCall(() => this.projectsBackend.moveTask(req)),
      deleteTask: (req) => projectCall(() => this.projectsBackend.deleteTask(req)),
      toggleTaskWatch: (req) => projectCall(() => this.projectsBackend.toggleTaskWatch(req)),
      addChecklistItem: (req) => projectCall(() => this.projectsBackend.addChecklistItem(req)),
      updateChecklistItem: (req) =>
        projectCall(() => this.projectsBackend.updateChecklistItem(req)),
      deleteChecklistItem: (req) =>
        projectCall(() => this.projectsBackend.deleteChecklistItem(req)),
      listTaskComments: (req) => projectCall(() => this.projectsBackend.listTaskComments(req)),
      createTaskComment: (req) => projectCall(() => this.projectsBackend.createTaskComment(req)),
      updateTaskComment: (req) => projectCall(() => this.projectsBackend.updateTaskComment(req)),
      deleteTaskComment: (req) => projectCall(() => this.projectsBackend.deleteTaskComment(req)),
      bindTaskAttachment: (req) =>
        projectCall(() => this.projectsBackend.bindTaskAttachment(req)),
      unbindTaskAttachment: (req) =>
        projectCall(() => this.projectsBackend.unbindTaskAttachment(req)),
      addTaskLink: (req) => projectCall(() => this.projectsBackend.addTaskLink(req)),
      removeTaskLink: (req) => projectCall(() => this.projectsBackend.removeTaskLink(req)),
      createTaskFromMessage: (req) =>
        projectCall(() => this.projectsBackend.createTaskFromMessage(req)),
      resolveTaskRefs: (req) => projectCall(() => this.projectsBackend.resolveTaskRefs(req)),
      syncProject: (req) => projectCall(() => this.projectsBackend.syncProject(req)),
      listNotifications: (req) => projectCall(() => this.projectsBackend.listNotifications(req)),
      markNotificationsRead: (req) =>
        projectCall(() => this.projectsBackend.markNotificationsRead(req)),
    };

    this.auth = {
      registerEmail: (req) => this.registerEmail(req),
      loginEmail: (req) => this.loginEmail(req),
      verifyEmail: (req) => this.verifyEmail(req),
      resendVerificationEmail: (req) => this.resendVerificationEmail(req),
      requestPasswordReset: (req) => this.requestPasswordReset(req),
      resetPassword: (req) => this.resetPassword(req),
      changePassword: (req) => this.changePassword(req),
      beginPasskeyRegistration: (req = {}) => this.beginPasskeyRegistration(req),
      finishPasskeyRegistration: (req) => this.finishPasskeyRegistration(req),
      beginPasskeyAssertion: (req) => this.beginPasskeyAssertion(req),
      finishPasskeyAssertion: (req) => this.finishPasskeyAssertion(req),
      listPasskeys: () => this.listPasskeys(),
      deletePasskey: (req) => this.deletePasskey(req),
      listOidcProviders: () => this.listOidcProviders(),
      exchangeAuthCode: (req) => this.exchangeAuthCode(req),
      beginOidcLink: (req) => this.beginOidcLink(req),
      unlinkOidcIdentity: (req) => this.unlinkOidcIdentity(req),
      listIdentities: () => this.listIdentities(),
      completeMfa: (req) => this.completeMfa(req),
      getMfaStatus: () => this.getMfaStatus(),
      beginTotpEnrollment: () => this.beginTotpEnrollment(),
      confirmTotpEnrollment: (req) => this.confirmTotpEnrollment(req),
      disableTotp: (req) => this.disableTotp(req),
      regenerateRecoveryCodes: (req) => this.regenerateRecoveryCodes(req),
      stepUp: (req) => this.stepUp(req),
    };
    this.session = {
      getMe: () => this.getMe(),
      refreshSession: () => this.refreshSession(),
      logout: () => this.logout(),
      logoutAll: () => this.logoutAll(),
      listSessions: () => this.listSessions(),
      revokeSession: (req) => this.revokeSession(req),
      getPreferences: () => this.getPreferences(),
      updatePreferences: (req) => this.updatePreferences(req),
    };
    this.rooms = {
      createRoom: (req) => this.createRoom(req),
      listRooms: (req = {}) => this.listRooms(req),
      getRoom: (req) => this.getRoom(req),
      joinRoom: (req) => this.joinRoom(req),
      leaveRoom: (req) => this.leaveRoom(req),
      markRead: (req) => this.markRead(req),
      getReadStates: (req) => this.getReadStates(req),
    };
    this.messages = {
      sendMessage: (req) => this.sendMessage(req),
      editMessage: (req) => this.editMessage(req),
      deleteMessage: (req) => this.deleteMessage(req),
      getHistory: (req) => this.getHistory(req),
      toggleMessageReaction: (req) => this.toggleMessageReaction(req),
      pinMessage: (req) => this.pinMessage(req),
    };
    this.forum = {
      listForumPosts: (req) => this.listForumPosts(req),
      createForumPost: (req) => this.createForumPost(req),
      updateForumPost: (req) => this.updateForumPost(req),
      deleteForumPost: (req) => this.deleteForumPost(req),
      listForumComments: (req) => this.listForumComments(req),
      createForumComment: (req) => this.createForumComment(req),
      updateForumComment: (req) => this.updateForumComment(req),
      deleteForumComment: (req) => this.deleteForumComment(req),
      setForumVote: (req) => this.setForumVote(req),
    };
    this.documents = {
      getDocument: (req) => this.getDocument(req),
      updateDocument: (req) => this.updateDocument(req),
    };
    this.attachments = {
      createUpload: (req) => this.createUpload(req),
      completeUpload: (req) => this.completeUpload(req),
    };
    this.realtime = {
      subscribe: (rooms, onEvent, projectIds, hooks) =>
        this.subscribe(rooms, onEvent, projectIds, hooks),
      sendTyping: (req) => this.sendTyping(req),
      getPresence: (req) => this.getPresence(req),
    };
    this.workspaces = {
      list: () => this.listWorkspaces(),
      select: (req) => this.selectWorkspace(req),
      create: (req) => this.createWorkspace(req),
      updateGeneral: (req) => this.updateWorkspaceGeneral(req),
      rename: (req) => this.renameWorkspace(req),
      deleteWorkspace: (req) => this.deleteWorkspace(req),
      createChannel: (req) => this.createWorkspaceChannel(req),
      openDirectMessage: (req) => this.openWorkspaceDirectMessage(req),
      getAccess: (req) => this.getWorkspaceAccess(req),
      updateAccess: (req) => this.updateWorkspaceAccess(req),
      reset: () => this.resetWorkspaces(),
    };
    this.search = {
      searchMessages: (req) => this.searchMessages(req),
      searchTasks: (req) => this.searchTasks(req),
    };
  }

  /* ---- public persistence/auth helpers (not proto RPCs) ---- */

  get latency(): number {
    return this.latencyMs;
  }

  setLatency(ms: number): void {
    this.latencyMs = Math.max(0, ms);
  }

  /** Select which opaque session token subsequent calls authenticate with. */
  setActiveToken(token: string | null): void {
    this.state.activeToken = token;
    this.persist();
  }

  getActiveToken(): string | null {
    return this.state.activeToken;
  }

  /** Read-only snapshot (tests/debug). */
  snapshot(): MockState {
    return clone(this.state);
  }

  reset(): void {
    this.state = createSeedState(this.nowFn());
    this.persist();
  }

  peekVerificationToken(email: string): string | null {
    const normalized = normalizeEmail(email);
    for (const [token, entry] of Object.entries(this.state.verifications)) {
      if (entry.email === normalized) return token;
    }
    return null;
  }

  peekPasswordResetToken(email: string): string | null {
    const normalized = normalizeEmail(email);
    const userId = this.state.emailIndex[normalized];
    if (!userId) return null;
    for (const [token, entry] of Object.entries(this.state.passwordResets)) {
      if (entry.userId === userId) return token;
    }
    return null;
  }

  /* ---- workspaces (company directory extension) ---- */

  private workspaceDirectory(): WorkspaceDirectory {
    return {
      schema: 1,
      activeWorkspaceId: this.state.activeWorkspaceId,
      workspaces: this.state.workspaces,
      channels: this.state.channels,
    };
  }

  private workspaceAccessView(): Record<string, WorkspaceState> {
    const access: Record<string, WorkspaceState> = {};
    for (const workspace of this.state.workspaces) {
      access[workspace.id] =
        this.state.workspaceAccess[workspace.id] ?? createWorkspaceAccessState(workspace);
    }
    return clone(access);
  }

  private workspaceView(): WorkspaceDirectoryView {
    return {
      workspaces: clone(this.state.workspaces),
      activeWorkspaceId: this.state.activeWorkspaceId,
      channels: clone(this.state.channels),
      access: this.workspaceAccessView(),
    };
  }

  private reconcileWorkspaceAccess(directory: WorkspaceDirectory): void {
    const next: Record<string, WorkspaceState> = {};
    for (const workspace of directory.workspaces) {
      next[workspace.id] = createWorkspaceAccessState(
        workspace,
        this.state.workspaceAccess[workspace.id],
      );
    }
    this.state.workspaceAccess = next;
  }

  private commitWorkspaceDirectory(
    directory: WorkspaceDirectory,
    extra: { workspace?: Workspace; channel?: WorkspaceChannel; created?: boolean } = {},
  ): WorkspaceMutationResponse {
    this.state.activeWorkspaceId = directory.activeWorkspaceId;
    this.state.workspaces = directory.workspaces;
    this.state.channels = directory.channels;
    this.reconcileWorkspaceAccess(directory);
    this.persist();
    return {
      ...this.workspaceView(),
      ...(extra.workspace ? { workspace: clone(extra.workspace) } : {}),
      ...(extra.channel ? { channel: clone(extra.channel) } : {}),
      ...(extra.created !== undefined ? { created: extra.created } : {}),
    };
  }

  private appendWorkspaceRoom(channel: WorkspaceChannel): void {
    if (this.state.rooms.some((room) => room.id === channel.id)) return;
    const kind: Room["kind"] =
      channel.kind === "dm"
        ? "direct"
        : channel.kind === "forum"
          ? "forum"
          : channel.kind === "document"
            ? "document"
            : "group";
    const now = this.nowMs();
    const room: Room = {
      id: channel.id,
      kind,
      name: channel.name,
      topic: channel.topic,
      ownerId: channel.createdBy,
      lastSeq: 0,
      lastActivityAtMs: now,
      createdAt: channel.createdAt,
      memberIds: [...channel.memberIds],
    };
    this.state.rooms.push(room);
    for (const memberId of channel.memberIds) {
      if (!this.state.users[memberId]) continue;
      this.state.members.push({
        roomId: room.id,
        userId: memberId,
        role: memberId === channel.createdBy ? "owner" : "member",
        joinedAt: channel.createdAt,
      });
    }
    this.state.readStates[`${room.id}:${channel.createdBy}`] = {
      roomId: room.id,
      userId: channel.createdBy,
      lastReadSeq: 0,
      updatedAt: iso(now),
    };
  }

  async listWorkspaces(): Promise<WorkspaceDirectoryView> {
    await this.arrive();
    this.requireUserId();
    return this.workspaceView();
  }

  async selectWorkspace(req: SelectWorkspaceRequest): Promise<WorkspaceMutationResponse> {
    await this.arrive();
    this.requireUserId();
    const result = selectWorkspaceOp(this.workspaceDirectory(), req?.workspaceId ?? "");
    if (!result.ok) throw apiErrors.notFound(result.error);
    if (!result.changed) {
      return { ...this.workspaceView(), ...(result.workspace ? { workspace: clone(result.workspace) } : {}) };
    }
    return this.commitWorkspaceDirectory(result.directory, {
      ...(result.workspace ? { workspace: result.workspace } : {}),
      created: false,
    });
  }

  async createWorkspace(req: CreateWorkspaceRequest): Promise<WorkspaceMutationResponse> {
    await this.arrive();
    const userId = this.requireUserId();
    const result = createWorkspaceOp(this.workspaceDirectory(), {
      name: req?.name ?? "",
      initials: req?.initials,
      ownerId: userId,
      createdAt: iso(this.nowMs()),
    });
    if (!result.ok) {
      throw apiErrors.invalidArgument(result.error ?? "Invalid workspace", result.field);
    }
    return this.commitWorkspaceDirectory(result.directory, {
      ...(result.workspace ? { workspace: result.workspace } : {}),
      created: true,
    });
  }

  async updateWorkspaceGeneral(
    req: UpdateWorkspaceGeneralRequest,
  ): Promise<WorkspaceMutationResponse> {
    await this.arrive();
    this.requireUserId();
    const result = updateWorkspaceGeneralOp(
      this.workspaceDirectory(),
      req?.workspaceId ?? "",
      {
        name: req?.name ?? "",
        icon: req?.icon ?? "",
        domain: req?.domain ?? "",
        inviteCode: req?.inviteCode ?? "",
      },
    );
    if (!result.ok) {
      if (result.error === "That workspace no longer exists.") {
        throw apiErrors.notFound(result.error);
      }
      throw apiErrors.invalidArgument(result.error ?? "Invalid workspace details", result.field);
    }
    if (!result.changed) {
      return { ...this.workspaceView(), ...(result.workspace ? { workspace: clone(result.workspace) } : {}) };
    }
    return this.commitWorkspaceDirectory(result.directory, {
      ...(result.workspace ? { workspace: result.workspace } : {}),
    });
  }

  async renameWorkspace(req: RenameWorkspaceRequest): Promise<WorkspaceMutationResponse> {
    await this.arrive();
    this.requireUserId();
    const result = renameWorkspaceOp(this.workspaceDirectory(), req?.workspaceId ?? "", req?.name ?? "");
    if (!result.ok) {
      if (result.error === "That workspace no longer exists.") {
        throw apiErrors.notFound(result.error);
      }
      throw apiErrors.invalidArgument(result.error ?? "Invalid workspace name", result.field);
    }
    if (!result.changed) {
      return { ...this.workspaceView(), ...(result.workspace ? { workspace: clone(result.workspace) } : {}) };
    }
    return this.commitWorkspaceDirectory(result.directory, {
      ...(result.workspace ? { workspace: result.workspace } : {}),
    });
  }

  async deleteWorkspace(req: DeleteWorkspaceRequest): Promise<WorkspaceMutationResponse> {
    await this.arrive();
    this.requireUserId();
    const directory = this.workspaceDirectory();
    const workspaceId = req?.workspaceId ?? "";
    if (!findWorkspaceRecord(directory, workspaceId)) {
      throw apiErrors.notFound("That workspace no longer exists.");
    }
    const result = deleteWorkspaceOp(directory, workspaceId);
    if (!result.ok) {
      throw apiErrors.invalidArgument(result.error ?? "Workspace can't be deleted", "workspaceId");
    }
    const removedRoomIds = new Set(
      directory.channels
        .filter((channel) => channel.workspaceId === workspaceId)
        .map((channel) => channel.id),
    );
    this.state.rooms = this.state.rooms.filter((room) => !removedRoomIds.has(room.id));
    this.state.members = this.state.members.filter((member) =>
      this.state.rooms.some((room) => room.id === member.roomId),
    );
    return this.commitWorkspaceDirectory(result.directory, {
      ...(result.workspace ? { workspace: result.workspace } : {}),
    });
  }

  async createWorkspaceChannel(
    req: CreateWorkspaceChannelRequest,
  ): Promise<WorkspaceMutationResponse> {
    await this.arrive();
    const userId = this.requireUserId();
    const result = createWorkspaceChannelOp(
      this.workspaceDirectory(),
      req?.workspaceId ?? "",
      {
        name: req?.name ?? "",
        kind: req?.kind,
        topic: req?.topic,
        category: req?.category,
        createdBy: userId,
        createdAt: iso(this.nowMs()),
      },
    );
    if (!result.ok) {
      if (result.error === "That workspace no longer exists.") {
        throw apiErrors.notFound(result.error);
      }
      throw apiErrors.invalidArgument(result.error ?? "Invalid channel", result.field);
    }
    if (result.channel) this.appendWorkspaceRoom(result.channel);
    return this.commitWorkspaceDirectory(result.directory, {
      ...(result.channel ? { channel: result.channel } : {}),
      created: true,
    });
  }

  async resetWorkspaces(): Promise<WorkspaceDirectoryView> {
    await this.arrive();
    this.requireUserId();
    const seeded = createDefaultWorkspaceDirectory();
    this.state.activeWorkspaceId = seeded.activeWorkspaceId;
    this.state.workspaces = seeded.workspaces;
    this.state.channels = seeded.channels;
    const access: Record<string, WorkspaceState> = {};
    for (const workspace of seeded.workspaces) {
      access[workspace.id] = createWorkspaceAccessState(workspace);
    }
    this.state.workspaceAccess = access;
    this.persist();
    return this.workspaceView();
  }

  async getWorkspaceAccess(req: GetWorkspaceAccessRequest): Promise<WorkspaceAccessResponse> {
    await this.arrive();
    this.requireUserId();
    const workspace = this.state.workspaces.find((item) => item.id === req?.workspaceId);
    if (!workspace) throw apiErrors.notFound("That workspace no longer exists.");
    const state =
      this.state.workspaceAccess[workspace.id] ?? createWorkspaceAccessState(workspace);
    return { workspaceId: workspace.id, state: clone(state) };
  }

  async updateWorkspaceAccess(req: UpdateWorkspaceAccessRequest): Promise<WorkspaceAccessResponse> {
    await this.arrive();
    this.requireUserId();
    const workspace = this.state.workspaces.find((item) => item.id === req?.workspaceId);
    if (!workspace) throw apiErrors.notFound("That workspace no longer exists.");
    if (!isRecord(req?.state)) {
      throw apiErrors.invalidArgument("Workspace access state is required", "state");
    }
    const state = createWorkspaceAccessState(
      workspace,
      normalizeWorkspaceState(req.state as unknown as WorkspaceState),
    );
    this.state.workspaceAccess[workspace.id] = state;
    this.persist();
    return { workspaceId: workspace.id, state: clone(state) };
  }

  async openWorkspaceDirectMessage(
    req: OpenWorkspaceDmRequest,
  ): Promise<WorkspaceMutationResponse> {
    await this.arrive();
    this.requireUserId();
    const result = openWorkspaceDmOp(this.workspaceDirectory(), req?.workspaceId ?? "", {
      userId: req?.userId ?? "",
      userName: req?.userName,
      createdAt: iso(this.nowMs()),
    });
    if (!result.ok) {
      if (result.error === "That workspace no longer exists.") {
        throw apiErrors.notFound(result.error);
      }
      throw apiErrors.invalidArgument(result.error ?? "Invalid direct message", result.field);
    }
    if (result.changed && result.channel) this.appendWorkspaceRoom(result.channel);
    return this.commitWorkspaceDirectory(result.directory, {
      ...(result.channel ? { channel: result.channel } : {}),
      created: result.changed === true,
    });
  }

  /* ---- infra ---- */

  private loadOrSeed(): MockState {
    if (this.storage) {
      try {
        const raw = this.storage.getItem(this.storageKey);
        if (raw) {
          const parsed = JSON.parse(raw) as unknown;
          if (isRecord(parsed) && parsed.schema === 1 && isRecord(parsed.users)) {
            const state = parsed as unknown as MockState;
            const directory = normalizeWorkspaceDirectory({
              activeWorkspaceId: state.activeWorkspaceId,
              workspaces: state.workspaces,
              channels: state.channels,
            });
            state.activeWorkspaceId = directory.activeWorkspaceId;
            state.workspaces = directory.workspaces;
            state.channels = directory.channels;
            const rawAccess = isRecord(state.workspaceAccess) ? state.workspaceAccess : {};
            const access: Record<string, WorkspaceState> = {};
            for (const workspace of directory.workspaces) {
              const candidate = rawAccess[workspace.id];
              access[workspace.id] = isRecord(candidate)
                ? createWorkspaceAccessState(workspace, candidate as unknown as WorkspaceState)
                : createWorkspaceAccessState(workspace);
            }
            state.workspaceAccess = access;
            return state;
          }
        }
      } catch {
        /* corrupt storage falls back to fresh seed */
      }
    }
    const seeded = createSeedState(this.nowFn());
    if (this.storage) {
      try {
        this.storage.setItem(this.storageKey, JSON.stringify(seeded));
      } catch {
        /* ignore quota errors */
      }
    }
    return seeded;
  }

  private persist(): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(this.storageKey, JSON.stringify(this.state));
    } catch {
      /* ignore quota errors */
    }
  }

  private async arrive(): Promise<void> {
    if (this.latencyMs > 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, this.latencyMs));
    }
  }

  private nextId(prefix: string): string {
    this.state.seq += 1;
    return `${prefix}-${this.state.seq}`;
  }

  private nowMs(): number {
    return this.nowFn();
  }

  private sessionUserId(): string {
    const token = this.state.activeToken;
    if (!token) throw apiErrors.unauthenticated();
    const stored = this.state.sessions[token];
    if (!stored) throw apiErrors.unauthenticated("Session is invalid");
    if (stored.info.expiresAt <= iso(this.nowMs()) || (stored.info as SessionInfo & { revokedAt?: string }).revokedAt) {
      throw apiErrors.unauthenticated("Session expired");
    }
    return stored.userId;
  }

  private requireUserId(): string {
    return this.sessionUserId();
  }

  private requireUser(): User {
    const userId = this.requireUserId();
    const user = this.state.users[userId];
    if (!user) throw apiErrors.unauthenticated();
    return user;
  }

  private sessionInfoFor(stored: StoredSession, currentToken: string): SessionInfo {
    return { ...stored.info, current: stored.token === currentToken };
  }

  private createSession(
    user: User,
    method: AuthMethod,
    deviceId: string,
    deviceName: string | undefined,
    mfaVerified: boolean,
  ): SessionGrant {
    const now = this.nowMs();
    const token = `ct1_mock_${this.nextId("sess")}_${this.state.seq.toString(36)}`;
    const sessionId = this.nextId("session");
    const expiresAt = iso(now + 7 * 24 * 60 * 60 * 1000);
    const info: SessionInfo = {
      id: sessionId,
      deviceId,
      ...(deviceName ? { deviceName } : {}),
      authMethod: method,
      mfaVerified,
      createdAt: iso(now),
      lastUsedAt: iso(now),
      expiresAt,
      current: true,
    };
    this.state.sessions[token] = {
      token,
      userId: user.id,
      info,
    };
    this.state.activeToken = token;
    return {
      token,
      sessionId,
      expiresAt,
      user: clone(user),
      authMethod: method,
      mfaVerified,
      emailVerified: user.emailVerified ?? false,
    };
  }

  private roomById(roomId: string): Room {
    const room = this.state.rooms.find((candidate) => candidate.id === roomId);
    if (!room) throw apiErrors.notFound("Room not found");
    return room;
  }

  private roomForMember(roomId: string, userId: string): Room {
    const room = this.roomById(roomId);
    const member = this.state.members.find((m) => m.roomId === roomId && m.userId === userId);
    if (!member) throw apiErrors.notFound("Room not found");
    return room;
  }

  private membership(roomId: string, userId: string): RoomMember | undefined {
    return this.state.members.find((m) => m.roomId === roomId && m.userId === userId);
  }

  private canModerate(roomId: string, userId: string): boolean {
    const role = this.membership(roomId, userId)?.role;
    return role === "admin" || role === "owner";
  }

  private nextRoomSeq(room: Room): number {
    room.lastSeq += 1;
    room.lastActivityAtMs = this.nowMs();
    return room.lastSeq;
  }

  private publishRoom(roomId: string, event: Omit<RoomEvent, "version" | "roomId">): void {
    const full: RoomEvent = { version: 1, roomId, ...event };
    for (const listener of [...this.listeners]) {
      if (!listener.active || !listener.rooms.has(roomId)) continue;
      listener.onEvent({ kind: "room", event: clone(full) });
    }
  }

  private publishUser(userId: string, event: Omit<UserEvent, "version" | "sentAtMs">): void {
    const full: UserEvent = { version: 1, sentAtMs: this.nowMs(), ...event };
    for (const listener of [...this.listeners]) {
      if (!listener.active || listener.userId !== userId) continue;
      listener.onEvent({ kind: "user", event: clone(full) });
    }
  }

  private publishProject(event: {
    projectId: string;
    seq: number;
    [key: string]: unknown;
  }): void {
    for (const listener of [...this.listeners]) {
      if (!listener.active || !listener.projects.has(event.projectId)) continue;
      listener.onEvent({ kind: "project", event: clone(event) as never });
    }
  }

  private createProjectsHost(): MockProjectsHost {
    const roomAccessible = (roomId: string, userId: string): boolean =>
      this.state.members.some((m) => m.roomId === roomId && m.userId === userId);
    return {
      nowMs: () => this.nowMs(),
      nextId: (prefix) => this.nextId(prefix),
      currentUserId: () => this.requireUserId(),
      getUser: (userId) => {
        const u = this.state.users[userId];
        return u
          ? { id: u.id, handle: u.handle, displayName: u.displayName, ...(u.avatarUrl ? { avatarUrl: u.avatarUrl } : {}) }
          : undefined;
      },
      userByHandle: (handle) => {
        const u = Object.values(this.state.users).find(
          (candidate) => candidate.handle.toLowerCase() === handle.toLowerCase(),
        );
        return u
          ? { id: u.id, handle: u.handle, displayName: u.displayName, ...(u.avatarUrl ? { avatarUrl: u.avatarUrl } : {}) }
          : undefined;
      },
      workspaceExists: (workspaceId) =>
        this.state.workspaces.some((w) => w.id === workspaceId),
      isWorkspaceMember: (workspaceId, userId) => {
        const workspace = this.state.workspaces.find((w) => w.id === workspaceId);
        return !!workspace && !!this.state.users[userId];
      },
      isWorkspaceAdmin: (workspaceId, userId) => {
        const workspace = this.state.workspaces.find((w) => w.id === workspaceId);
        if (!workspace) return false;
        if (workspace.ownerId === userId) return true;
        const access = this.state.workspaceAccess[workspaceId] as
          | { members?: Array<{ id?: string; userId?: string; role?: string }> }
          | undefined;
        const member = access?.members?.find((m) => (m.id ?? m.userId) === userId);
        return member?.role === "owner" || member?.role === "admin";
      },
      getAttachment: (attachmentId) => {
        const stored = this.state.uploads[attachmentId];
        if (!stored) return undefined;
        const att = stored.attachment;
        return {
          id: att.id,
          filename: att.filename,
          contentType: att.contentType,
          size: att.size,
          downloadUrl: att.downloadUrl,
          ownerId: stored.userId,
          status: att.status,
        };
      },
      resolveLinkTarget: (kind, refId, userId) => {
        if (kind === "external_url") {
          try {
            const parsed = new URL(refId);
            return { accessible: true, title: `${parsed.hostname}${parsed.pathname}` };
          } catch {
            return { accessible: false };
          }
        }
        if (kind === "message") {
          for (const room of this.state.rooms) {
            if (!roomAccessible(room.id, userId)) continue;
            const msg = (this.state.messages[room.id] ?? []).find((m) => m.id === refId);
            if (!msg || msg.deletedAt) continue;
            return {
              accessible: true,
              title: `#${room.name}`,
              snippet: msg.text.slice(0, 140),
            };
          }
          return { accessible: false };
        }
        if (kind === "room" || kind === "document_room") {
          const room = this.state.rooms.find((r) => r.id === refId);
          if (!room || !roomAccessible(room.id, userId)) return { accessible: false };
          return { accessible: true, title: room.name };
        }
        if (kind === "forum_post") {
          const post = this.state.forumPosts[refId];
          if (!post || post.deletedAt || !roomAccessible(post.roomId, userId)) {
            return { accessible: false };
          }
          return { accessible: true, title: post.title };
        }
        return { accessible: false };
      },
      resolveMessageSource: (messageId, userId) => {
        for (const room of this.state.rooms) {
          if (!roomAccessible(room.id, userId)) continue;
          const msg = (this.state.messages[room.id] ?? []).find((m) => m.id === messageId);
          if (!msg || msg.deletedAt) continue;
          const filename = msg.attachments?.[0]?.filename;
          return { text: msg.text ?? "", ...(filename ? { filename } : {}) };
        }
        return null;
      },
      publishProject: (event) =>
        this.publishProject(event as unknown as { projectId: string; seq: number; [key: string]: unknown }),
      publishUser: (userId, event) =>
        this.publishUser(userId, event as unknown as Omit<UserEvent, "version" | "sentAtMs">),
      persist: () => this.persist(),
    };
  }

  private publishTyping(roomId: string, userId: string, typing: boolean): void {
    const full = { roomId, userId, typing, sentAtMs: this.nowMs() };
    for (const listener of [...this.listeners]) {
      if (!listener.active || !listener.rooms.has(roomId)) continue;
      listener.onEvent({ kind: "typing", event: { ...full } });
    }
  }

  private readStateKey(roomId: string, userId: string): string {
    return `${roomId}:${userId}`;
  }

  private defaultAppearance(): AppearancePreferences {
    return defaultAppearance();
  }

  /* ---------------- AuthService ---------------- */

  async registerEmail(req: RegisterEmailRequest): Promise<{ userId?: string; verificationToken?: string }> {
    await this.arrive();
    const email = normalizeEmail(req.email ?? "");
    const emailError = validateEmail(email);
    if (emailError) throw apiErrors.invalidArgument(emailError, "email");
    const passwordError = validatePassword(req.password ?? "");
    if (passwordError) throw apiErrors.invalidArgument(passwordError, "password");
    const handle = (req.handle ?? "").trim().toLowerCase();
    const handleError = validateHandle(handle);
    if (handleError) throw apiErrors.invalidArgument(handleError, "handle");
    const displayName = req.displayName ?? handle;
    const nameError = validateDisplayName(displayName);
    if (nameError) throw apiErrors.invalidArgument(nameError, "displayName");
    if (this.state.emailIndex[email]) {
      throw new ChatApiError("already_exists", "An account with this email already exists", {
        field: "email",
      });
    }
    if (Object.values(this.state.users).some((u) => u.handle === handle)) {
      throw new ChatApiError("already_exists", "Handle is already taken", { field: "handle" });
    }
    const userId = this.nextId("user");
    const now = this.nowMs();
    this.state.users[userId] = {
      id: userId,
      handle,
      displayName: displayName.trim(),
      email,
      emailVerified: false,
      mfaEnabled: false,
      presence: "offline",
      createdAt: iso(now),
    };
    this.state.credentials[email] = { userId, password: req.password };
    this.state.emailIndex[email] = userId;
    const token = `verify_${this.nextId("tok")}`;
    this.state.verifications[token] = {
      userId,
      email,
      expiresAtMs: now + 24 * 60 * 60 * 1000,
    };
    this.persist();
    return { userId, verificationToken: token };
  }

  async loginEmail(req: LoginEmailRequest): Promise<AuthResult> {
    await this.arrive();
    const email = normalizeEmail(req.email ?? "");
    if (validateEmail(email)) throw apiErrors.invalidCredentials();
    const deviceError = validateDeviceId(req.deviceId ?? "");
    if (deviceError) throw apiErrors.invalidArgument(deviceError, "deviceId");
    const credential = this.state.credentials[email];
    if (!credential || credential.password !== req.password) {
      throw apiErrors.invalidCredentials();
    }
    const user = this.state.users[credential.userId];
    if (!user) throw apiErrors.invalidCredentials();
    if (!user.emailVerified) throw apiErrors.emailNotVerified();
    if (user.mfaEnabled) {
      const challengeToken = `mfa_${this.nextId("chal")}`;
      const expiresAtMs = this.nowMs() + 5 * 60 * 1000;
      const challenge: MfaChallenge = {
        challengeToken,
        expiresAt: iso(expiresAtMs),
        methods: ["totp", "recovery_code"],
      };
      this.state.mfaChallenges[challengeToken] = {
        userId: user.id,
        expiresAtMs,
        methods: challenge.methods,
      };
      this.persist();
      return { mfa: challenge };
    }
    const session = this.createSession(user, "password", req.deviceId, req.deviceName, false);
    this.persist();
    return { session };
  }

  async verifyEmail(req: { token: string }): Promise<{ userId?: string }> {
    await this.arrive();
    const token = req.token ?? "";
    const entry = this.state.verifications[token];
    if (!entry) throw apiErrors.invalidArgument("Verification link is invalid or expired", "token");
    if (entry.expiresAtMs < this.nowMs()) {
      delete this.state.verifications[token];
      this.persist();
      throw apiErrors.invalidArgument("Verification link is invalid or expired", "token");
    }
    const user = this.state.users[entry.userId];
    if (user) {
      user.emailVerified = true;
    }
    delete this.state.verifications[token];
    this.persist();
    return { userId: entry.userId };
  }

  async resendVerificationEmail(req: { email: string }): Promise<{ verificationToken?: string }> {
    await this.arrive();
    const email = normalizeEmail(req.email ?? "");
    const userId = this.state.emailIndex[email];
    const user = userId ? this.state.users[userId] : undefined;
    if (!user || user.emailVerified) return {};
    for (const [key, entry] of Object.entries(this.state.verifications)) {
      if (entry.email === email) delete this.state.verifications[key];
    }
    const token = `verify_${this.nextId("tok")}`;
    this.state.verifications[token] = {
      userId,
      email,
      expiresAtMs: this.nowMs() + 24 * 60 * 60 * 1000,
    };
    this.persist();
    return { verificationToken: token };
  }

  async requestPasswordReset(req: { email: string }): Promise<{ resetToken?: string }> {
    await this.arrive();
    const email = normalizeEmail(req.email ?? "");
    const userId = this.state.emailIndex[email];
    if (!userId) return {};
    for (const [key, entry] of Object.entries(this.state.passwordResets)) {
      if (entry.userId === userId) delete this.state.passwordResets[key];
    }
    const token = `reset_${this.nextId("tok")}`;
    this.state.passwordResets[token] = {
      userId,
      expiresAtMs: this.nowMs() + 30 * 60 * 1000,
    };
    this.persist();
    return { resetToken: token };
  }

  async resetPassword(req: ResetPasswordRequest): Promise<EmptyResponse> {
    await this.arrive();
    const passwordError = validatePassword(req.newPassword ?? "");
    if (passwordError) throw apiErrors.invalidArgument(passwordError, "newPassword");
    const entry = this.state.passwordResets[req.token ?? ""];
    if (!entry || entry.expiresAtMs < this.nowMs()) {
      throw apiErrors.invalidArgument("Reset link is invalid or expired", "token");
    }
    const user = this.state.users[entry.userId];
    if (!user?.email) throw apiErrors.notFound("Account not found");
    this.state.credentials[user.email] = { userId: user.id, password: req.newPassword };
    delete this.state.passwordResets[req.token];
    this.persist();
    return {};
  }

  async changePassword(req: { currentPassword: string; newPassword: string }): Promise<EmptyResponse> {
    await this.arrive();
    const user = this.requireUser();
    const passwordError = validatePassword(req.newPassword ?? "");
    if (passwordError) throw apiErrors.invalidArgument(passwordError, "newPassword");
    if (!user.email) throw apiErrors.notFound("Account not found");
    const credential = this.state.credentials[user.email];
    if (!credential || credential.password !== req.currentPassword) {
      throw apiErrors.invalidArgument("Current password is incorrect", "currentPassword");
    }
    credential.password = req.newPassword;
    this.persist();
    return {};
  }

  async beginPasskeyRegistration(req: { name?: string } = {}): Promise<{
    ceremonyId: string;
    publicKeyOptionsJson: string;
    expiresAt: string;
  }> {
    await this.arrive();
    const user = this.requireUser();
    const ceremonyId = this.nextId("pkreg");
    const expiresAtMs = this.nowMs() + 5 * 60 * 1000;
    const name = req.name?.trim() || "Passkey";
    this.state.ceremonies[ceremonyId] = {
      kind: "passkey-register",
      userId: user.id,
      name,
      expiresAtMs,
    };
    this.persist();
    return {
      ceremonyId,
      publicKeyOptionsJson: JSON.stringify({
        rp: { name: "Chat", id: "mock.chat.local" },
        user: { id: user.id, name: user.email ?? user.handle, displayName: user.displayName },
        challenge: ceremonyId,
        pubKeyCredParams: [{ type: "public-key", alg: -7 }],
      }),
      expiresAt: iso(expiresAtMs),
    };
  }

  async finishPasskeyRegistration(req: FinishPasskeyRegistrationRequest): Promise<PasskeyInfo> {
    await this.arrive();
    const user = this.requireUser();
    const ceremony = this.state.ceremonies[req.ceremonyId];
    if (
      !ceremony ||
      ceremony.kind !== "passkey-register" ||
      ceremony.userId !== user.id ||
      ceremony.expiresAtMs < this.nowMs()
    ) {
      throw apiErrors.invalidCode("Passkey ceremony is invalid or expired", "ceremonyId");
    }
    let parsed: Record<string, unknown> | null = null;
    try {
      const value = JSON.parse(req.credentialJson);
      if (isRecord(value)) parsed = value;
    } catch {
      parsed = null;
    }
    if (!parsed) throw apiErrors.invalidArgument("Invalid credential payload", "credentialJson");
    delete this.state.ceremonies[req.ceremonyId];
    const passkey: PasskeyInfo = {
      id: `pk-${this.nextId("pk")}`,
      name: req.name?.trim() || ceremony.name || "Passkey",
      transports: ["internal"],
      backupEligible: true,
      backupState: false,
      createdAt: iso(this.nowMs()),
    };
    const list = this.state.passkeys[user.id] ?? [];
    this.state.passkeys[user.id] = [...list, passkey];
    this.persist();
    return clone(passkey);
  }

  async beginPasskeyAssertion(req: {
    purpose?: "login" | "step_up";
    deviceId?: string;
    deviceName?: string;
  }): Promise<{ ceremonyId: string; publicKeyOptionsJson: string; expiresAt: string }> {
    await this.arrive();
    const purpose = req.purpose ?? "login";
    let userId: string | undefined;
    if (purpose === "step_up") {
      userId = this.requireUserId();
    } else {
      const deviceError = validateDeviceId(req.deviceId ?? "");
      if (deviceError) throw apiErrors.invalidArgument(deviceError, "deviceId");
      userId = this.state.emailIndex[DEMO_EMAIL] ?? "alex";
    }
    const ceremonyId = this.nextId("pkassert");
    const expiresAtMs = this.nowMs() + 5 * 60 * 1000;
    this.state.ceremonies[ceremonyId] = {
      kind: "passkey-assert",
      userId,
      purpose,
      expiresAtMs,
      name: req.deviceName,
    };
    this.persist();
    return {
      ceremonyId,
      publicKeyOptionsJson: JSON.stringify({
        challenge: ceremonyId,
        allowCredentials: [],
        rpId: "mock.chat.local",
      }),
      expiresAt: iso(expiresAtMs),
    };
  }

  async finishPasskeyAssertion(req: FinishPasskeyAssertionRequest): Promise<PasskeyAssertionResult> {
    await this.arrive();
    const ceremony = this.state.ceremonies[req.ceremonyId];
    if (!ceremony || ceremony.kind !== "passkey-assert" || ceremony.expiresAtMs < this.nowMs()) {
      throw apiErrors.invalidCode("Passkey ceremony is invalid or expired", "ceremonyId");
    }
    if (!req.credentialJson) {
      throw apiErrors.invalidArgument("Credential payload is required", "credentialJson");
    }
    delete this.state.ceremonies[req.ceremonyId];
    if (ceremony.purpose === "step_up") {
      const userId = this.requireUserId();
      if (ceremony.userId && ceremony.userId !== userId) throw apiErrors.permissionDenied();
      this.persist();
      return { stepUp: { stepUpExpiresAt: iso(this.nowMs() + 300_000) } };
    }
    const user = this.state.users[ceremony.userId ?? this.state.emailIndex[DEMO_EMAIL] ?? "alex"];
    if (!user) throw apiErrors.invalidCredentials();
    const session = this.createSession(
      user,
      "passkey",
      "passkey-device",
      ceremony.name ?? "Passkey device",
      true,
    );
    this.persist();
    return { auth: { session } };
  }

  async listPasskeys(): Promise<{ passkeys: PasskeyInfo[] }> {
    await this.arrive();
    const user = this.requireUser();
    return { passkeys: clone(this.state.passkeys[user.id] ?? []) };
  }

  async deletePasskey(req: DeletePasskeyRequest): Promise<EmptyResponse> {
    await this.arrive();
    const user = this.requireUser();
    const list = this.state.passkeys[user.id] ?? [];
    if (!list.some((passkey) => passkey.id === req.passkeyId)) {
      throw apiErrors.notFound("Passkey not found");
    }
    this.state.passkeys[user.id] = list.filter((passkey) => passkey.id !== req.passkeyId);
    this.persist();
    return {};
  }

  async listOidcProviders(): Promise<{ providers: { id: string; displayName: string }[] }> {
    await this.arrive();
    return {
      providers: [
        { id: "github", displayName: "GitHub" },
        { id: "google", displayName: "Google" },
      ],
    };
  }

  async exchangeAuthCode(req: { code: string; deviceId: string; deviceName?: string }): Promise<AuthResult> {
    await this.arrive();
    if (!req.code || !/^cta_|^demo/i.test(req.code)) {
      throw apiErrors.invalidArgument("Auth code is invalid or expired", "code");
    }
    const deviceError = validateDeviceId(req.deviceId ?? "");
    if (deviceError) throw apiErrors.invalidArgument(deviceError, "deviceId");
    const user = this.state.users[this.state.emailIndex[DEMO_EMAIL] ?? "alex"];
    if (!user) throw apiErrors.notFound("Account not found");
    const session = this.createSession(user, "oidc", req.deviceId, req.deviceName, false);
    this.persist();
    return { session };
  }

  async beginOidcLink(req: { providerId: string }): Promise<{ startUrl: string }> {
    await this.arrive();
    this.requireUser();
    if (!req.providerId) throw apiErrors.invalidArgument("Provider is required", "providerId");
    return {
      startUrl: `https://mock.chat.local/oidc/${encodeURIComponent(req.providerId)}/authorize`,
    };
  }

  async unlinkOidcIdentity(req: { providerId: string }): Promise<EmptyResponse> {
    await this.arrive();
    const user = this.requireUser();
    const list = this.state.identities[user.id] ?? [];
    if (!list.some((identity) => identity.provider === req.providerId)) {
      throw apiErrors.notFound("Identity not found");
    }
    this.state.identities[user.id] = list.filter((identity) => identity.provider !== req.providerId);
    this.persist();
    return {};
  }

  async listIdentities(): Promise<{
    identities: { provider: string; email?: string; emailVerified: boolean; createdAt: string }[];
  }> {
    await this.arrive();
    const user = this.requireUser();
    return { identities: clone(this.state.identities[user.id] ?? []) };
  }

  async completeMfa(req: { challengeToken: string; method: MfaMethod; code: string }): Promise<AuthResult> {
    await this.arrive();
    const challenge = this.state.mfaChallenges[req.challengeToken];
    if (!challenge || challenge.expiresAtMs < this.nowMs()) {
      throw apiErrors.invalidCode("MFA challenge is invalid or expired", "challengeToken");
    }
    if (!challenge.methods.includes(req.method)) {
      throw apiErrors.invalidCode("MFA method is not available", "method");
    }
    const user = this.state.users[challenge.userId];
    if (!user) throw apiErrors.invalidCredentials();
    let valid = false;
    if (req.method === "totp") {
      valid = validateTotpCode(req.code ?? "") === null && req.code === DEMO_TOTP_CODE;
    } else {
      const codes = this.state.recoveryCodes[user.id] ?? [];
      const index = codes.indexOf(req.code ?? "");
      if (index >= 0) {
        codes.splice(index, 1);
        this.state.recoveryCodes[user.id] = codes;
        valid = true;
      }
    }
    if (!valid) throw apiErrors.invalidCode("Code is incorrect", "code");
    delete this.state.mfaChallenges[req.challengeToken];
    const session = this.createSession(user, "password", "mfa-device", "Verified device", true);
    this.persist();
    return { session };
  }

  async getMfaStatus(): Promise<{ totpEnabled: boolean; recoveryCodesRemaining: number; stepUpExpiresAt?: string }> {
    await this.arrive();
    const user = this.requireUser();
    return {
      totpEnabled: !!user.mfaEnabled,
      recoveryCodesRemaining: (this.state.recoveryCodes[user.id] ?? []).length,
    };
  }

  async beginTotpEnrollment(): Promise<{
    ceremonyId: string;
    otpauthUri: string;
    secretBase32: string;
    expiresAt: string;
  }> {
    await this.arrive();
    const user = this.requireUser();
    const ceremonyId = this.nextId("totp");
    const expiresAtMs = this.nowMs() + 5 * 60 * 1000;
    const secretBase32 = "JBSWY3DPEHPK3PXP";
    this.state.ceremonies[ceremonyId] = {
      kind: "totp-enroll",
      userId: user.id,
      expiresAtMs,
      secret: secretBase32,
    };
    this.persist();
    return {
      ceremonyId,
      otpauthUri: `otpauth://totp/Chat:${encodeURIComponent(user.email ?? user.handle)}?secret=${secretBase32}&issuer=Chat`,
      secretBase32,
      expiresAt: iso(expiresAtMs),
    };
  }

  async confirmTotpEnrollment(req: { ceremonyId: string; code: string }): Promise<{ recoveryCodes: string[] }> {
    await this.arrive();
    const user = this.requireUser();
    const ceremony = this.state.ceremonies[req.ceremonyId];
    if (
      !ceremony ||
      ceremony.kind !== "totp-enroll" ||
      ceremony.userId !== user.id ||
      ceremony.expiresAtMs < this.nowMs()
    ) {
      throw apiErrors.invalidCode("Enrollment is invalid or expired", "ceremonyId");
    }
    if (req.code !== DEMO_TOTP_CODE) throw apiErrors.invalidCode("Code is incorrect", "code");
    delete this.state.ceremonies[req.ceremonyId];
    user.mfaEnabled = true;
    const recoveryCodes = Array.from(
      { length: 10 },
      (_, index) => `recovery-${String(index + 1).padStart(4, "0")}`,
    );
    this.state.recoveryCodes[user.id] = [...recoveryCodes];
    this.persist();
    return { recoveryCodes };
  }

  async disableTotp(req: DisableTotpRequest): Promise<EmptyResponse> {
    await this.arrive();
    const user = this.requireUser();
    if (!user.mfaEnabled) return {};
    if (req.method === "totp") {
      if (req.code !== DEMO_TOTP_CODE) throw apiErrors.invalidCode("Code is incorrect", "code");
    } else {
      const codes = this.state.recoveryCodes[user.id] ?? [];
      const index = codes.indexOf(req.code ?? "");
      if (index < 0) throw apiErrors.invalidCode("Recovery code is incorrect", "code");
      codes.splice(index, 1);
      this.state.recoveryCodes[user.id] = codes;
    }
    user.mfaEnabled = false;
    delete this.state.recoveryCodes[user.id];
    this.persist();
    return {};
  }

  async regenerateRecoveryCodes(req: { method: MfaMethod; code: string }): Promise<{ recoveryCodes: string[] }> {
    await this.arrive();
    const user = this.requireUser();
    if (!user.mfaEnabled) throw apiErrors.invalidArgument("TOTP is not enabled", "method");
    if (req.method === "totp") {
      if (req.code !== DEMO_TOTP_CODE) throw apiErrors.invalidCode("Code is incorrect", "code");
    } else {
      const codes = this.state.recoveryCodes[user.id] ?? [];
      const index = codes.indexOf(req.code ?? "");
      if (index < 0) throw apiErrors.invalidCode("Recovery code is incorrect", "code");
    }
    const recoveryCodes = Array.from(
      { length: 10 },
      (_, index) => `recovery-${String(index + 11).padStart(4, "0")}`,
    );
    this.state.recoveryCodes[user.id] = [...recoveryCodes];
    this.persist();
    return { recoveryCodes };
  }

  async stepUp(req: StepUpRequest): Promise<StepUpResponse> {
    await this.arrive();
    const user = this.requireUser();
    let ok = false;
    if (req.proof.kind === "password") {
      const credential = user.email ? this.state.credentials[user.email] : undefined;
      ok = !!credential && credential.password === req.proof.password;
    } else if (req.proof.kind === "totp") {
      ok = req.proof.code === DEMO_TOTP_CODE;
    } else {
      const codes = this.state.recoveryCodes[user.id] ?? [];
      const index = codes.indexOf(req.proof.code);
      if (index >= 0) {
        codes.splice(index, 1);
        this.state.recoveryCodes[user.id] = codes;
        ok = true;
      }
    }
    if (!ok) throw apiErrors.invalidCode("Verification failed");
    this.persist();
    return { stepUpExpiresAt: iso(this.nowMs() + 300_000) };
  }

  /* ---------------- SessionService ---------------- */

  async getMe(): Promise<User> {
    await this.arrive();
    const user = this.requireUser();
    return clone(user);
  }

  async refreshSession(): Promise<RefreshSessionResponse> {
    await this.arrive();
    const userId = this.requireUserId();
    const oldToken = this.state.activeToken!;
    const old = this.state.sessions[oldToken]!;
    const token = `ct1_mock_${this.nextId("sess")}`;
    const expiresAt = iso(this.nowMs() + 7 * 24 * 60 * 60 * 1000);
    this.state.sessions[token] = {
      token,
      userId,
      info: {
        ...old.info,
        id: old.info.id,
        expiresAt,
        lastUsedAt: iso(this.nowMs()),
        current: true,
      },
    };
    delete this.state.sessions[oldToken];
    this.state.activeToken = token;
    this.persist();
    return { token, expiresAt };
  }

  async logout(): Promise<EmptyResponse> {
    await this.arrive();
    const token = this.state.activeToken;
    if (token) {
      delete this.state.sessions[token];
      this.state.activeToken = null;
    }
    this.persist();
    return {};
  }

  async logoutAll(): Promise<EmptyResponse> {
    await this.arrive();
    const userId = this.requireUserId();
    for (const [token, session] of Object.entries(this.state.sessions)) {
      if (session.userId === userId) delete this.state.sessions[token];
    }
    this.state.activeToken = null;
    this.persist();
    return {};
  }

  async listSessions(): Promise<{ sessions: SessionInfo[] }> {
    await this.arrive();
    const userId = this.requireUserId();
    const current = this.state.activeToken;
    const sessions = Object.values(this.state.sessions)
      .filter((session) => session.userId === userId)
      .map((session) => this.sessionInfoFor(session, current ?? ""));
    return { sessions: clone(sessions) };
  }

  async revokeSession(req: RevokeSessionRequest): Promise<EmptyResponse> {
    await this.arrive();
    const userId = this.requireUserId();
    const entry = Object.entries(this.state.sessions).find(
      ([, session]) => session.userId === userId && session.info.id === req.sessionId,
    );
    if (!entry) throw apiErrors.notFound("Session not found");
    delete this.state.sessions[entry[0]];
    if (entry[0] === this.state.activeToken) this.state.activeToken = null;
    this.publishUser(userId, {
      type: "session_revoked",
      sessionRevoked: { sessionId: req.sessionId, reason: "revoked" },
    });
    this.persist();
    return {};
  }

  async getPreferences(): Promise<UserPreferences> {
    await this.arrive();
    const userId = this.requireUserId();
    const stored = this.state.preferences[userId];
    if (!stored) {
      return { appearance: this.defaultAppearance(), version: 0 };
    }
    return clone(stored);
  }

  async updatePreferences(req: UpdatePreferencesRequest): Promise<UserPreferences> {
    await this.arrive();
    const userId = this.requireUserId();
    const requestId = idempotencyKey(req.clientRequestId, "clientRequestId");
    if (!requestId) throw apiErrors.invalidArgument("clientRequestId is required", "clientRequestId");
    if (typeof req.expectedVersion !== "number" || !Number.isFinite(req.expectedVersion) || req.expectedVersion < 0) {
      throw apiErrors.invalidArgument("expectedVersion must be non-negative", "expectedVersion");
    }
    const replayKey = `${userId}:${requestId}`;
    const replayed = this.state.preferenceRequests[replayKey];
    if (replayed) return clone(replayed);
    const current = this.state.preferences[userId] ?? {
      appearance: this.defaultAppearance(),
      version: 0,
    };
    if (req.expectedVersion !== current.version) {
      throw apiErrors.preferenceConflict(current.version);
    }
    const appearance = normalizeAppearancePreferences(req.appearance);
    const next: UserPreferences = {
      appearance,
      version: current.version + 1,
      updatedAt: iso(this.nowMs()),
    };
    this.state.preferences[userId] = next;
    this.state.preferenceRequests[replayKey] = clone(next);
    this.persist();
    return clone(next);
  }

  /* ---------------- RoomService ---------------- */

  async createRoom(req: CreateRoomRequest): Promise<Room> {
    await this.arrive();
    const userId = this.requireUserId();
    if (!req.kind || req.kind === "unspecified") {
      throw apiErrors.invalidArgument("Room kind is required", "kind");
    }
    const name = (req.name ?? "").trim();
    if (!name) throw apiErrors.invalidArgument("Room name is required", "name");
    if (utf8(name) > 80) throw apiErrors.invalidArgument("Room name is too long", "name");
    const requestId = idempotencyKey(req.clientRequestId, "clientRequestId");
    if (requestId) {
      const existingId = this.state.roomRequests[`${userId}:${requestId}`];
      if (existingId) {
        const existing = this.state.rooms.find((room) => room.id === existingId);
        if (existing) return clone(this.roomView(existing, userId));
      }
    }
    const roomId = this.nextId("room");
    const now = this.nowMs();
    const requestedMembers = [userId, ...(req.memberIds ?? [])];
    const memberIds: string[] = [];
    for (const id of requestedMembers) {
      if (this.state.users[id] && !memberIds.includes(id)) memberIds.push(id);
    }
    if (req.kind === "direct") {
      const other = memberIds.find((id) => id !== userId);
      if (!other) throw apiErrors.invalidArgument("Direct rooms need another member", "memberIds");
    }
    const room: Room = {
      id: roomId,
      kind: req.kind,
      name,
      topic: req.topic ?? "",
      ownerId: userId,
      lastSeq: 0,
      lastActivityAtMs: now,
      createdAt: iso(now),
      memberIds,
    };
    this.state.rooms.push(room);
    for (const memberId of memberIds) {
      this.state.members.push({
        roomId,
        userId: memberId,
        role: memberId === userId ? "owner" : "member",
        joinedAt: iso(now),
      });
      this.state.readStates[this.readStateKey(roomId, memberId)] = {
        roomId,
        userId: memberId,
        lastReadSeq: 0,
        updatedAt: iso(now),
      };
    }
    this.state.messages[roomId] = [];
    if (req.kind === "document") {
      this.state.documents[roomId] = {
        roomId,
        title: name,
        bodyMarkdown: "",
        revision: 1,
        updatedBy: userId,
        updatedAt: iso(now),
        createdAt: iso(now),
      };
    }
    if (requestId) this.state.roomRequests[`${userId}:${requestId}`] = roomId;
    for (const memberId of memberIds) {
      if (memberId === userId) continue;
      this.publishUser(memberId, {
        type: "membership_changed",
        membershipChanged: { roomId, roomEvent: "joined", userId },
      });
    }
    this.persist();
    return clone(this.roomView(room, userId));
  }

  private roomView(room: Room, userId: string): Room {
    const memberIds = this.state.members
      .filter((member) => member.roomId === room.id)
      .map((member) => member.userId);
    const readState = this.state.readStates[this.readStateKey(room.id, userId)];
    const unread = Math.max(0, room.lastSeq - (readState?.lastReadSeq ?? 0));
    return {
      ...room,
      memberIds,
      unread,
    };
  }

  async listRooms(req: ListRoomsRequest = {}): Promise<{
    rooms: Room[];
    readStates: ReadState[];
    nextCursor?: string;
  }> {
    await this.arrive();
    const userId = this.requireUserId();
    const visible = this.state.rooms.filter((room) => !!this.membership(room.id, userId));
    const pageSize = Math.min(200, Math.max(1, req.pageSize ?? 50));
    const offset = req.cursor ? Number.parseInt(req.cursor, 10) || 0 : 0;
    const page = visible.slice(offset, offset + pageSize);
    const nextCursor =
      offset + page.length < visible.length ? String(offset + page.length) : undefined;
    const readStates = page
      .map((room) => this.state.readStates[this.readStateKey(room.id, userId)])
      .filter((state): state is ReadState => !!state);
    return {
      rooms: clone(page.map((room) => this.roomView(room, userId))),
      readStates: clone(readStates),
      ...(nextCursor ? { nextCursor } : {}),
    };
  }

  async getRoom(req: { roomId: string }): Promise<Room> {
    await this.arrive();
    const userId = this.requireUserId();
    const room = this.roomForMember(req.roomId, userId);
    return clone(this.roomView(room, userId));
  }

  async joinRoom(req: { roomId: string; clientRequestId?: string }): Promise<RoomMember> {
    await this.arrive();
    const userId = this.requireUserId();
    const room = this.roomById(req.roomId);
    const existing = this.membership(room.id, userId);
    if (existing) return clone(existing);
    const member: RoomMember = {
      roomId: room.id,
      userId,
      role: "member",
      joinedAt: iso(this.nowMs()),
    };
    this.state.members.push(member);
    if (!room.memberIds) room.memberIds = [];
    if (!room.memberIds.includes(userId)) room.memberIds.push(userId);
    this.state.readStates[this.readStateKey(room.id, userId)] = {
      roomId: room.id,
      userId,
      lastReadSeq: 0,
      updatedAt: iso(this.nowMs()),
    };
    const seq = this.nextRoomSeq(room);
    this.publishRoom(room.id, {
      type: "room_updated",
      roomSeq: seq,
      createdAtMs: this.nowMs(),
      room: clone(this.roomView(room, userId)),
    });
    this.publishUser(userId, {
      type: "membership_changed",
      membershipChanged: { roomId: room.id, roomEvent: "joined", userId },
    });
    this.persist();
    return clone(member);
  }

  async leaveRoom(req: { roomId: string; clientRequestId?: string }): Promise<EmptyResponse> {
    await this.arrive();
    const userId = this.requireUserId();
    const room = this.roomById(req.roomId);
    const member = this.membership(room.id, userId);
    if (!member) return {};
    this.state.members = this.state.members.filter(
      (entry) => !(entry.roomId === room.id && entry.userId === userId),
    );
    if (room.memberIds) room.memberIds = room.memberIds.filter((id) => id !== userId);
    if (room.ownerId === userId) {
      const nextOwner = this.state.members.find((m) => m.roomId === room.id);
      if (nextOwner) {
        nextOwner.role = "owner";
        room.ownerId = nextOwner.userId;
      }
    }
    const seq = this.nextRoomSeq(room);
    this.publishRoom(room.id, {
      type: "room_updated",
      roomSeq: seq,
      createdAtMs: this.nowMs(),
      room: clone(room),
    });
    this.publishUser(userId, {
      type: "membership_changed",
      membershipChanged: { roomId: room.id, roomEvent: "left", userId },
    });
    this.persist();
    return {};
  }

  async markRead(req: { roomId: string; upToSeq: number }): Promise<ReadState> {
    await this.arrive();
    const userId = this.requireUserId();
    const room = this.roomForMember(req.roomId, userId);
    const current = this.state.readStates[this.readStateKey(room.id, userId)] ?? {
      roomId: room.id,
      userId,
      lastReadSeq: 0,
      updatedAt: iso(this.nowMs()),
    };
    const requested = Number.isFinite(req.upToSeq) ? Math.max(0, Math.trunc(req.upToSeq)) : 0;
    const lastReadSeq = Math.min(room.lastSeq, Math.max(current.lastReadSeq, requested));
    const next: ReadState = {
      ...current,
      lastReadSeq,
      updatedAt: iso(this.nowMs()),
    };
    this.state.readStates[this.readStateKey(room.id, userId)] = next;
    this.publishUser(userId, { type: "read_state_updated", readState: clone(next) });
    this.persist();
    return clone(next);
  }

  async getReadStates(req: GetReadStatesRequest): Promise<{ readStates: ReadState[] }> {
    await this.arrive();
    const userId = this.requireUserId();
    const readStates: ReadState[] = [];
    for (const roomId of req.roomIds ?? []) {
      if (!this.membership(roomId, userId)) continue;
      const state = this.state.readStates[this.readStateKey(roomId, userId)];
      if (state) readStates.push(clone(state));
    }
    return { readStates };
  }

  /* ---------------- MessageService ---------------- */

  private findMessage(messageId: string): { message: Message; room: Room } {
    for (const room of this.state.rooms) {
      const message = (this.state.messages[room.id] ?? []).find((m) => m.id === messageId);
      if (message) return { message, room };
    }
    throw apiErrors.notFound("Message not found");
  }

  async sendMessage(req: SendMessageRequest): Promise<Message> {
    await this.arrive();
    const userId = this.requireUserId();
    const room = this.roomForMember(req.roomId, userId);
    const clientMessageId = (req.clientMessageId ?? "").trim();
    if (!clientMessageId) {
      throw apiErrors.invalidArgument("clientMessageId is required", "clientMessageId");
    }
    const list = this.state.messages[room.id] ?? [];
    const existing = list.find((message) => message.clientMessageId === clientMessageId);
    if (existing) return clone(existing);
    const text = req.text ?? "";
    const attachmentIds = req.attachmentIds ?? [];
    if (!text.trim() && attachmentIds.length === 0) {
      throw apiErrors.invalidArgument("Message text or attachment is required", "text");
    }
    if (utf8(text) > 16_000) throw apiErrors.invalidArgument("Message is too long", "text");
    const kind = req.kind ?? "text";
    if (kind === "system") throw apiErrors.permissionDenied("System messages are server-generated");
    if (req.replyToMessageId) {
      const target = list.find((message) => message.id === req.replyToMessageId);
      if (!target || target.deletedAt) {
        throw apiErrors.notFound("Reply target not found");
      }
    }
    const attachments: Attachment[] = [];
    for (const attachmentId of attachmentIds) {
      const upload = this.state.uploads[attachmentId];
      if (!upload || upload.userId !== userId) {
        throw apiErrors.notFound("Attachment not found");
      }
      if (upload.attachment.status !== "ready") {
        throw apiErrors.invalidArgument("Attachment upload is not complete", "attachmentIds");
      }
      attachments.push(clone(upload.attachment));
    }
    const seq = this.nextRoomSeq(room);
    const message: Message = {
      id: this.nextId("m"),
      roomId: room.id,
      roomSeq: seq,
      senderId: userId,
      clientMessageId,
      kind,
      text,
      attachments,
      ...(req.replyToMessageId ? { replyToMessageId: req.replyToMessageId } : {}),
      createdAt: iso(this.nowMs()),
    };
    this.state.messages[room.id] = [...list, message];
    this.publishRoom(room.id, {
      type: "message_created",
      roomSeq: seq,
      createdAtMs: this.nowMs(),
      message: clone(message),
    });
    this.persist();
    return clone(message);
  }

  async editMessage(req: EditMessageRequest): Promise<Message> {
    await this.arrive();
    const userId = this.requireUserId();
    const { message, room } = this.findMessage(req.messageId);
    this.roomForMember(room.id, userId);
    if (message.deletedAt) throw apiErrors.notFound("Message not found");
    if (message.senderId !== userId) throw apiErrors.permissionDenied("Only the author can edit");
    const text = req.text ?? "";
    if (!text.trim()) throw apiErrors.invalidArgument("Message text is required", "text");
    if (utf8(text) > 16_000) throw apiErrors.invalidArgument("Message is too long", "text");
    if (message.text === text) return clone(message);
    message.text = text;
    message.editedAt = iso(this.nowMs());
    const seq = this.nextRoomSeq(room);
    this.publishRoom(room.id, {
      type: "message_updated",
      roomSeq: seq,
      createdAtMs: this.nowMs(),
      message: clone(message),
    });
    this.persist();
    return clone(message);
  }

  async deleteMessage(req: DeleteMessageRequest): Promise<EmptyResponse> {
    await this.arrive();
    const userId = this.requireUserId();
    const { message, room } = this.findMessage(req.messageId);
    this.roomForMember(room.id, userId);
    if (message.deletedAt) return {};
    if (message.senderId !== userId && !this.canModerate(room.id, userId)) {
      throw apiErrors.permissionDenied("Only the author or a moderator can delete");
    }
    message.deletedAt = iso(this.nowMs());
    message.text = "";
    message.attachments = [];
    const seq = this.nextRoomSeq(room);
    this.publishRoom(room.id, {
      type: "message_deleted",
      roomSeq: seq,
      createdAtMs: this.nowMs(),
      messageId: message.id,
      message: clone(message),
    });
    this.persist();
    return {};
  }

  async getHistory(req: GetHistoryRequest): Promise<GetHistoryResponse> {
    await this.arrive();
    const userId = this.requireUserId();
    const room = this.roomForMember(req.roomId, userId);
    let list = [...(this.state.messages[room.id] ?? [])].sort((a, b) => a.roomSeq - b.roomSeq);
    if (req.afterSeq !== undefined) list = list.filter((m) => m.roomSeq > req.afterSeq!);
    if (req.beforeSeq !== undefined) list = list.filter((m) => m.roomSeq < req.beforeSeq!);
    const limit = Math.min(200, Math.max(1, req.limit ?? 50));
    let page: Message[];
    let hasMore: boolean;
    if (req.beforeSeq !== undefined && req.afterSeq === undefined) {
      hasMore = list.length > limit;
      page = list.slice(Math.max(0, list.length - limit));
    } else {
      hasMore = list.length > limit;
      page = list.slice(0, limit);
    }
    return {
      messages: clone(page),
      hasMore,
      firstSeq: page[0]?.roomSeq ?? 0,
      lastSeq: page[page.length - 1]?.roomSeq ?? 0,
    };
  }

  async searchMessages(req: SearchMessagesRequest): Promise<SearchMessagesResponse> {
    const startedAt = this.nowFn();
    await this.arrive();
    const userId = this.requireUserId();
    const query = typeof req?.query === "string" ? req.query.trim() : "";
    if (!query) throw apiErrors.invalidArgument("Search query is required", "query");
    if ([...query].length > 256) {
      throw apiErrors.invalidArgument("Search query must be at most 256 characters", "query");
    }
    if (query.includes("\u0000") || query.includes("\r") || query.includes("\n")) {
      throw apiErrors.invalidArgument("Search query contains invalid characters", "query");
    }
    const rawLimit = req?.limit ?? 0;
    if (!Number.isInteger(rawLimit) || rawLimit < 0 || rawLimit > 50) {
      throw apiErrors.invalidArgument("limit must be 1..50", "limit");
    }
    const limit = rawLimit === 0 ? 25 : rawLimit;
    const offset = decodeSearchCursor(req?.cursor);
    if (offset === null) throw apiErrors.invalidArgument("Invalid search cursor", "cursor");
    const tokens = tokenizeQuery(query);
    if (tokens.length === 0) {
      return { hits: [], tookMs: Math.max(0, this.nowFn() - startedAt) };
    }

    const joinedRoomIds = new Set(
      this.state.members.filter((member) => member.userId === userId).map((member) => member.roomId),
    );
    const workspaceId = (req?.workspaceId ?? "").trim();
    const workspaceRoomIds = workspaceId
      ? new Set(
          this.state.channels
            .filter((channel) => channel.workspaceId === workspaceId)
            .map((channel) => channel.id),
        )
      : null;

    const matches: Array<{ message: Message; roomName: string; score: number }> = [];
    for (const room of this.state.rooms) {
      if (!joinedRoomIds.has(room.id)) continue;
      if (workspaceRoomIds && !workspaceRoomIds.has(room.id)) continue;
      for (const message of this.state.messages[room.id] ?? []) {
        if (message.deletedAt) continue;
        const score = searchScoreText(message.text, tokens);
        if (score <= 0) continue;
        matches.push({ message, roomName: room.name, score });
      }
    }
    matches.sort(
      (a, b) =>
        b.score - a.score ||
        a.message.id.localeCompare(b.message.id) ||
        a.message.roomId.localeCompare(b.message.roomId),
    );
    const page = matches.slice(offset, offset + limit);
    const hasMore = matches.length > offset + page.length;
    const hits = page.map(({ message, roomName, score }) => ({
      message: clone(message),
      score,
      roomName,
      snippet: makeSnippet(plainTextFromMarkdown(message.text), tokens, 220),
    }));
    return {
      hits,
      ...(hasMore ? { nextCursor: encodeSearchCursor(offset + page.length) } : {}),
      tookMs: Math.max(0, this.nowFn() - startedAt),
    };
  }

  async toggleMessageReaction(
    req: ToggleMessageReactionRequest,
  ): Promise<ToggleMessageReactionResponse> {
    await this.arrive();
    const userId = this.requireUserId();
    const emoji = typeof req?.emoji === "string" ? req.emoji.trim() : "";
    if (!emoji) throw apiErrors.invalidArgument("Invalid reaction emoji", "emoji");
    const { message, room } = this.findMessage(req.messageId);
    this.roomForMember(room.id, userId);
    if (message.deletedAt) throw apiErrors.notFound("Message not found");
    const reactions = (message.reactions ?? []).map((reaction) => ({ ...reaction }));
    const existing = reactions.find((reaction) => reaction.emoji === emoji);
    if (existing?.mine) {
      existing.count -= 1;
      existing.mine = false;
      if (existing.count <= 0) {
        const idx = reactions.indexOf(existing);
        if (idx >= 0) reactions.splice(idx, 1);
      }
    } else if (existing) {
      existing.count += 1;
      existing.mine = true;
    } else {
      reactions.push({ emoji, count: 1, mine: true });
    }
    message.reactions = reactions;
    const seq = this.nextRoomSeq(room);
    this.publishRoom(room.id, {
      type: "message_updated",
      roomSeq: seq,
      createdAtMs: this.nowMs(),
      message: clone(message),
    });
    this.persist();
    return { message: clone(message) };
  }

  async pinMessage(req: PinMessageRequest): Promise<PinMessageResponse> {
    await this.arrive();
    const userId = this.requireUserId();
    const { message, room } = this.findMessage(req.messageId);
    this.roomForMember(room.id, userId);
    if (message.deletedAt) throw apiErrors.notFound("Message not found");
    if (!!message.pinned === !!req.pinned) return { message: clone(message) };
    message.pinned = !!req.pinned;
    const seq = this.nextRoomSeq(room);
    this.publishRoom(room.id, {
      type: "message_updated",
      roomSeq: seq,
      createdAtMs: this.nowMs(),
      message: clone(message),
    });
    this.persist();
    return { message: clone(message) };
  }

  /* ---------------- ForumService ---------------- */

  private forumRoom(roomId: string, userId: string): Room {
    const room = this.roomForMember(roomId, userId);
    if (room.kind !== "forum") {
      throw apiErrors.invalidArgument("Room is not a forum", "roomId");
    }
    return room;
  }

  private postForCaller(post: ForumPost): ForumPost {
    return post;
  }

  async listForumPosts(req: ListForumPostsRequest): Promise<{ posts: ForumPost[]; nextCursor?: string }> {
    await this.arrive();
    const userId = this.requireUserId();
    const room = this.forumRoom(req.roomId, userId);
    const sort: ForumPostSort = req.sort === "new" ? "new" : "top";
    const posts = Object.values(this.state.forumPosts)
      .filter((post) => post.roomId === room.id)
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        if (sort === "new") return b.roomSeq - a.roomSeq;
        if (b.score !== a.score) return b.score - a.score;
        return b.roomSeq - a.roomSeq;
      })
      .map((post) => this.postForCaller(post));
    const limit = Math.min(100, Math.max(1, req.limit ?? 50));
    const offset = req.cursor ? Number.parseInt(req.cursor, 10) || 0 : 0;
    const page = posts.slice(offset, offset + limit);
    const nextCursor = offset + page.length < posts.length ? String(offset + page.length) : undefined;
    return {
      posts: clone(page),
      ...(nextCursor ? { nextCursor } : {}),
    };
  }

  async createForumPost(req: CreateForumPostRequest): Promise<{ post: ForumPost }> {
    await this.arrive();
    const userId = this.requireUserId();
    const room = this.forumRoom(req.roomId, userId);
    const titleError = validateForumTitle(req.title ?? "");
    if (titleError) throw apiErrors.invalidArgument(titleError, "title");
    const bodyError = validateForumBody(req.body ?? "");
    if (bodyError) throw apiErrors.invalidArgument(bodyError, "body");
    const clientPostId = (req.clientPostId ?? "").trim();
    if (!clientPostId) throw apiErrors.invalidArgument("clientPostId is required", "clientPostId");
    const existing = Object.values(this.state.forumPosts).find(
      (post) => post.roomId === room.id && post.clientPostId === clientPostId,
    );
    if (existing) return { post: clone(existing) };
    const seq = this.nextRoomSeq(room);
    const post: ForumPost = {
      id: this.nextId("fp"),
      roomId: room.id,
      roomSeq: seq,
      authorId: userId,
      clientPostId,
      title: (req.title ?? "").trim(),
      body: req.body ?? "",
      score: 0,
      upvotes: 0,
      downvotes: 0,
      myVote: "none",
      commentCount: 0,
      pinned: false,
      tags: [...(req.tags ?? [])],
      createdAt: iso(this.nowMs()),
    };
    this.state.forumPosts[post.id] = post;
    this.publishRoom(room.id, {
      type: "forum_post_created",
      roomSeq: seq,
      createdAtMs: this.nowMs(),
      post: clone(post),
    });
    this.persist();
    return { post: clone(post) };
  }

  async updateForumPost(req: UpdateForumPostRequest): Promise<{ post: ForumPost }> {
    await this.arrive();
    const userId = this.requireUserId();
    const post = this.state.forumPosts[req.postId];
    if (!post) throw apiErrors.notFound("Post not found");
    this.forumRoom(post.roomId, userId);
    if (post.deletedAt) throw apiErrors.notFound("Post not found");
    if (post.authorId !== userId && !this.canModerate(post.roomId, userId)) {
      throw apiErrors.permissionDenied("Only the author or a moderator can edit");
    }
    const titleError = validateForumTitle(req.title ?? "");
    if (titleError) throw apiErrors.invalidArgument(titleError, "title");
    const bodyError = validateForumBody(req.body ?? "");
    if (bodyError) throw apiErrors.invalidArgument(bodyError, "body");
    const title = (req.title ?? "").trim();
    const body = req.body ?? "";
    if (post.title !== title || post.body !== body) {
      post.title = title;
      post.body = body;
      if (req.tags) post.tags = [...req.tags];
      post.editedAt = iso(this.nowMs());
      const room = this.roomById(post.roomId);
      const seq = this.nextRoomSeq(room);
      this.publishRoom(room.id, {
        type: "forum_post_updated",
        roomSeq: seq,
        createdAtMs: this.nowMs(),
        post: clone(post),
      });
      this.persist();
    }
    return { post: clone(post) };
  }

  async deleteForumPost(req: DeleteForumPostRequest): Promise<EmptyResponse> {
    await this.arrive();
    const userId = this.requireUserId();
    const post = this.state.forumPosts[req.postId];
    if (!post) throw apiErrors.notFound("Post not found");
    this.forumRoom(post.roomId, userId);
    if (post.deletedAt) return {};
    if (post.authorId !== userId && !this.canModerate(post.roomId, userId)) {
      throw apiErrors.permissionDenied("Only the author or a moderator can delete");
    }
    post.deletedAt = iso(this.nowMs());
    post.body = "";
    post.title = "";
    const room = this.roomById(post.roomId);
    const seq = this.nextRoomSeq(room);
    this.publishRoom(room.id, {
      type: "forum_post_deleted",
      roomSeq: seq,
      createdAtMs: this.nowMs(),
      postId: post.id,
      post: clone(post),
    });
    this.persist();
    return {};
  }

  async listForumComments(
    req: ListForumCommentsRequest,
  ): Promise<{ comments: ForumComment[]; nextCursor?: string }> {
    await this.arrive();
    const userId = this.requireUserId();
    const post = this.state.forumPosts[req.postId];
    if (!post) throw apiErrors.notFound("Post not found");
    this.forumRoom(post.roomId, userId);
    const parentId = req.parentCommentId ?? "";
    const comments = Object.values(this.state.forumComments)
      .filter((comment) => comment.postId === post.id && comment.parentCommentId === parentId)
      .sort((a, b) => a.roomSeq - b.roomSeq);
    const limit = Math.min(100, Math.max(1, req.limit ?? 100));
    const offset = req.cursor ? Number.parseInt(req.cursor, 10) || 0 : 0;
    const page = comments.slice(offset, offset + limit);
    const nextCursor = offset + page.length < comments.length ? String(offset + page.length) : undefined;
    return {
      comments: clone(page),
      ...(nextCursor ? { nextCursor } : {}),
    };
  }

  async createForumComment(req: CreateForumCommentRequest): Promise<{ comment: ForumComment }> {
    await this.arrive();
    const userId = this.requireUserId();
    const post = this.state.forumPosts[req.postId];
    if (!post) throw apiErrors.notFound("Post not found");
    const room = this.forumRoom(post.roomId, userId);
    if (post.deletedAt) throw apiErrors.notFound("Post not found");
    const bodyError = validateForumComment(req.body ?? "");
    if (bodyError) throw apiErrors.invalidArgument(bodyError, "body");
    const clientCommentId = (req.clientCommentId ?? "").trim();
    if (!clientCommentId) {
      throw apiErrors.invalidArgument("clientCommentId is required", "clientCommentId");
    }
    const existing = Object.values(this.state.forumComments).find(
      (comment) => comment.postId === post.id && comment.clientCommentId === clientCommentId,
    );
    if (existing) return { comment: clone(existing) };
    const parentId = (req.parentCommentId ?? "").trim();
    let depth = 1;
    let parent: ForumComment | undefined;
    if (parentId) {
      parent = this.state.forumComments[parentId];
      if (!parent || parent.postId !== post.id) {
        throw apiErrors.notFound("Parent comment not found");
      }
      if (parent.deletedAt) throw apiErrors.notFound("Parent comment not found");
      if (parent.depth >= 8) {
        throw apiErrors.invalidArgument("Comment nesting limit reached", "parentCommentId", 8);
      }
      depth = parent.depth + 1;
    }
    const seq = this.nextRoomSeq(room);
    const comment: ForumComment = {
      id: this.nextId("fc"),
      roomId: post.roomId,
      postId: post.id,
      roomSeq: seq,
      authorId: userId,
      clientCommentId,
      parentCommentId: parentId,
      depth,
      body: req.body ?? "",
      score: 0,
      upvotes: 0,
      downvotes: 0,
      myVote: "none",
      replyCount: 0,
      createdAt: iso(this.nowMs()),
    };
    this.state.forumComments[comment.id] = comment;
    post.commentCount += 1;
    if (parent) parent.replyCount += 1;
    this.publishRoom(room.id, {
      type: "forum_comment_created",
      roomSeq: seq,
      createdAtMs: this.nowMs(),
      comment: clone(comment),
    });
    this.persist();
    return { comment: clone(comment) };
  }

  async updateForumComment(req: UpdateForumCommentRequest): Promise<{ comment: ForumComment }> {
    await this.arrive();
    const userId = this.requireUserId();
    const comment = this.state.forumComments[req.commentId];
    if (!comment) throw apiErrors.notFound("Comment not found");
    this.forumRoom(comment.roomId, userId);
    if (comment.deletedAt) throw apiErrors.notFound("Comment not found");
    if (comment.authorId !== userId && !this.canModerate(comment.roomId, userId)) {
      throw apiErrors.permissionDenied("Only the author or a moderator can edit");
    }
    const bodyError = validateForumComment(req.body ?? "");
    if (bodyError) throw apiErrors.invalidArgument(bodyError, "body");
    const body = req.body ?? "";
    if (comment.body !== body) {
      comment.body = body;
      comment.editedAt = iso(this.nowMs());
      const room = this.roomById(comment.roomId);
      const seq = this.nextRoomSeq(room);
      this.publishRoom(room.id, {
        type: "forum_comment_updated",
        roomSeq: seq,
        createdAtMs: this.nowMs(),
        comment: clone(comment),
      });
      this.persist();
    }
    return { comment: clone(comment) };
  }

  async deleteForumComment(req: DeleteForumCommentRequest): Promise<EmptyResponse> {
    await this.arrive();
    const userId = this.requireUserId();
    const comment = this.state.forumComments[req.commentId];
    if (!comment) throw apiErrors.notFound("Comment not found");
    this.forumRoom(comment.roomId, userId);
    if (comment.deletedAt) return {};
    if (comment.authorId !== userId && !this.canModerate(comment.roomId, userId)) {
      throw apiErrors.permissionDenied("Only the author or a moderator can delete");
    }
    comment.deletedAt = iso(this.nowMs());
    comment.body = "";
    const post = this.state.forumPosts[comment.postId];
    if (post && post.commentCount > 0) post.commentCount -= 1;
    if (comment.parentCommentId) {
      const parent = this.state.forumComments[comment.parentCommentId];
      if (parent && parent.replyCount > 0) parent.replyCount -= 1;
    }
    const room = this.roomById(comment.roomId);
    const seq = this.nextRoomSeq(room);
    this.publishRoom(room.id, {
      type: "forum_comment_deleted",
      roomSeq: seq,
      createdAtMs: this.nowMs(),
      commentId: comment.id,
      postId: comment.postId,
      comment: clone(comment),
    });
    this.persist();
    return {};
  }

  async setForumVote(req: SetForumVoteRequest): Promise<ForumVoteResult> {
    await this.arrive();
    const userId = this.requireUserId();
    if (req.targetType !== "post" && req.targetType !== "comment") {
      throw apiErrors.invalidArgument("Target type is required", "targetType");
    }
    const value: ForumVoteValue =
      req.value === "up" || req.value === "down" || req.value === "none" ? req.value : "none";
    let target: ForumPost | ForumComment | undefined;
    if (req.targetType === "post") {
      target = this.state.forumPosts[req.targetId];
      if (!target) throw apiErrors.notFound("Post not found");
    } else {
      target = this.state.forumComments[req.targetId];
      if (!target) throw apiErrors.notFound("Comment not found");
    }
    const room = this.forumRoom(target.roomId, userId);
    if (target.deletedAt) throw apiErrors.notFound("Target not found");
    if (target.myVote === value) {
      return {
        score: target.score,
        upvotes: target.upvotes,
        downvotes: target.downvotes,
        myVote: target.myVote,
      };
    }
    if (target.myVote === "up" && target.upvotes > 0) target.upvotes -= 1;
    if (target.myVote === "down" && target.downvotes > 0) target.downvotes -= 1;
    if (value === "up") target.upvotes += 1;
    if (value === "down") target.downvotes += 1;
    target.myVote = value;
    target.score = target.upvotes - target.downvotes;
    const result: ForumVoteResult = {
      score: target.score,
      upvotes: target.upvotes,
      downvotes: target.downvotes,
      myVote: target.myVote,
    };
    const seq = this.nextRoomSeq(room);
    const vote: ForumVoteResult & { targetType: "post" | "comment"; targetId: string } = {
      targetType: req.targetType,
      targetId: req.targetId,
      ...result,
    };
    this.publishRoom(room.id, {
      type: "forum_vote_updated",
      roomSeq: seq,
      createdAtMs: this.nowMs(),
      vote: clone(vote),
      ...(req.targetType === "post"
        ? { postId: req.targetId, post: clone(target as ForumPost) }
        : { commentId: req.targetId, comment: clone(target as ForumComment) }),
    });
    this.persist();
    return clone(result);
  }

  /* ---------------- DocumentService ---------------- */

  private documentRoom(roomId: string, userId: string): Room {
    const room = this.roomForMember(roomId, userId);
    if (room.kind !== "document") {
      throw apiErrors.invalidArgument("Room is not a document", "roomId");
    }
    return room;
  }

  async getDocument(req: { roomId: string }): Promise<{ document: Document }> {
    await this.arrive();
    const userId = this.requireUserId();
    this.documentRoom(req.roomId, userId);
    const document = this.state.documents[req.roomId];
    if (!document) throw apiErrors.notFound("Document not found");
    return { document: clone(document) };
  }

  async updateDocument(req: UpdateDocumentRequest): Promise<{ document: Document }> {
    await this.arrive();
    const userId = this.requireUserId();
    const room = this.documentRoom(req.roomId, userId);
    const document = this.state.documents[room.id];
    if (!document) throw apiErrors.notFound("Document not found");
    const titleError = validateDocumentTitle(req.title ?? "");
    if (titleError) throw apiErrors.invalidArgument(titleError, "title", 160);
    const bodyError = validateDocumentBody(req.bodyMarkdown ?? "");
    if (bodyError) throw apiErrors.invalidArgument(bodyError, "bodyMarkdown", 100_000);
    if (req.baseRevision !== document.revision) {
      throw new ChatApiError("failed_precondition", "Document changed on another device", {
        field: "baseRevision",
        currentRevision: document.revision,
        retryable: true,
      });
    }
    const seq = this.nextRoomSeq(room);
    document.title = req.title ?? "";
    document.bodyMarkdown = req.bodyMarkdown ?? "";
    document.revision += 1;
    document.updatedBy = userId;
    document.updatedAt = iso(this.nowMs());
    this.publishRoom(room.id, {
      type: "document_updated",
      roomSeq: seq,
      createdAtMs: this.nowMs(),
      document: clone(document),
    });
    this.persist();
    return { document: clone(document) };
  }

  /* ---------------- AttachmentService ---------------- */

  async createUpload(req: CreateUploadRequest): Promise<{
    attachmentId: string;
    uploadUrl: string;
    method: string;
    headers: Record<string, string>;
    expiresAt: string;
  }> {
    await this.arrive();
    const userId = this.requireUserId();
    const filename = (req.filename ?? "").trim();
    if (!filename) throw apiErrors.invalidArgument("Filename is required", "filename");
    if (codePointLength(filename) > 255) {
      throw apiErrors.invalidArgument("Filename is too long", "filename");
    }
    const contentType = (req.contentType ?? "").trim();
    if (!contentType) throw apiErrors.invalidArgument("Content type is required", "contentType");
    const size = req.size ?? 0;
    if (!Number.isFinite(size) || size <= 0) {
      throw apiErrors.invalidArgument("File size must be positive", "size");
    }
    if (size > 25 * 1024 * 1024) {
      throw apiErrors.invalidArgument("File exceeds 25 MB limit", "size", 25 * 1024 * 1024);
    }
    if (req.roomId) this.roomForMember(req.roomId, userId);
    const attachmentId = this.nextId("att");
    const kind: Attachment["kind"] = contentType.startsWith("image/")
      ? "image"
      : contentType.startsWith("audio/") || contentType.startsWith("video/")
        ? "voice"
        : "file";
    const now = this.nowMs();
    const attachment: Attachment = {
      id: attachmentId,
      filename,
      contentType,
      size,
      status: "pending",
      downloadUrl: `mock://files/${attachmentId}/${encodeURIComponent(filename)}`,
      kind,
      ...(kind === "voice" ? { durationMs: 1000 } : {}),
      progress: 0,
      createdAt: iso(now),
    };
    this.state.uploads[attachmentId] = { attachment, userId, roomId: req.roomId };
    this.persist();
    return {
      attachmentId,
      uploadUrl: `mock://uploads/${attachmentId}`,
      method: "PUT",
      headers: { "content-type": contentType },
      expiresAt: iso(now + 15 * 60 * 1000),
    };
  }

  async completeUpload(req: CompleteUploadRequest): Promise<Attachment> {
    await this.arrive();
    const userId = this.requireUserId();
    const upload = this.state.uploads[req.attachmentId];
    if (!upload || upload.userId !== userId) throw apiErrors.notFound("Upload not found");
    if (upload.attachment.status === "ready") return clone(upload.attachment);
    if (upload.attachment.status === "deleted") throw apiErrors.notFound("Upload not found");
    upload.attachment.status = "ready";
    upload.attachment.progress = 100;
    this.persist();
    return clone(upload.attachment);
  }

  async searchTasks(req: import("../../core/api/types.ts").SearchTasksRequest) {
    await this.arrive();
    this.requireUserId();
    return this.projectsBackend.searchTasks(req);
  }

  /* ---------------- RealtimeService ---------------- */

  subscribe(
    rooms: string[],
    onEvent: (event: RealtimeEvent) => void,
    projectIds: string[] = [],
    hooks?: RealtimeSubscriptionHooks,
  ): () => void {
    const userId = this.sessionUserId();
    const roomList = Array.isArray(rooms) ? rooms : [];
    const projectList = Array.isArray(projectIds) ? projectIds : [];
    if (roomList.length > 200) {
      throw apiErrors.invalidArgument("Subscribe to between 0 and 200 rooms", "rooms");
    }
    if (roomList.length === 0 && projectList.length === 0) {
      throw apiErrors.invalidArgument("Subscribe to at least one room or project", "rooms");
    }
    if (projectList.length > 50) {
      throw apiErrors.invalidArgument("Subscribe to at most 50 projects", "projectIds");
    }
    const distinct = [...new Set(roomList)];
    for (const roomId of distinct) this.roomForMember(roomId, userId);
    const distinctProjects = [...new Set(projectList)];
    for (const projectId of distinctProjects) {
      try {
        this.projectsBackend.getProject({ projectId });
      } catch {
        throw apiErrors.notFound("Project not found");
      }
    }
    const listener = {
      rooms: new Set(distinct),
      projects: new Set(distinctProjects),
      userId,
      onEvent,
      active: true,
    };
    this.listeners.add(listener);
    const now = this.nowMs();
    queueMicrotask(() => {
      if (!listener.active) return;
      onEvent({
        kind: "ready",
        ready: { rooms: [...distinct], readyAtMs: now },
      });
      for (const roomId of distinct) hooks?.onSubscribed?.(`room:${roomId}`);
      for (const projectId of distinctProjects) {
        hooks?.onSubscribed?.(`project:${projectId}`);
      }
      for (const roomId of distinct) {
        const room = this.state.rooms.find((r) => r.id === roomId);
        if (!room) continue;
        const memberIds = this.state.members
          .filter((m) => m.roomId === roomId)
          .map((m) => m.userId);
        const online = memberIds.filter((id) => {
          const presence = this.state.users[id]?.presence ?? "online";
          return presence !== "offline";
        });
        onEvent({
          kind: "presence",
          event: { roomId, userIds: online, updatedAtMs: now },
        });
      }
    });
    return () => {
      listener.active = false;
      this.listeners.delete(listener);
    };
  }

  async sendTyping(req: SendTypingRequest): Promise<EmptyResponse> {
    await this.arrive();
    const userId = this.requireUserId();
    this.roomForMember(req.roomId, userId);
    this.publishTyping(req.roomId, userId, !!req.typing);
    return {};
  }

  async getPresence(req: GetPresenceRequest): Promise<GetPresenceResponse> {
    await this.arrive();
    const userId = this.requireUserId();
    this.roomForMember(req.roomId, userId);
    const memberIds = this.state.members
      .filter((m) => m.roomId === req.roomId)
      .map((m) => m.userId);
    const online = memberIds
      .filter((id) => {
        const presence = this.state.users[id]?.presence ?? "online";
        return presence !== "offline";
      })
      .sort();
    return { roomId: req.roomId, userIds: online, updatedAtMs: this.nowMs() };
  }

  /* ---------------- preview helpers (not RPCs) ---------------- */

  setPresence(userId: string, presence: User["presence"]): User | null {
    const user = this.state.users[userId];
    if (!user) return null;
    user.presence = presence;
    this.persist();
    return clone(user);
  }
}

function codePointLength(value: string): number {
  return [...value].length;
}

export function createMockBackend(options: MockBackendOptions = {}): MockChatBackend {
  return new MockChatBackend(options);
}

/** Adapt the mock backend to the unary transport used by ChatApi clients. */
export function createMockTransport(backend: MockChatBackend): ApiTransport {
  const dispatch: Record<string, (input: unknown) => Promise<unknown>> = {
    "auth.registerEmail": (input) => backend.registerEmail(input as RegisterEmailRequest),
    "auth.loginEmail": (input) => backend.loginEmail(input as LoginEmailRequest),
    "auth.verifyEmail": (input) => backend.verifyEmail(input as { token: string }),
    "auth.resendVerificationEmail": (input) =>
      backend.resendVerificationEmail(input as { email: string }),
    "auth.requestPasswordReset": (input) =>
      backend.requestPasswordReset(input as { email: string }),
    "auth.resetPassword": (input) => backend.resetPassword(input as ResetPasswordRequest),
    "auth.changePassword": (input) =>
      backend.changePassword(input as { currentPassword: string; newPassword: string }),
    "auth.beginPasskeyRegistration": (input) =>
      backend.beginPasskeyRegistration(input as { name?: string }),
    "auth.finishPasskeyRegistration": (input) =>
      backend.finishPasskeyRegistration(input as FinishPasskeyRegistrationRequest),
    "auth.beginPasskeyAssertion": (input) =>
      backend.beginPasskeyAssertion(input as { purpose?: "login" | "step_up"; deviceId?: string; deviceName?: string }),
    "auth.finishPasskeyAssertion": (input) =>
      backend.finishPasskeyAssertion(input as FinishPasskeyAssertionRequest),
    "auth.listPasskeys": () => backend.listPasskeys(),
    "auth.deletePasskey": (input) => backend.deletePasskey(input as DeletePasskeyRequest),
    "auth.listOidcProviders": () => backend.listOidcProviders(),
    "auth.exchangeAuthCode": (input) =>
      backend.exchangeAuthCode(input as { code: string; deviceId: string; deviceName?: string }),
    "auth.beginOidcLink": (input) => backend.beginOidcLink(input as { providerId: string }),
    "auth.unlinkOidcIdentity": (input) => backend.unlinkOidcIdentity(input as { providerId: string }),
    "auth.listIdentities": () => backend.listIdentities(),
    "auth.completeMfa": (input) =>
      backend.completeMfa(input as { challengeToken: string; method: MfaMethod; code: string }),
    "auth.getMfaStatus": () => backend.getMfaStatus(),
    "auth.beginTotpEnrollment": () => backend.beginTotpEnrollment(),
    "auth.confirmTotpEnrollment": (input) =>
      backend.confirmTotpEnrollment(input as { ceremonyId: string; code: string }),
    "auth.disableTotp": (input) => backend.disableTotp(input as DisableTotpRequest),
    "auth.regenerateRecoveryCodes": (input) =>
      backend.regenerateRecoveryCodes(input as { method: MfaMethod; code: string }),
    "auth.stepUp": (input) => backend.stepUp(input as StepUpRequest),
    "session.getMe": () => backend.getMe(),
    "session.refreshSession": () => backend.refreshSession(),
    "session.logout": () => backend.logout(),
    "session.logoutAll": () => backend.logoutAll(),
    "session.listSessions": () => backend.listSessions(),
    "session.revokeSession": (input) => backend.revokeSession(input as RevokeSessionRequest),
    "session.getPreferences": () => backend.getPreferences(),
    "session.updatePreferences": (input) =>
      backend.updatePreferences(input as UpdatePreferencesRequest),
    "rooms.createRoom": (input) => backend.createRoom(input as CreateRoomRequest),
    "rooms.listRooms": (input) => backend.listRooms((input ?? {}) as ListRoomsRequest),
    "rooms.getRoom": (input) => backend.getRoom(input as { roomId: string }),
    "rooms.joinRoom": (input) => backend.joinRoom(input as { roomId: string; clientRequestId?: string }),
    "rooms.leaveRoom": (input) => backend.leaveRoom(input as { roomId: string; clientRequestId?: string }),
    "rooms.markRead": (input) => backend.markRead(input as { roomId: string; upToSeq: number }),
    "rooms.getReadStates": (input) =>
      backend.getReadStates(input as GetReadStatesRequest),
    "workspaces.list": () => backend.listWorkspaces(),
    "workspaces.select": (input) =>
      backend.selectWorkspace(input as SelectWorkspaceRequest),
    "workspaces.create": (input) =>
      backend.createWorkspace(input as CreateWorkspaceRequest),
    "workspaces.updateGeneral": (input) =>
      backend.updateWorkspaceGeneral(input as UpdateWorkspaceGeneralRequest),
    "workspaces.rename": (input) =>
      backend.renameWorkspace(input as RenameWorkspaceRequest),
    "workspaces.deleteWorkspace": (input) =>
      backend.deleteWorkspace(input as DeleteWorkspaceRequest),
    "workspaces.createChannel": (input) =>
      backend.createWorkspaceChannel(input as CreateWorkspaceChannelRequest),
    "workspaces.openDirectMessage": (input) =>
      backend.openWorkspaceDirectMessage(input as OpenWorkspaceDmRequest),
    "workspaces.getAccess": (input) =>
      backend.getWorkspaceAccess(input as GetWorkspaceAccessRequest),
    "workspaces.updateAccess": (input) =>
      backend.updateWorkspaceAccess(input as UpdateWorkspaceAccessRequest),
    "workspaces.reset": () => backend.resetWorkspaces(),
    "messages.sendMessage": (input) => backend.sendMessage(input as SendMessageRequest),
    "messages.editMessage": (input) => backend.editMessage(input as EditMessageRequest),
    "messages.deleteMessage": (input) => backend.deleteMessage(input as DeleteMessageRequest),
    "messages.getHistory": (input) => backend.getHistory(input as GetHistoryRequest),
    "messages.toggleMessageReaction": (input) =>
      backend.toggleMessageReaction(input as ToggleMessageReactionRequest),
    "messages.pinMessage": (input) => backend.pinMessage(input as PinMessageRequest),
    "forum.listForumPosts": (input) => backend.listForumPosts(input as ListForumPostsRequest),
    "forum.createForumPost": (input) => backend.createForumPost(input as CreateForumPostRequest),
    "forum.updateForumPost": (input) => backend.updateForumPost(input as UpdateForumPostRequest),
    "forum.deleteForumPost": (input) => backend.deleteForumPost(input as DeleteForumPostRequest),
    "forum.listForumComments": (input) =>
      backend.listForumComments(input as ListForumCommentsRequest),
    "forum.createForumComment": (input) =>
      backend.createForumComment(input as CreateForumCommentRequest),
    "forum.updateForumComment": (input) =>
      backend.updateForumComment(input as UpdateForumCommentRequest),
    "forum.deleteForumComment": (input) =>
      backend.deleteForumComment(input as DeleteForumCommentRequest),
    "forum.setForumVote": (input) => backend.setForumVote(input as SetForumVoteRequest),
    "documents.getDocument": (input) => backend.getDocument(input as { roomId: string }),
    "documents.updateDocument": (input) =>
      backend.updateDocument(input as UpdateDocumentRequest),
    "attachments.createUpload": (input) => backend.createUpload(input as CreateUploadRequest),
    "attachments.completeUpload": (input) =>
      backend.completeUpload(input as CompleteUploadRequest),
    "realtime.sendTyping": (input) => backend.sendTyping(input as SendTypingRequest),
    "realtime.getPresence": (input) => backend.getPresence(input as GetPresenceRequest),
    "search.searchMessages": (input) => backend.searchMessages(input as SearchMessagesRequest),
    "search.searchTasks": (input) => backend.searchTasks(input as any),
    "projects.createProject": (input) => backend.projects.createProject(input as any),
    "projects.getProject": (input) => backend.projects.getProject(input as any),
    "projects.listProjects": (input) => backend.projects.listProjects(input as any),
    "projects.updateProject": (input) => backend.projects.updateProject(input as any),
    "projects.archiveProject": (input) => backend.projects.archiveProject(input as any),
    "projects.unarchiveProject": (input) => backend.projects.unarchiveProject(input as any),
    "projects.deleteProject": (input) => backend.projects.deleteProject(input as any),
    "projects.joinProject": (input) => backend.projects.joinProject(input as any),
    "projects.listProjectMembers": (input) =>
      backend.projects.listProjectMembers(input as any),
    "projects.setProjectMember": (input) => backend.projects.setProjectMember(input as any),
    "projects.removeProjectMember": (input) =>
      backend.projects.removeProjectMember(input as any),
    "projects.createSection": (input) => backend.projects.createSection(input as any),
    "projects.updateSection": (input) => backend.projects.updateSection(input as any),
    "projects.moveSection": (input) => backend.projects.moveSection(input as any),
    "projects.deleteSection": (input) => backend.projects.deleteSection(input as any),
    "projects.createLabel": (input) => backend.projects.createLabel(input as any),
    "projects.updateLabel": (input) => backend.projects.updateLabel(input as any),
    "projects.deleteLabel": (input) => backend.projects.deleteLabel(input as any),
    "projects.createTask": (input) => backend.projects.createTask(input as any),
    "projects.getTask": (input) => backend.projects.getTask(input as any),
    "projects.listTasks": (input) => backend.projects.listTasks(input as any),
    "projects.listMyTasks": (input) => backend.projects.listMyTasks(input as any),
    "projects.updateTask": (input) => backend.projects.updateTask(input as any),
    "projects.moveTask": (input) => backend.projects.moveTask(input as any),
    "projects.deleteTask": (input) => backend.projects.deleteTask(input as any),
    "projects.toggleTaskWatch": (input) => backend.projects.toggleTaskWatch(input as any),
    "projects.addChecklistItem": (input) => backend.projects.addChecklistItem(input as any),
    "projects.updateChecklistItem": (input) =>
      backend.projects.updateChecklistItem(input as any),
    "projects.deleteChecklistItem": (input) =>
      backend.projects.deleteChecklistItem(input as any),
    "projects.listTaskComments": (input) => backend.projects.listTaskComments(input as any),
    "projects.createTaskComment": (input) => backend.projects.createTaskComment(input as any),
    "projects.updateTaskComment": (input) => backend.projects.updateTaskComment(input as any),
    "projects.deleteTaskComment": (input) => backend.projects.deleteTaskComment(input as any),
    "projects.bindTaskAttachment": (input) => backend.projects.bindTaskAttachment(input as any),
    "projects.unbindTaskAttachment": (input) =>
      backend.projects.unbindTaskAttachment(input as any),
    "projects.addTaskLink": (input) => backend.projects.addTaskLink(input as any),
    "projects.removeTaskLink": (input) => backend.projects.removeTaskLink(input as any),
    "projects.createTaskFromMessage": (input) =>
      backend.projects.createTaskFromMessage(input as any),
    "projects.resolveTaskRefs": (input) => backend.projects.resolveTaskRefs(input as any),
    "projects.syncProject": (input) => backend.projects.syncProject(input as any),
    "projects.listNotifications": (input) => backend.projects.listNotifications(input as any),
    "projects.markNotificationsRead": (input) =>
      backend.projects.markNotificationsRead(input as any),
  };
  return {
    call(method, input) {
      const handler = dispatch[method];
      if (!handler) {
        return Promise.reject(apiErrors.notImplemented(`Unknown API method: ${method}`));
      }
      return handler(input);
    },
    subscribe(rooms, onEvent, projectIds, hooks) {
      return backend.subscribe(rooms, onEvent, projectIds, hooks);
    },
  };
}
