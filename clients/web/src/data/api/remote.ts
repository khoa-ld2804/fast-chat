/* Real ConnectRPC backend adapter. Implements the existing `ChatApi` surface
 * (core/api/types.ts) over generated protobuf-es v2 clients + Connect-Web.
 * Pure TS, SSR-safe at module load (no window/localStorage until called). */
import { createClient, ConnectError, Code } from "@connectrpc/connect";
import { createConnectTransport } from "@connectrpc/connect-web";
import { timestampDate, timestampFromDate, type Timestamp } from "@bufbuild/protobuf/wkt";
import {
  AttachmentService,
  AttachmentStatus,
  AuthMethod,
  AuthService,
  DocumentService,
  ErrorInfoSchema,
  ForumPostSort,
  ForumService,
  ForumTargetType,
  ForumVoteValue,
  LabelTone,
  MessageKind,
  MessageService,
  MfaMethod,
  NotificationKind,
  ProjectEventType,
  ProjectMemberRole,
  ProjectService,
  ProjectStatus,
  ProjectVisibility,
  RoomKind,
  RoomService,
  SearchService,
  SectionKind,
  SessionService,
  TaskLinkKind,
  TaskPriority,
  TaskSort,
  TaskStatusFilter,
  WorkspaceService,
  type AuthResult as ProtoAuthResult,
  type Attachment as ProtoAttachment,
  type Document as ProtoDocument,
  type ForumComment as ProtoForumComment,
  type ForumPost as ProtoForumPost,
  type Message as ProtoMessage,
  type MessageSearchHit as ProtoMessageSearchHit,
  type Project as ProtoProject,
  type ProjectEvent as ProtoProjectEvent,
  type ProjectMember as ProtoProjectMember,
  type ProjectSection as ProtoProjectSection,
  type ProjectView as ProtoProjectView,
  type Task as ProtoTask,
  type TaskDetail as ProtoTaskDetail,
  type TaskComment as ProtoTaskComment,
  type TaskLink as ProtoTaskLink,
  type Label as ProtoLabel,
  type ChecklistItem as ProtoChecklistItem,
  type TaskAttachment as ProtoTaskAttachment,
  type Notification as ProtoNotification,
  type TaskSearchHit as ProtoTaskSearchHit,
  type ProjectSnapshot as ProtoProjectSnapshot,
  type Room as ProtoRoom,
  type SearchMessagesResponse as ProtoSearchMessagesResponse,
  type User as ProtoUser,
  type UserPreferences as ProtoPrefs,
  type Workspace as ProtoWorkspace,
} from "../../gen/chat/v1/chat_pb";
import { RealtimeService } from "../../gen/chat/v1/events_pb";
import {
  ChatApiError,
  toChatApiError,
  type ChatApiErrorInit,
} from "../../core/api/errors";
import {
  createWorkspaceAccessState,
  isWorkspaceTone,
} from "../../core/workspace/index";
import { workspaceChannelFromRoom } from "../workspace/channel-mapping";
import {
  createWorkspaceDirectoryStore,
  WORKSPACE_ROOM_PAGE_SIZE,
  type WorkspaceDirectorySource,
} from "../workspace/directory-store";
import { normalizeWorkspaceState } from "../../core/permissions/index";
import type { WorkspaceState } from "../../core/permissions/types";
import { permissionsFromBits } from "../../core/projects/permissions";
import type {
  Attachment,
  AuthResult,
  ChatApi,
  ChecklistItem,
  Document,
  ForumComment,
  ForumPost,
  ForumVoteResult,
  Label,
  Message,
  MessageSearchHit,
  Notification,
  Project,
  ProjectApi,
  ProjectEvent,
  ProjectMember,
  ProjectSection,
  ProjectView,
  ReadState,
  Room,
  RoomKind as ApiRoomKind,
  Task,
  TaskComment,
  TaskDetail,
  TaskLink,
  TaskSearchHit,
  User,
  Workspace,
  WorkspaceApi,
  WorkspaceChannel,
  WorkspaceChannelKind,
  WorkspaceDirectoryView,
  SearchMessagesResponse,
} from "../../core/api/types";
import {
  getAuthToken,
  resolveChatApiUrl,
  setAuthToken,
} from "./remote-config";

/* --------------------------- error mapping ---------------------------- */

const REASON_BY_CODE: Partial<Record<Code, string>> = {
  [Code.Unauthenticated]: "unauthenticated",
  [Code.PermissionDenied]: "permission_denied",
  [Code.NotFound]: "not_found",
  [Code.AlreadyExists]: "already_exists",
  [Code.InvalidArgument]: "invalid_argument",
  [Code.FailedPrecondition]: "failed_precondition",
  [Code.ResourceExhausted]: "rate_limited",
  [Code.Unavailable]: "unavailable",
  [Code.Unimplemented]: "not_implemented",
  [Code.Internal]: "internal",
  [Code.Unknown]: "internal",
  [Code.DeadlineExceeded]: "unavailable",
  [Code.Canceled]: "unavailable",
};

export function mapConnectError(error: unknown): ChatApiError {
  try {
    const ce = ConnectError.from(error);
    const info = ce.findDetails(ErrorInfoSchema)[0];
    const reason = info?.reason || REASON_BY_CODE[ce.code] || "internal";
    const init: Partial<Omit<ChatApiErrorInit, "cause">> & { cause?: unknown } = {
      cause: error,
      code: (ce.code as unknown as { toString?: () => string })?.toString?.() ?? undefined,
      field: info?.field || undefined,
      retryable: info?.retryable || ce.code === Code.Unavailable,
      retryAfterMs: info?.retryAfterMs ? Number(info.retryAfterMs) : undefined,
      limit: info?.limit ? Number(info.limit) : undefined,
      currentRevision: info?.currentRevision ? Number(info.currentRevision) : undefined,
      stepUpMaxAgeS: info?.stepUpMaxAgeS ? Number(info.stepUpMaxAgeS) : undefined,
      providerId: info?.providerId || undefined,
      action: info?.action || undefined,
    };
    return new ChatApiError(reason, ce.rawMessage || ce.message, init);
  } catch {
    return toChatApiError(error);
  }
}

async function rpc<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    throw mapConnectError(error);
  }
}

/* ---------------------------- enum + time ----------------------------- */

function parseBigInt(value: bigint | string | number | undefined | null): number {
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "string") return Number(value);
  return typeof value === "number" ? value : 0;
}

function iso(ts: Timestamp | undefined): string | undefined {
  return ts ? timestampDate(ts).toISOString() : undefined;
}

function isoOr(ts: Timestamp | undefined): string {
  return iso(ts) ?? new Date(0).toISOString();
}

function roomKind(kind: RoomKind): ApiRoomKind {
  switch (kind) {
    case RoomKind.GROUP:
      return "group";
    case RoomKind.DIRECT:
      return "direct";
    case RoomKind.FORUM:
      return "forum";
    case RoomKind.DOCUMENT:
      return "document";
    default:
      return "unspecified";
  }
}

function roomKindToProto(kind: ApiRoomKind | undefined): RoomKind {
  switch (kind) {
    case "group":
      return RoomKind.GROUP;
    case "direct":
      return RoomKind.DIRECT;
    case "forum":
      return RoomKind.FORUM;
    case "document":
      return RoomKind.DOCUMENT;
    default:
      return RoomKind.UNSPECIFIED;
  }
}

function messageKind(kind: MessageKind): Message["kind"] {
  switch (kind) {
    case MessageKind.TEXT:
      return "text";
    case MessageKind.IMAGE:
      return "image";
    case MessageKind.FILE:
      return "file";
    case MessageKind.AUDIO:
      return "audio";
    case MessageKind.SYSTEM:
      return "system";
    default:
      return "text";
  }
}

function messageKindToProto(kind: Message["kind"]): MessageKind {
  switch (kind) {
    case "image":
      return MessageKind.IMAGE;
    case "file":
      return MessageKind.FILE;
    case "audio":
      return MessageKind.AUDIO;
    case "system":
      return MessageKind.SYSTEM;
    case "text":
    default:
      return MessageKind.TEXT;
  }
}

function attachmentStatus(status: AttachmentStatus): Attachment["status"] {
  switch (status) {
    case AttachmentStatus.PENDING:
      return "pending";
    case AttachmentStatus.READY:
      return "ready";
    case AttachmentStatus.DELETED:
      return "deleted";
    default:
      return "pending";
  }
}

function authMethod(method: AuthMethod): AuthResult extends never ? never : "password" | "passkey" | "oidc" {
  switch (method) {
    case AuthMethod.PASSKEY:
      return "passkey";
    case AuthMethod.OIDC:
      return "oidc";
    default:
      return "password";
  }
}

function mfaMethod(method: MfaMethod): "totp" | "recovery_code" {
  return method === MfaMethod.RECOVERY_CODE ? "recovery_code" : "totp";
}

function voteValue(value: ForumVoteValue): ForumPost["myVote"] {
  switch (value) {
    case ForumVoteValue.UP:
      return "up";
    case ForumVoteValue.DOWN:
      return "down";
    default:
      return "none";
  }
}

function voteValueToProto(value: ForumPost["myVote"] | undefined): ForumVoteValue {
  switch (value) {
    case "up":
      return ForumVoteValue.UP;
    case "down":
      return ForumVoteValue.DOWN;
    default:
      return ForumVoteValue.NONE;
  }
}

function targetType(value: "post" | "comment" | undefined): ForumTargetType {
  return value === "comment" ? ForumTargetType.COMMENT : ForumTargetType.POST;
}

/* ---------------------------- DTO mapping ----------------------------- */

export function mapUser(user: ProtoUser): User {
  return {
    id: user.id,
    handle: user.handle,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl || undefined,
    createdAt: iso(user.createdAt),
    team: user.team || undefined,
    email: user.email || undefined,
    emailVerified: user.email ? user.emailVerified : undefined,
    mfaEnabled: user.mfaEnabled,
  };
}

export function mapRoom(room: ProtoRoom): Room {
  return {
    id: room.id,
    kind: roomKind(room.kind),
    name: room.name,
    topic: room.topic,
    ownerId: room.ownerId,
    lastSeq: parseBigInt(room.lastSeq),
    lastActivityAtMs: parseBigInt(room.lastActivityAtMs),
    createdAt: isoOr(room.createdAt),
  };
}

export function mapReadState(rs: {
  roomId: string;
  userId: string;
  lastReadSeq: bigint;
  updatedAt?: Timestamp;
}): ReadState {
  return {
    roomId: rs.roomId,
    userId: rs.userId,
    lastReadSeq: parseBigInt(rs.lastReadSeq),
    updatedAt: isoOr(rs.updatedAt),
  };
}

export function mapAttachment(att: ProtoAttachment): Attachment {
  const isImage = att.contentType.startsWith("image/");
  return {
    id: att.id,
    filename: att.filename,
    contentType: att.contentType,
    size: parseBigInt(att.size),
    status: attachmentStatus(att.status),
    downloadUrl: att.downloadUrl,
    width: att.width || undefined,
    height: att.height || undefined,
    createdAt: isoOr(att.createdAt),
    kind: isImage ? "image" : "file",
  };
}

export function mapMessage(msg: ProtoMessage): Message {
  return {
    id: msg.id,
    roomId: msg.roomId,
    roomSeq: parseBigInt(msg.roomSeq),
    senderId: msg.senderId,
    clientMessageId: msg.clientMessageId,
    kind: messageKind(msg.kind),
    text: msg.text,
    attachments: msg.attachments.map(mapAttachment),
    replyToMessageId: msg.replyToMessageId || undefined,
    createdAt: isoOr(msg.createdAt),
    editedAt: iso(msg.editedAt),
    deletedAt: iso(msg.deletedAt),
    reactions: msg.reactions.map((reaction) => ({
      emoji: reaction.emoji,
      count: reaction.count,
      mine: reaction.mine,
    })),
    pinned: msg.pinned,
  };
}

export function mapSearchHit(hit: ProtoMessageSearchHit): MessageSearchHit | null {
  if (!hit.message) return null;
  return {
    message: mapMessage(hit.message),
    score: hit.score,
    roomName: hit.roomName,
    snippet: hit.snippet,
  };
}

export function mapSearchMessagesResponse(
  res: ProtoSearchMessagesResponse,
): SearchMessagesResponse {
  const hits: MessageSearchHit[] = [];
  for (const hit of res.hits) {
    const mapped = mapSearchHit(hit);
    if (mapped) hits.push(mapped);
  }
  return {
    hits,
    nextCursor: res.nextCursor || undefined,
    tookMs: res.tookMs,
  };
}

export function mapForumPost(post: ProtoForumPost): ForumPost {
  return {
    id: post.id,
    roomId: post.roomId,
    roomSeq: parseBigInt(post.roomSeq),
    authorId: post.authorId,
    clientPostId: post.clientPostId,
    title: post.title,
    body: post.body,
    score: parseBigInt(post.score),
    upvotes: post.upvotes,
    downvotes: post.downvotes,
    myVote: voteValue(post.myVote),
    commentCount: post.commentCount,
    pinned: post.pinned,
    tags: post.tags,
    createdAt: isoOr(post.createdAt),
    editedAt: iso(post.editedAt),
    deletedAt: iso(post.deletedAt),
  };
}

export function mapForumComment(comment: ProtoForumComment): ForumComment {
  return {
    id: comment.id,
    roomId: comment.roomId,
    postId: comment.postId,
    roomSeq: parseBigInt(comment.roomSeq),
    authorId: comment.authorId,
    clientCommentId: comment.clientCommentId,
    parentCommentId: comment.parentCommentId,
    depth: comment.depth,
    body: comment.body,
    score: parseBigInt(comment.score),
    upvotes: comment.upvotes,
    downvotes: comment.downvotes,
    myVote: voteValue(comment.myVote),
    replyCount: comment.replyCount,
    createdAt: isoOr(comment.createdAt),
    editedAt: iso(comment.editedAt),
    deletedAt: iso(comment.deletedAt),
  };
}

export function mapDocument(doc: ProtoDocument): Document {
  return {
    roomId: doc.roomId,
    title: doc.title,
    bodyMarkdown: doc.bodyMarkdown,
    revision: parseBigInt(doc.revision),
    updatedBy: doc.updatedBy,
    updatedAt: isoOr(doc.updatedAt),
    createdAt: isoOr(doc.createdAt),
  };
}

function mapPreferences(prefs: ProtoPrefs) {
  return {
    appearance: prefs.appearance as unknown as Record<string, unknown> as never,
    version: parseBigInt(prefs.version),
    updatedAt: isoOr(prefs.updatedAt),
  };
}

function mapAuthResult(result: ProtoAuthResult): AuthResult {
  if (result.outcome.case === "session") {
    const grant = result.outcome.value;
    return {
      session: {
        token: grant.token,
        sessionId: grant.sessionId,
        expiresAt: isoOr(grant.expiresAt),
        user: mapUser(grant.user!),
        authMethod: authMethod(grant.authMethod),
        mfaVerified: grant.mfaVerified,
        emailVerified: grant.emailVerified,
        stepUpExpiresAt: iso(grant.stepUpExpiresAt),
      },
    };
  }
  if (result.outcome.case === "mfa") {
    const challenge = result.outcome.value;
    return {
      mfa: {
        challengeToken: challenge.challengeToken,
        expiresAt: isoOr(challenge.expiresAt),
        methods: challenge.methods.map(mfaMethod),
      },
    };
  }
  return {};
}

/* --------------------------- transport wiring ------------------------- */

let transportCache: { url: string; client: ReturnType<typeof buildClients> } | null = null;

function buildClients(baseUrl: string) {
  const transport = createConnectTransport({
    baseUrl,
    interceptors: [
      (next) => async (req) => {
        const token = getAuthToken();
        if (token) req.header.set("Authorization", `Bearer ${token}`);
        return next(req);
      },
    ],
  });
  return {
    auth: createClient(AuthService, transport),
    session: createClient(SessionService, transport),
    rooms: createClient(RoomService, transport),
    messages: createClient(MessageService, transport),
    forum: createClient(ForumService, transport),
    docs: createClient(DocumentService, transport),
    attachments: createClient(AttachmentService, transport),
    realtime: createClient(RealtimeService, transport),
    search: createClient(SearchService, transport),
    workspaces: createClient(WorkspaceService, transport),
    projects: createClient(ProjectService, transport),
  };
}

function clients() {
  const url = resolveChatApiUrl();
  if (!transportCache || transportCache.url !== url) {
    transportCache = { url, client: buildClients(url) };
  }
  return transportCache.client;
}

function rememberSession(result: AuthResult): AuthResult {
  if (result.session?.token) setAuthToken(result.session.token);
  return result;
}

/* ------------------------- workspaces layer --------------------------- */
/* Workspace identity, switching, general settings, deletion and channels use
 * WorkspaceService + workspace-scoped RoomService.CreateRoom. Client-only
 * extensions (member/role/override access state, no server table) stay local. */

async function workspaceRpc<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    const mapped = mapConnectError(error);
    if (mapped.reason === "invalid_token" || mapped.reason === "unauthenticated") {
      throw new ChatApiError("unauthenticated", mapped.message, {
        cause: error,
        code: mapped.code,
        field: mapped.field,
        retryable: mapped.retryable,
        retryAfterMs: mapped.retryAfterMs,
        limit: mapped.limit,
        currentRevision: mapped.currentRevision,
        stepUpMaxAgeS: mapped.stepUpMaxAgeS,
        providerId: mapped.providerId,
        action: mapped.action,
      });
    }
    throw mapped;
  }
}

function mapWorkspace(workspace: ProtoWorkspace): Workspace {
  const role =
    workspace.role === "owner" || workspace.role === "admin" || workspace.role === "member"
      ? workspace.role
      : undefined;
  return {
    id: workspace.id,
    name: workspace.name,
    initials: workspace.initials || workspace.name.slice(0, 1).toUpperCase(),
    tone: isWorkspaceTone(workspace.tone) ? workspace.tone : "accent",
    domain: workspace.domain,
    inviteCode: workspace.inviteCode,
    ownerId: workspace.ownerId,
    createdAt: isoOr(workspace.createdAt),
    ...(role ? { role } : {}),
    ...(workspace.memberCount > 0 ? { memberCount: workspace.memberCount } : {}),
  };
}

function roomKindForWorkspaceChannel(kind: WorkspaceChannelKind | undefined): RoomKind {
  switch (kind) {
    case "dm":
      return RoomKind.DIRECT;
    case "forum":
      return RoomKind.FORUM;
    case "document":
      return RoomKind.DOCUMENT;
    default:
      return RoomKind.GROUP;
  }
}

function mapWorkspaceChannel(room: ProtoRoom, fallbackWorkspaceId = ""): WorkspaceChannel {
  return workspaceChannelFromRoom(
    mapRoom(room),
    room.workspaceId || fallbackWorkspaceId,
  );
}

function createRemoteWorkspacesApi(): WorkspaceApi {
  const accessCache = new Map<string, WorkspaceState>();

  const source: WorkspaceDirectorySource = {
    async fetchWorkspaces() {
      const res = await workspaceRpc(() => clients().workspaces.listWorkspaces({}));
      return {
        workspaces: res.workspaces.map(mapWorkspace),
        activeWorkspaceId: res.activeWorkspaceId,
      };
    },
    async fetchRoomPage(workspaceId, cursor) {
      const res = await workspaceRpc(() =>
        clients().rooms.listRooms({
          pageSize: WORKSPACE_ROOM_PAGE_SIZE,
          cursor,
          workspaceId,
        }),
      );
      return {
        rooms: res.rooms.map(mapRoom),
        ...(res.nextCursor ? { nextCursor: res.nextCursor } : {}),
      };
    },
    async select(req) {
      const res = await workspaceRpc(() =>
        clients().workspaces.selectWorkspace({ workspaceId: req.workspaceId }),
      );
      return {
        ...(res.workspace ? { workspace: mapWorkspace(res.workspace) } : {}),
        activeWorkspaceId: res.activeWorkspaceId || res.workspace?.id,
      };
    },
    async create(req) {
      const res = await workspaceRpc(() =>
        clients().workspaces.createWorkspace({
          name: req.name,
          initials: req.initials ?? "",
          tone: "",
        }),
      );
      const workspace = res.workspace ? mapWorkspace(res.workspace) : undefined;
      const channel = res.generalChannel
        ? mapWorkspaceChannel(res.generalChannel, workspace?.id)
        : undefined;
      return {
        ...(workspace ? { workspace } : {}),
        ...(channel ? { channel } : {}),
        ...(workspace ? { activeWorkspaceId: workspace.id } : {}),
        ...(channel ? { activeChannels: [channel] } : {}),
        created: true,
      };
    },
    async updateGeneral(req) {
      const res = await workspaceRpc(() =>
        clients().workspaces.updateWorkspaceGeneral({
          workspaceId: req.workspaceId,
          name: req.name,
          initials: req.icon,
          tone: "",
          domain: req.domain,
          inviteCode: req.inviteCode,
        }),
      );
      return res.workspace ? { workspace: mapWorkspace(res.workspace) } : {};
    },
    async rename(req) {
      const res = await workspaceRpc(() =>
        clients().workspaces.renameWorkspace({
          workspaceId: req.workspaceId,
          name: req.name,
        }),
      );
      return res.workspace ? { workspace: mapWorkspace(res.workspace) } : {};
    },
    async deleteWorkspace(req) {
      const res = await workspaceRpc(() =>
        clients().workspaces.deleteWorkspace({ workspaceId: req.workspaceId }),
      );
      return {
        ...(res.activeWorkspaceId ? { activeWorkspaceId: res.activeWorkspaceId } : {}),
      };
    },
    async createChannel(req) {
      const room = await workspaceRpc(() =>
        clients().rooms.createRoom({
          kind: roomKindForWorkspaceChannel(req.kind),
          name: req.name,
          topic: req.topic ?? "",
          memberIds: [],
          clientRequestId: req.clientRequestId ?? "",
          workspaceId: req.workspaceId,
        }),
      );
      return {
        channel: mapWorkspaceChannel(room, req.workspaceId),
        created: true,
      };
    },
    async openDirectMessage(req) {
      const room = await workspaceRpc(() =>
        clients().rooms.createRoom({
          kind: RoomKind.DIRECT,
          name: req.userName?.trim() ?? "",
          topic: "Direct message",
          memberIds: [req.userId],
          clientRequestId: req.clientRequestId ?? "",
          workspaceId: req.workspaceId,
        }),
      );
      return {
        channel: mapWorkspaceChannel(room, req.workspaceId),
        created: true,
      };
    },
    async getAccess(req) {
      const proto = await workspaceRpc(() =>
        clients().workspaces.getWorkspace({ workspaceId: req.workspaceId }),
      );
      const workspace = mapWorkspace(proto);
      const state = createWorkspaceAccessState(workspace, accessCache.get(workspace.id));
      accessCache.set(workspace.id, state);
      return { workspaceId: workspace.id, state: normalizeWorkspaceState(state) };
    },
    async updateAccess(req) {
      const state = normalizeWorkspaceState(req.state);
      accessCache.set(req.workspaceId, state);
      return { workspaceId: req.workspaceId, state };
    },
    async reset() {
      accessCache.clear();
    },
  };
  return createWorkspaceDirectoryStore(source);
}

/* ----------------------------- client impl ---------------------------- */

export function createRemoteChatApi(): ChatApi {
  return {
    auth: {
      async registerEmail(req) {
        await rpc(() =>
          clients().auth.registerEmail({
            email: req.email,
            password: req.password,
            handle: req.handle,
            displayName: req.displayName,
          }),
        );
        return {};
      },
      async loginEmail(req) {
        const res = await rpc(() =>
          clients().auth.loginEmail({
            email: req.email,
            password: req.password,
            deviceId: req.deviceId,
            deviceName: req.deviceName ?? "",
          }),
        );
        return rememberSession(mapAuthResult(res));
      },
      async verifyEmail(req) {
        await rpc(() => clients().auth.verifyEmail({ token: req.token }));
        return {};
      },
      async resendVerificationEmail(req) {
        await rpc(() => clients().auth.resendVerificationEmail({ email: req.email }));
        return {};
      },
      async requestPasswordReset(req) {
        await rpc(() => clients().auth.requestPasswordReset({ email: req.email }));
        return {};
      },
      async resetPassword(req) {
        await rpc(() =>
          clients().auth.resetPassword({ token: req.token, newPassword: req.newPassword }),
        );
        return {};
      },
      async changePassword(req) {
        await rpc(() =>
          clients().auth.changePassword({
            currentPassword: req.currentPassword,
            newPassword: req.newPassword,
          }),
        );
        return {};
      },
      async beginPasskeyRegistration(req = {}) {
        const res = await rpc(() =>
          clients().auth.beginPasskeyRegistration({ name: req.name ?? "" }),
        );
        return {
          ceremonyId: res.ceremonyId,
          publicKeyOptionsJson: res.publicKeyOptionsJson,
          expiresAt: isoOr(res.expiresAt),
        };
      },
      async finishPasskeyRegistration(req) {
        const res = await rpc(() =>
          clients().auth.finishPasskeyRegistration({
            ceremonyId: req.ceremonyId,
            credentialJson: req.credentialJson,
            name: req.name ?? "",
          }),
        );
        return {
          id: res.id,
          name: res.name,
          transports: res.transports,
          backupEligible: res.backupEligible,
          backupState: res.backupState,
          createdAt: isoOr(res.createdAt),
          lastUsedAt: iso(res.lastUsedAt),
        };
      },
      async beginPasskeyAssertion(req) {
        const res = await rpc(() =>
          clients().auth.beginPasskeyAssertion({
            purpose: req.purpose === "step_up" ? 2 : 1,
            deviceId: req.deviceId ?? "",
            deviceName: req.deviceName ?? "",
          }),
        );
        return {
          ceremonyId: res.ceremonyId,
          publicKeyOptionsJson: res.publicKeyOptionsJson,
          expiresAt: isoOr(res.expiresAt),
        };
      },
      async finishPasskeyAssertion(req) {
        const res = await rpc(() =>
          clients().auth.finishPasskeyAssertion({
            ceremonyId: req.ceremonyId,
            credentialJson: req.credentialJson,
          }),
        );
        if (res.outcome.case === "auth") {
          return { auth: rememberSession(mapAuthResult(res.outcome.value)) };
        }
        if (res.outcome.case === "stepUp") {
          return { stepUp: { stepUpExpiresAt: isoOr(res.outcome.value.stepUpExpiresAt) } };
        }
        return {};
      },
      async listPasskeys() {
        const res = await rpc(() => clients().auth.listPasskeys({}));
        return {
          passkeys: res.passkeys.map((p) => ({
            id: p.id,
            name: p.name,
            transports: p.transports,
            backupEligible: p.backupEligible,
            backupState: p.backupState,
            createdAt: isoOr(p.createdAt),
            lastUsedAt: iso(p.lastUsedAt),
          })),
        };
      },
      async deletePasskey(req) {
        await rpc(() => clients().auth.deletePasskey({ passkeyId: req.passkeyId }));
        return {};
      },
      async listOidcProviders() {
        const res = await rpc(() => clients().auth.listOidcProviders({}));
        return { providers: res.providers.map((p) => ({ id: p.id, displayName: p.displayName })) };
      },
      async exchangeAuthCode(req) {
        const res = await rpc(() =>
          clients().auth.exchangeAuthCode({
            code: req.code,
            deviceId: req.deviceId,
            deviceName: req.deviceName ?? "",
          }),
        );
        return rememberSession(mapAuthResult(res));
      },
      async beginOidcLink(req) {
        const res = await rpc(() =>
          clients().auth.beginOidcLink({ providerId: req.providerId }),
        );
        return { startUrl: res.startUrl };
      },
      async unlinkOidcIdentity(req) {
        await rpc(() => clients().auth.unlinkOidcIdentity({ providerId: req.providerId }));
        return {};
      },
      async listIdentities() {
        const res = await rpc(() => clients().auth.listIdentities({}));
        return {
          identities: res.identities.map((i) => ({
            provider: i.provider,
            email: i.email,
            emailVerified: i.emailVerified,
            createdAt: isoOr(i.createdAt),
          })),
        };
      },
      async completeMfa(req) {
        const res = await rpc(() =>
          clients().auth.completeMfa({
            challengeToken: req.challengeToken,
            method: req.method === "recovery_code" ? MfaMethod.RECOVERY_CODE : MfaMethod.TOTP,
            code: req.code,
          }),
        );
        return rememberSession(mapAuthResult(res));
      },
      async getMfaStatus() {
        const res = await rpc(() => clients().auth.getMfaStatus({}));
        return {
          totpEnabled: res.totpEnabled,
          recoveryCodesRemaining: res.recoveryCodesRemaining,
          stepUpExpiresAt: iso(res.stepUpExpiresAt),
        };
      },
      async beginTotpEnrollment() {
        const res = await rpc(() => clients().auth.beginTotpEnrollment({}));
        return {
          ceremonyId: res.ceremonyId,
          otpauthUri: res.otpauthUri,
          secretBase32: res.secretBase32,
          expiresAt: isoOr(res.expiresAt),
        };
      },
      async confirmTotpEnrollment(req) {
        const res = await rpc(() =>
          clients().auth.confirmTotpEnrollment({ ceremonyId: req.ceremonyId, code: req.code }),
        );
        return { recoveryCodes: res.recoveryCodes };
      },
      async disableTotp(req) {
        await rpc(() =>
          clients().auth.disableTotp({
            method: req.method === "recovery_code" ? MfaMethod.RECOVERY_CODE : MfaMethod.TOTP,
            code: req.code,
          }),
        );
        return {};
      },
      async regenerateRecoveryCodes(req) {
        const res = await rpc(() =>
          clients().auth.regenerateRecoveryCodes({
            method: req.method === "recovery_code" ? MfaMethod.RECOVERY_CODE : MfaMethod.TOTP,
            code: req.code,
          }),
        );
        return { recoveryCodes: res.recoveryCodes };
      },
      async stepUp(req) {
        const proof = req.proof;
        const res = await rpc(() =>
          clients().auth.stepUp({
            proof:
              proof.kind === "password"
                ? { case: "password", value: { password: proof.password } }
                : proof.kind === "totp"
                  ? { case: "totp", value: { code: proof.code } }
                  : { case: "recoveryCode", value: { code: proof.code } },
          }),
        );
        return { stepUpExpiresAt: isoOr(res.stepUpExpiresAt) };
      },
    },
    session: {
      async getMe() {
        const res = await rpc(() => clients().session.getMe({}));
        return mapUser(res);
      },
      async refreshSession() {
        const res = await rpc(() => clients().session.refreshSession({}));
        if (res.token) setAuthToken(res.token);
        return { token: res.token, expiresAt: isoOr(res.expiresAt) };
      },
      async logout() {
        try {
          await rpc(() => clients().session.logout({}));
        } finally {
          setAuthToken(null);
        }
        return {};
      },
      async logoutAll() {
        await rpc(() => clients().session.logoutAll({}));
        setAuthToken(null);
        return {};
      },
      async listSessions() {
        const res = await rpc(() => clients().session.listSessions({}));
        return {
          sessions: res.sessions.map((s) => ({
            id: s.id,
            deviceId: s.deviceId,
            deviceName: s.deviceName,
            userAgent: s.userAgent,
            authMethod: authMethod(s.authMethod),
            mfaVerified: s.mfaVerified,
            createdAt: isoOr(s.createdAt),
            lastUsedAt: isoOr(s.lastUsedAt),
            expiresAt: isoOr(s.expiresAt),
            current: s.current,
          })),
        };
      },
      async revokeSession(req) {
        await rpc(() => clients().session.revokeSession({ sessionId: req.sessionId }));
        return {};
      },
      async getPreferences() {
        const res = await rpc(() => clients().session.getPreferences({}));
        return mapPreferences(res);
      },
      async updatePreferences(req) {
        const res = await rpc(() =>
          clients().session.updatePreferences({
            appearance: req.appearance as never,
            expectedVersion: BigInt(req.expectedVersion ?? 0),
            clientRequestId: req.clientRequestId,
          }),
        );
        return mapPreferences(res);
      },
    },
    rooms: {
      async listRooms(req = {}) {
        const res = await rpc(() =>
          clients().rooms.listRooms({
            pageSize: req.pageSize ?? 0,
            cursor: req.cursor ?? "",
            workspaceId: req.workspaceId ?? "",
          }),
        );
        return {
          rooms: res.rooms.map(mapRoom),
          readStates: res.readStates.map(mapReadState),
          nextCursor: res.nextCursor || undefined,
        };
      },
      async getRoom(req) {
        const res = await rpc(() => clients().rooms.getRoom({ roomId: req.roomId }));
        return mapRoom(res);
      },
      async createRoom(req) {
        const res = await rpc(() =>
          clients().rooms.createRoom({
            name: req.name,
            kind: roomKindToProto(req.kind),
            topic: req.topic ?? "",
            memberIds: req.memberIds ?? [],
            clientRequestId: req.clientRequestId ?? "",
            workspaceId: req.workspaceId ?? "",
          }),
        );
        return mapRoom(res);
      },
      async joinRoom(req) {
        const res = await rpc(() =>
          (
            clients().rooms as unknown as Record<string, (i: unknown) => Promise<unknown>>
          ).joinRoom({ roomId: req.roomId, clientRequestId: req.clientRequestId ?? "" }),
        );
        return res as never;
      },
      async leaveRoom(req) {
        await rpc(() =>
          (
            clients().rooms as unknown as Record<string, (i: unknown) => Promise<unknown>>
          ).leaveRoom({ roomId: req.roomId, clientRequestId: req.clientRequestId ?? "" }),
        );
        return {};
      },
      async markRead(req) {
        const res = await rpc(() =>
          clients().rooms.markRead({ roomId: req.roomId, upToSeq: BigInt(req.upToSeq) }),
        );
        return mapReadState(res);
      },
      async getReadStates(req) {
        const res = await rpc(() => clients().rooms.getReadStates({ roomIds: req.roomIds }));
        return { readStates: res.readStates.map(mapReadState) };
      },
    },
    messages: {
      async sendMessage(req) {
        const res = await rpc(() =>
          clients().messages.sendMessage({
            roomId: req.roomId,
            clientMessageId: req.clientMessageId,
            kind: messageKindToProto(req.kind ?? "text"),
            text: req.text,
            attachmentIds: req.attachmentIds ?? [],
            replyToMessageId: req.replyToMessageId ?? "",
          }),
        );
        return mapMessage(res);
      },
      async editMessage(req) {
        const res = await rpc(() =>
          clients().messages.editMessage({
            messageId: req.messageId,
            text: req.text,
            clientRequestId: req.clientRequestId ?? "",
          }),
        );
        return mapMessage(res);
      },
      async deleteMessage(req) {
        await rpc(() =>
          clients().messages.deleteMessage({
            messageId: req.messageId,
            clientRequestId: req.clientRequestId ?? "",
          }),
        );
        return {};
      },
      async getHistory(req) {
        const res = await rpc(() =>
          clients().messages.getHistory({
            roomId: req.roomId,
            afterSeq: BigInt(req.afterSeq ?? 0),
            beforeSeq: BigInt(req.beforeSeq ?? 0),
            limit: req.limit ?? 50,
          }),
        );
        return {
          messages: res.messages.map(mapMessage),
          hasMore: res.hasMore,
          firstSeq: parseBigInt(res.firstSeq),
          lastSeq: parseBigInt(res.lastSeq),
        };
      },
      async toggleMessageReaction(req) {
        const res = await rpc(() =>
          clients().messages.toggleMessageReaction({
            messageId: req.messageId,
            emoji: req.emoji,
          }),
        );
        return { message: mapMessage(res) };
      },
      async pinMessage(req) {
        const res = await rpc(() =>
          clients().messages.pinMessage({
            messageId: req.messageId,
            pinned: req.pinned,
          }),
        );
        return { message: mapMessage(res) };
      },
    },
    forum: {
      async listForumPosts(req) {
        const sort =
          req.sort === "new"
            ? ForumPostSort.NEW
            : req.sort === "top"
              ? ForumPostSort.TOP
              : ForumPostSort.TOP;
        const res = await rpc(() =>
          clients().forum.listForumPosts({
            roomId: req.roomId,
            sort,
            cursor: req.cursor ?? "",
            limit: req.limit ?? 0,
          }),
        );
        return {
          posts: res.posts.map(mapForumPost),
          nextCursor: res.nextCursor || undefined,
        };
      },
      async createForumPost(req) {
        const res = await rpc(() =>
          clients().forum.createForumPost({
            roomId: req.roomId,
            clientPostId: req.clientPostId,
            title: req.title,
            body: req.body,
            tags: req.tags ?? [],
          }),
        );
        return { post: mapForumPost(res) };
      },
      async updateForumPost(req) {
        void req;
        throw new ChatApiError("not_implemented", "Editing posts is not available on the server yet");
      },
      async deleteForumPost(req) {
        await rpc(() =>
          clients().forum.deleteForumPost({
            postId: req.postId,
            clientRequestId: req.clientRequestId ?? "",
          }),
        );
        return {};
      },
      async listForumComments(req) {
        const res = await rpc(() =>
          clients().forum.listForumComments({
            postId: req.postId,
            parentCommentId: req.parentCommentId ?? "",
            cursor: req.cursor ?? "",
            limit: req.limit ?? 0,
          }),
        );
        return {
          comments: res.comments.map(mapForumComment),
          nextCursor: res.nextCursor || undefined,
        };
      },
      async createForumComment(req) {
        const res = await rpc(() =>
          clients().forum.createForumComment({
            postId: req.postId,
            parentCommentId: req.parentCommentId ?? "",
            clientCommentId: req.clientCommentId,
            body: req.body,
          }),
        );
        return { comment: mapForumComment(res) };
      },
      async updateForumComment(req) {
        void req;
        throw new ChatApiError(
          "not_implemented",
          "Editing comments is not available on the server yet",
        );
      },
      async deleteForumComment(req) {
        await rpc(() =>
          clients().forum.deleteForumComment({
            commentId: req.commentId,
            clientRequestId: req.clientRequestId ?? "",
          }),
        );
        return {};
      },
      async setForumVote(req) {
        const res = await rpc(() =>
          clients().forum.setForumVote({
            targetType: targetType(req.targetType),
            targetId: req.targetId,
            value: voteValueToProto(req.value),
          }),
        );
        return {
          score: parseBigInt(res.score),
          upvotes: res.upvotes,
          downvotes: res.downvotes,
          myVote: voteValue(res.myVote),
        } satisfies ForumVoteResult;
      },
    },
    documents: {
      async getDocument(req) {
        const res = await rpc(() => clients().docs.getDocument({ roomId: req.roomId }));
        return { document: mapDocument(res.document!) };
      },
      async updateDocument(req) {
        const res = await rpc(() =>
          clients().docs.updateDocument({
            roomId: req.roomId,
            baseRevision: BigInt(req.baseRevision),
            title: req.title,
            bodyMarkdown: req.bodyMarkdown,
          }),
        );
        return { document: mapDocument(res.document!) };
      },
    },
    attachments: {
      async createUpload(req) {
        const res = await rpc(() =>
          clients().attachments.createUpload({
            filename: req.filename,
            contentType: req.contentType,
            size: BigInt(req.size),
            roomId: req.roomId ?? "",
          }),
        );
        return {
          attachmentId: res.attachmentId,
          uploadUrl: res.uploadUrl,
          method: res.method || "PUT",
          headers: (res.headers ?? {}) as Record<string, string>,
          expiresAt: isoOr(res.expiresAt),
        };
      },
      async completeUpload(req) {
        const res = await rpc(() =>
          clients().attachments.completeUpload({ attachmentId: req.attachmentId }),
        );
        return mapAttachment(res);
      },
    },
    realtime: {
      subscribe(rooms, onEvent, projectIds = [], hooks) {
        let closed = false;
        let handle: {
          disconnect(): void;
        } | null = null;
        // Lazy import avoids a module cycle (realtime transport maps proto
        // events through this module's mappers).
        void import("../realtime/remote.ts")
          .then(({ createRemoteRealtime }) => {
            if (closed) return;
            handle = createRemoteRealtime({
              rooms,
              projects: projectIds,
              fetchGrant: (roomIds, ids) => getRealtimeGrant(roomIds, ids),
              callbacks: {
                onEvent: (event) => {
                  if (event.kind === "project.event") {
                    onEvent({ kind: "project", event: event.event });
                    return;
                  }
                  if (event.kind === "project.access") {
                    onEvent({
                      kind: "user",
                      event: {
                        version: 1,
                        type: "project_access_changed",
                        sentAtMs: event.atMs,
                        projectAccessChanged: {
                          projectId: event.projectId,
                          workspaceId: event.workspaceId,
                          access: event.access,
                          reason: event.reason,
                        },
                      },
                    });
                  }
                },
                onSubscribed: (channel) => hooks?.onSubscribed?.(channel),
              },
            });
          })
          .catch(() => {});
        return () => {
          closed = true;
          handle?.disconnect();
          handle = null;
        };
      },
      async sendTyping(req) {
        await rpc(() => clients().realtime.sendTyping({ roomId: req.roomId, typing: req.typing }));
        return {};
      },
      async getPresence(req) {
        const res = await rpc(() => clients().realtime.getPresence({ roomId: req.roomId }));
        return {
          roomId: res.roomId,
          userIds: res.userIds,
          updatedAtMs: parseBigInt(res.updatedAtMs),
        };
      },
    },
    search: {
      async searchMessages(req) {
        const res = await rpc(() =>
          clients().search.searchMessages({
            query: req.query,
            workspaceId: req.workspaceId ?? "",
            limit: req.limit ?? 0,
            cursor: req.cursor ?? "",
          }),
        );
        return mapSearchMessagesResponse(res);
      },
      async searchTasks(req) {
        const res = await rpc(() =>
          clients().search.searchTasks({
            query: req.query,
            workspaceId: req.workspaceId ?? "",
            projectId: req.projectId ?? "",
            limit: req.limit ?? 0,
            cursor: req.cursor ?? "",
          }),
        );
        return {
          tasks: res.hits.map(mapTaskSearchHit),
          ...(res.nextCursor ? { nextCursor: res.nextCursor } : {}),
        };
      },
    },
    workspaces: createRemoteWorkspacesApi(),
    projects: createRemoteProjectsApi(),
  } satisfies ChatApi;
}

/** Mint a short-lived Centrifugo connection + channel token bundle. */
export async function getRealtimeGrant(
  roomIds: string[],
  projectIds: string[] = [],
): Promise<{
  wsUrl: string;
  token: string;
  channelTokens: Record<string, string>;
  expiresAtMs: number;
}> {
  const res = await rpc(() =>
    clients().realtime.getRealtimeToken({ roomIds, projectIds }),
  );
  const channelTokens: Record<string, string> = {};
  for (const entry of res.channelTokens) channelTokens[entry.channel] = entry.token;
  return {
    wsUrl: res.wsUrl,
    token: res.token,
    channelTokens,
    expiresAtMs: parseBigInt(res.expiresAtMs),
  };
}

/** Upload bytes to a presigned RustFS URL returned by CreateUpload. */
export async function putUpload(
  upload: { uploadUrl: string; method: string; headers: Record<string, string> },
  file: Blob,
): Promise<void> {
  const res = await fetch(upload.uploadUrl, {
    method: upload.method || "PUT",
    headers: upload.headers,
    body: file,
  });
  if (!res.ok) {
    throw new ChatApiError("unavailable", `Upload failed (${res.status})`, { retryable: true });
  }
}

export type { WorkspaceDirectoryView };

/* ======================= project management (PM v1) ======================= */

function projectVisibilityToProto(v: string | undefined): ProjectVisibility {
  if (v === "workspace") return ProjectVisibility.WORKSPACE;
  if (v === "private") return ProjectVisibility.PRIVATE;
  return ProjectVisibility.UNSPECIFIED;
}

function projectStatusFromProto(v: ProjectStatus): "unspecified" | "active" | "archived" {
  if (v === ProjectStatus.ACTIVE) return "active";
  if (v === ProjectStatus.ARCHIVED) return "archived";
  return "unspecified";
}

function projectRoleFromProto(v: ProjectMemberRole): "unspecified" | "viewer" | "editor" | "lead" {
  if (v === ProjectMemberRole.VIEWER) return "viewer";
  if (v === ProjectMemberRole.EDITOR) return "editor";
  if (v === ProjectMemberRole.LEAD) return "lead";
  return "unspecified";
}

function projectRoleToProto(v: string): ProjectMemberRole {
  if (v === "viewer") return ProjectMemberRole.VIEWER;
  if (v === "editor") return ProjectMemberRole.EDITOR;
  if (v === "lead") return ProjectMemberRole.LEAD;
  return ProjectMemberRole.UNSPECIFIED;
}

function sectionKindFromProto(v: SectionKind): "unspecified" | "todo" | "in_progress" | "done" {
  if (v === SectionKind.TODO) return "todo";
  if (v === SectionKind.IN_PROGRESS) return "in_progress";
  if (v === SectionKind.DONE) return "done";
  return "unspecified";
}

function sectionKindToProto(v: string): SectionKind {
  if (v === "todo") return SectionKind.TODO;
  if (v === "in_progress") return SectionKind.IN_PROGRESS;
  if (v === "done") return SectionKind.DONE;
  return SectionKind.UNSPECIFIED;
}

function taskPriorityFromProto(v: TaskPriority): Task["priority"] {
  switch (v) {
    case TaskPriority.LOW:
      return "low";
    case TaskPriority.MEDIUM:
      return "medium";
    case TaskPriority.HIGH:
      return "high";
    case TaskPriority.URGENT:
      return "urgent";
    default:
      return "none";
  }
}

function taskPriorityToProto(v: string | undefined): TaskPriority {
  switch (v) {
    case "low":
      return TaskPriority.LOW;
    case "medium":
      return TaskPriority.MEDIUM;
    case "high":
      return TaskPriority.HIGH;
    case "urgent":
      return TaskPriority.URGENT;
    default:
      return TaskPriority.NONE;
  }
}

function labelToneFromProto(v: LabelTone): Label["tone"] {
  switch (v) {
    case LabelTone.ACCENT:
      return "accent";
    case LabelTone.SUCCESS:
      return "success";
    case LabelTone.WARNING:
      return "warning";
    case LabelTone.DANGER:
      return "danger";
    default:
      return "neutral";
  }
}

function labelToneToProto(v: string): LabelTone {
  switch (v) {
    case "accent":
      return LabelTone.ACCENT;
    case "success":
      return LabelTone.SUCCESS;
    case "warning":
      return LabelTone.WARNING;
    case "danger":
      return LabelTone.DANGER;
    case "neutral":
      return LabelTone.NEUTRAL;
    default:
      return LabelTone.UNSPECIFIED;
  }
}

function taskLinkKindFromProto(v: TaskLinkKind): TaskLink["kind"] | "unspecified" {
  switch (v) {
    case TaskLinkKind.MESSAGE:
      return "message";
    case TaskLinkKind.ROOM:
      return "room";
    case TaskLinkKind.DOCUMENT_ROOM:
      return "document_room";
    case TaskLinkKind.FORUM_POST:
      return "forum_post";
    case TaskLinkKind.EXTERNAL_URL:
      return "external_url";
    default:
      return "unspecified";
  }
}

function taskLinkKindToProto(v: string): TaskLinkKind {
  switch (v) {
    case "message":
      return TaskLinkKind.MESSAGE;
    case "room":
      return TaskLinkKind.ROOM;
    case "document_room":
      return TaskLinkKind.DOCUMENT_ROOM;
    case "forum_post":
      return TaskLinkKind.FORUM_POST;
    case "external_url":
      return TaskLinkKind.EXTERNAL_URL;
    default:
      return TaskLinkKind.UNSPECIFIED;
  }
}

function notificationKindFromProto(v: NotificationKind): Notification["kind"] {
  switch (v) {
    case NotificationKind.ASSIGNED:
      return "assigned";
    case NotificationKind.MENTIONED:
      return "mentioned";
    case NotificationKind.COMMENTED:
      return "commented";
    case NotificationKind.COMPLETED:
      return "completed";
    case NotificationKind.PROJECT_ACCESS:
      return "project_access";
    default:
      return "unspecified";
  }
}

function projectEventTypeFromProto(v: ProjectEventType): ProjectEvent["type"] {
  switch (v) {
    case ProjectEventType.PROJECT_UPDATED:
      return "project_updated";
    case ProjectEventType.PROJECT_DELETED:
      return "project_deleted";
    case ProjectEventType.SECTION_CREATED:
      return "section_created";
    case ProjectEventType.SECTION_UPDATED:
      return "section_updated";
    case ProjectEventType.SECTION_DELETED:
      return "section_deleted";
    case ProjectEventType.LABEL_CREATED:
      return "label_created";
    case ProjectEventType.LABEL_UPDATED:
      return "label_updated";
    case ProjectEventType.LABEL_DELETED:
      return "label_deleted";
    case ProjectEventType.TASK_CREATED:
      return "task_created";
    case ProjectEventType.TASK_UPDATED:
      return "task_updated";
    case ProjectEventType.TASK_MOVED:
      return "task_moved";
    case ProjectEventType.TASK_DELETED:
      return "task_deleted";
    case ProjectEventType.COMMENT_CREATED:
      return "comment_created";
    case ProjectEventType.COMMENT_UPDATED:
      return "comment_updated";
    case ProjectEventType.COMMENT_DELETED:
      return "comment_deleted";
    default:
      return "unspecified";
  }
}

function taskStatusFilterToProto(v: string | undefined): TaskStatusFilter {
  if (v === "open") return TaskStatusFilter.OPEN;
  if (v === "completed") return TaskStatusFilter.COMPLETED;
  if (v === "all") return TaskStatusFilter.ALL;
  return TaskStatusFilter.UNSPECIFIED;
}

function taskSortToProto(v: string | undefined): TaskSort {
  if (v === "board") return TaskSort.BOARD;
  if (v === "due") return TaskSort.DUE;
  if (v === "priority") return TaskSort.PRIORITY;
  if (v === "updated") return TaskSort.UPDATED;
  return TaskSort.UNSPECIFIED;
}

export function mapProject(p: ProtoProject): Project {
  const visibility =
    p.visibility === ProjectVisibility.WORKSPACE
      ? "workspace"
      : p.visibility === ProjectVisibility.PRIVATE
        ? "private"
        : "workspace";
  return {
    id: p.id,
    workspaceId: p.workspaceId,
    key: p.key,
    name: p.name,
    descriptionMarkdown: p.descriptionMarkdown,
    visibility,
    leadId: p.leadId,
    status: projectStatusFromProto(p.status) === "archived" ? "archived" : "active",
    version: parseBigInt(p.version),
    activitySeq: parseBigInt(p.activitySeq),
    createdBy: p.createdBy,
    createdAt: isoOr(p.createdAt),
    updatedAt: isoOr(p.updatedAt),
    ...(p.archivedAt ? { archivedAt: iso(p.archivedAt) } : {}),
    ...(p.deletedAt ? { deletedAt: iso(p.deletedAt) } : {}),
    callerPermissions: permissionsFromBits(p.callerPermissions, {
      join:
        visibility === "workspace" &&
        p.callerPermissions !== 0 &&
        (p.callerPermissions & 2) === 0,
    }),
    openTaskCount: p.openTaskCount,
    memberCount: p.memberCount,
  };
}

export function mapProjectMember(m: ProtoProjectMember): ProjectMember {
  return {
    projectId: m.projectId,
    userId: m.userId,
    role: projectRoleFromProto(m.role) as ProjectMember["role"],
    joinedAt: isoOr(m.joinedAt),
    ...(m.displayName ? { displayName: m.displayName } : {}),
    ...(m.handle ? { handle: m.handle } : {}),
    ...(m.avatarUrl ? { avatarUrl: m.avatarUrl } : {}),
  };
}

export function mapProjectSection(s: ProtoProjectSection): ProjectSection {
  return {
    id: s.id,
    projectId: s.projectId,
    name: s.name,
    kind: sectionKindFromProto(s.kind) as ProjectSection["kind"],
    rank: s.rank,
    version: parseBigInt(s.version),
    createdAt: isoOr(s.createdAt),
    updatedAt: isoOr(s.updatedAt),
  };
}

export function mapLabel(l: ProtoLabel): Label {
  return {
    id: l.id,
    projectId: l.projectId,
    name: l.name,
    tone: labelToneFromProto(l.tone),
    version: parseBigInt(l.version),
    createdAt: isoOr(l.createdAt),
    updatedAt: isoOr(l.updatedAt),
  };
}

export function mapTask(t: ProtoTask): Task {
  return {
    id: t.id,
    projectId: t.projectId,
    projectKey: t.projectKey || undefined,
    sectionId: t.sectionId,
    number: parseBigInt(t.number),
    taskRef: t.taskRef || undefined,
    title: t.title,
    descriptionMarkdown: t.descriptionMarkdown,
    assigneeId: t.assigneeId || null,
    priority: taskPriorityFromProto(t.priority),
    dueDate: t.dueDate || null,
    labelIds: [...t.labelIds],
    createdBy: t.createdBy,
    completedAt: t.completedAt ? iso(t.completedAt) ?? null : null,
    rank: t.rank,
    version: parseBigInt(t.version),
    createdAt: isoOr(t.createdAt),
    updatedAt: isoOr(t.updatedAt),
    deletedAt: t.deletedAt ? iso(t.deletedAt) ?? null : null,
    watching: t.watching,
  };
}

export function mapChecklistItem(c: ProtoChecklistItem): ChecklistItem {
  const taskVersion = parseBigInt(c.taskVersion);
  return {
    id: c.id,
    taskId: c.taskId,
    text: c.text,
    done: c.done,
    rank: c.rank,
    version: parseBigInt(c.version),
    ...(taskVersion > 0 ? { taskVersion } : {}),
    createdAt: isoOr(c.createdAt),
    updatedAt: isoOr(c.updatedAt),
  };
}

export function mapTaskComment(c: ProtoTaskComment): TaskComment {
  return {
    id: c.id,
    taskId: c.taskId,
    authorId: c.authorId,
    authorName: c.authorDisplayName || undefined,
    authorHandle: c.authorHandle || undefined,
    bodyMarkdown: c.bodyMarkdown,
    clientCommentId: c.clientCommentId || undefined,
    version: parseBigInt(c.version),
    createdAt: isoOr(c.createdAt),
    updatedAt: iso(c.editedAt) ?? isoOr(c.createdAt),
    editedAt: iso(c.editedAt),
    deletedAt: iso(c.deletedAt),
    anonymous: !c.authorId,
  };
}

export function mapTaskAttachment(a: ProtoTaskAttachment): import("../../core/api/types").TaskAttachment {
  const att = a.attachment ? mapAttachment(a.attachment) : undefined;
  const attachmentId = att?.id ?? "";
  const taskVersion = parseBigInt(a.taskVersion);
  return {
    id: `${attachmentId}:${a.taskId}`,
    taskId: a.taskId,
    attachmentId,
    filename: att?.filename ?? "",
    mimeType: att?.contentType,
    sizeBytes: att?.size,
    url: att?.downloadUrl,
    addedBy: a.addedBy,
    createdAt: isoOr(a.createdAt),
    createdBy: a.addedBy,
    ...(taskVersion > 0 ? { taskVersion } : {}),
  };
}

export function mapTaskLink(l: ProtoTaskLink): TaskLink {
  const taskVersion = parseBigInt(l.taskVersion);
  return {
    id: l.id,
    taskId: l.taskId,
    kind: taskLinkKindFromProto(l.kind) as Exclude<TaskLink["kind"], "unspecified">,
    ...(l.refId ? { refId: l.refId } : {}),
    ...(l.url ? { url: l.url } : {}),
    accessible: l.accessible,
    ...(l.accessible && l.title ? { title: l.title } : {}),
    ...(l.accessible && l.snippet ? { snippet: l.snippet } : {}),
    createdBy: l.createdBy,
    createdAt: isoOr(l.createdAt),
    ...(taskVersion > 0 ? { taskVersion } : {}),
  };
}

export function mapProjectView(v: ProtoProjectView): ProjectView {
  const project = v.project ? mapProject(v.project) : undefined;
  if (!project) throw new ChatApiError("not_found", "Project not found");
  const callerPermissions = permissionsFromBits(v.callerPermissions, {
    join:
      project.visibility === "workspace" &&
      v.callerPermissions !== 0 &&
      (v.callerPermissions & 2) === 0 &&
      !v.members.some((m) => m.userId === project.leadId && false),
  });
  return {
    project: { ...project, callerPermissions },
    callerPermissions,
    sections: v.sections.map(mapProjectSection),
    labels: v.labels.map(mapLabel),
    members: v.members.map(mapProjectMember),
    activitySeq: parseBigInt(v.activitySeq),
    unreadNotificationCount: v.unreadNotificationCount,
  };
}

export function mapTaskDetail(d: ProtoTaskDetail): TaskDetail {
  if (!d.task) throw new ChatApiError("not_found", "Task not found");
  const task = mapTask(d.task);
  const labels = d.labels.map(mapLabel);
  return {
    ...task,
    labels,
    checklist: d.checklist.map(mapChecklistItem),
    links: d.links.map(mapTaskLink),
    attachments: d.attachments.map(mapTaskAttachment),
    watching: d.watching,
    callerPermissions: permissionsFromBits(d.callerPermissions, {
      archived: false,
    }),
    commentCount: d.commentCount,
    watcherCount: 0,
  };
}

export function mapProjectEvent(e: ProtoProjectEvent): ProjectEvent {
  const base: ProjectEvent = {
    version: e.version,
    projectId: e.projectId,
    seq: parseBigInt(e.seq),
    type: projectEventTypeFromProto(e.type),
    sentAtMs: parseBigInt(e.sentAtMs),
  };
  switch (e.payload.case) {
    case "project":
      return { ...base, project: mapProject(e.payload.value) };
    case "section":
      return { ...base, section: mapProjectSection(e.payload.value) };
    case "label":
      return { ...base, label: mapLabel(e.payload.value) };
    case "task":
      return { ...base, task: mapTask(e.payload.value) };
    case "comment":
      return { ...base, comment: mapTaskComment(e.payload.value) };
    case "taskDeleted": {
      const p = e.payload.value;
      return {
        ...base,
        taskDeleted: {
          taskId: p.taskId,
          projectId: p.projectId,
          version: parseBigInt(p.version),
          deletedAtMs: parseBigInt(p.deletedAtMs),
          deletedAt: new Date(parseBigInt(p.deletedAtMs)).toISOString(),
        },
      };
    }
    case "sectionDeleted": {
      const p = e.payload.value;
      return {
        ...base,
        sectionDeleted: {
          id: p.id,
          projectId: p.projectId,
          version: parseBigInt(p.version),
          ...(p.targetSectionId ? { targetSectionId: p.targetSectionId } : {}),
        },
      };
    }
    case "labelDeleted": {
      const p = e.payload.value;
      return {
        ...base,
        labelDeleted: { id: p.id, projectId: p.projectId, version: parseBigInt(p.version) },
      };
    }
    default:
      return base;
  }
}

export function mapNotification(n: ProtoNotification): Notification {
  return {
    id: n.id,
    userId: n.userId,
    workspaceId: n.workspaceId,
    kind: notificationKindFromProto(n.kind),
    projectId: n.projectId,
    ...(n.taskId ? { taskId: n.taskId } : {}),
    ...(n.commentId ? { commentId: n.commentId } : {}),
    actorId: n.actorId,
    createdAt: isoOr(n.createdAt),
    ...(n.readAt ? { readAt: iso(n.readAt) } : {}),
    version: parseBigInt(n.version),
  };
}

export function mapTaskSearchHit(hit: ProtoTaskSearchHit): TaskSearchHit {
  const task = hit.task ? mapTask(hit.task) : undefined;
  if (!task) {
    return {
      id: "",
      projectId: "",
      projectKey: hit.projectKey,
      sectionId: "",
      number: 0,
      title: "",
      descriptionMarkdown: "",
      assigneeId: null,
      priority: "none",
      dueDate: null,
      labelIds: [],
      createdBy: "",
      completedAt: null,
      rank: "",
      version: 0,
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString(),
      projectName: hit.projectName,
      score: hit.score,
      snippet: hit.snippet,
    };
  }
  return {
    ...task,
    projectKey: hit.projectKey || task.projectKey || "",
    projectName: hit.projectName || undefined,
    score: hit.score,
    snippet: hit.snippet || undefined,
  };
}

function mapProjectSnapshot(s: ProtoProjectSnapshot) {
  return {
    project: s.project ? mapProject(s.project) : undefined,
    sections: s.sections.map(mapProjectSection),
    labels: s.labels.map(mapLabel),
  };
}

function optionalTimestamp(value: string | undefined): Timestamp | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : timestampFromDate(date);
}

export function createRemoteProjectsApi(): ProjectApi {
  return {
    async createProject(req) {
      const res = await rpc(() =>
        clients().projects.createProject({
          clientRequestId: req.clientRequestId,
          workspaceId: req.workspaceId,
          name: req.name,
          key: req.key ?? "",
          descriptionMarkdown: req.descriptionMarkdown ?? "",
          visibility: projectVisibilityToProto(req.visibility),
        }),
      );
      return mapProject(res);
    },
    async getProject(req) {
      const res = await rpc(() => clients().projects.getProject({ projectId: req.projectId }));
      return mapProjectView(res);
    },
    async listProjects(req) {
      const res = await rpc(() =>
        clients().projects.listProjects({
          workspaceId: req.workspaceId,
          includeArchived: req.includeArchived ?? false,
          cursor: req.cursor ?? "",
          limit: req.limit ?? 0,
        }),
      );
      return {
        projects: res.projects.map(mapProject),
        ...(res.nextCursor ? { nextCursor: res.nextCursor } : {}),
      };
    },
    async updateProject(req) {
      const res = await rpc(() =>
        clients().projects.updateProject({
          projectId: req.projectId,
          baseVersion: BigInt(req.baseVersion),
          clientRequestId: req.clientRequestId,
          ...(req.name !== undefined ? { name: req.name } : {}),
          ...(req.descriptionMarkdown !== undefined
            ? { descriptionMarkdown: req.descriptionMarkdown }
            : {}),
          ...(req.visibility !== undefined
            ? { visibility: projectVisibilityToProto(req.visibility) }
            : {}),
          ...(req.leadId !== undefined ? { leadId: req.leadId } : {}),
        }),
      );
      return mapProject(res);
    },
    async archiveProject(req) {
      const res = await rpc(() =>
        clients().projects.archiveProject({
          projectId: req.projectId,
          baseVersion: BigInt(req.baseVersion),
          clientRequestId: req.clientRequestId,
        }),
      );
      return mapProject(res);
    },
    async unarchiveProject(req) {
      const res = await rpc(() =>
        clients().projects.unarchiveProject({
          projectId: req.projectId,
          baseVersion: BigInt(req.baseVersion),
          clientRequestId: req.clientRequestId,
        }),
      );
      return mapProject(res);
    },
    async deleteProject(req) {
      await rpc(() =>
        clients().projects.deleteProject({
          projectId: req.projectId,
          baseVersion: BigInt(req.baseVersion),
          clientRequestId: req.clientRequestId,
          confirmKey: req.confirmKey,
        }),
      );
      return {};
    },
    async joinProject(req) {
      const res = await rpc(() =>
        clients().projects.joinProject({
          projectId: req.projectId,
          clientRequestId: req.clientRequestId,
        }),
      );
      return mapProjectMember(res);
    },
    async listProjectMembers(req) {
      const res = await rpc(() =>
        clients().projects.listProjectMembers({ projectId: req.projectId }),
      );
      return { members: res.members.map(mapProjectMember) };
    },
    async setProjectMember(req) {
      const res = await rpc(() =>
        clients().projects.setProjectMember({
          projectId: req.projectId,
          userId: req.userId,
          role: projectRoleToProto(req.role),
          clientRequestId: req.clientRequestId,
        }),
      );
      return mapProjectMember(res);
    },
    async removeProjectMember(req) {
      await rpc(() =>
        clients().projects.removeProjectMember({
          projectId: req.projectId,
          userId: req.userId,
          clientRequestId: req.clientRequestId,
        }),
      );
      return {};
    },
    async createSection(req) {
      const res = await rpc(() =>
        clients().projects.createSection({
          projectId: req.projectId,
          name: req.name,
          kind: sectionKindToProto(req.kind),
          afterSectionId: req.afterSectionId ?? "",
          clientRequestId: req.clientRequestId,
        }),
      );
      return mapProjectSection(res);
    },
    async updateSection(req) {
      const res = await rpc(() =>
        clients().projects.updateSection({
          sectionId: req.sectionId,
          baseVersion: BigInt(req.baseVersion),
          clientRequestId: req.clientRequestId,
          ...(req.name !== undefined ? { name: req.name } : {}),
          ...(req.kind !== undefined ? { kind: sectionKindToProto(req.kind) } : {}),
        }),
      );
      return mapProjectSection(res);
    },
    async moveSection(req) {
      const res = await rpc(() =>
        clients().projects.moveSection({
          sectionId: req.sectionId,
          baseVersion: BigInt(req.baseVersion),
          clientRequestId: req.clientRequestId,
          afterSectionId: req.afterSectionId ?? "",
        }),
      );
      return mapProjectSection(res);
    },
    async deleteSection(req) {
      await rpc(() =>
        clients().projects.deleteSection({
          sectionId: req.sectionId,
          baseVersion: BigInt(req.baseVersion),
          clientRequestId: req.clientRequestId,
          targetSectionId: req.targetSectionId ?? "",
        }),
      );
      return {};
    },
    async createLabel(req) {
      const res = await rpc(() =>
        clients().projects.createLabel({
          projectId: req.projectId,
          name: req.name,
          tone: labelToneToProto(req.tone),
          clientRequestId: req.clientRequestId,
        }),
      );
      return mapLabel(res);
    },
    async updateLabel(req) {
      const res = await rpc(() =>
        clients().projects.updateLabel({
          labelId: req.labelId,
          baseVersion: BigInt(req.baseVersion),
          clientRequestId: req.clientRequestId,
          ...(req.name !== undefined ? { name: req.name } : {}),
          ...(req.tone !== undefined ? { tone: labelToneToProto(req.tone) } : {}),
        }),
      );
      return mapLabel(res);
    },
    async deleteLabel(req) {
      await rpc(() =>
        clients().projects.deleteLabel({
          labelId: req.labelId,
          clientRequestId: req.clientRequestId,
        }),
      );
      return {};
    },
    async createTask(req) {
      const res = await rpc(() =>
        clients().projects.createTask({
          clientRequestId: req.clientRequestId,
          clientTaskId: req.clientTaskId ?? "",
          projectId: req.projectId,
          sectionId: req.sectionId ?? "",
          title: req.title,
          descriptionMarkdown: req.descriptionMarkdown ?? "",
          assigneeId: req.assigneeId ?? "",
          priority: taskPriorityToProto(req.priority),
          dueDate: req.dueDate ?? "",
          labelIds: req.labelIds ?? [],
        }),
      );
      return mapTask(res);
    },
    async getTask(req) {
      const res = await rpc(() => clients().projects.getTask({ taskId: req.taskId }));
      return mapTaskDetail(res);
    },
    async listTasks(req) {
      const res = await rpc(() =>
        clients().projects.listTasks({
          projectId: req.projectId,
          sectionId: req.sectionId ?? "",
          assigneeId: req.assigneeId ?? "",
          labelId: req.labelId ?? "",
          ...(req.priority !== undefined
            ? { priority: taskPriorityToProto(req.priority) }
            : {}),
          status: taskStatusFilterToProto(req.status),
          dueBefore: req.dueBefore ?? "",
          dueAfter: req.dueAfter ?? "",
          sort: taskSortToProto(req.sort),
          cursor: req.cursor ?? "",
          limit: req.limit ?? 0,
        }),
      );
      return {
        tasks: res.tasks.map(mapTask),
        ...(res.nextCursor ? { nextCursor: res.nextCursor } : {}),
      };
    },
    async listMyTasks(req) {
      const res = await rpc(() =>
        clients().projects.listMyTasks({
          workspaceId: req.workspaceId ?? "",
          status: taskStatusFilterToProto(req.status),
          cursor: req.cursor ?? "",
          limit: req.limit ?? 0,
        }),
      );
      return {
        tasks: res.tasks.map(mapTask),
        ...(res.nextCursor ? { nextCursor: res.nextCursor } : {}),
      };
    },
    async updateTask(req) {
      const res = await rpc(() =>
        clients().projects.updateTask({
          taskId: req.taskId,
          baseVersion: BigInt(req.baseVersion),
          clientRequestId: req.clientRequestId,
          ...(req.title !== undefined ? { title: req.title } : {}),
          ...(req.descriptionMarkdown !== undefined
            ? { descriptionMarkdown: req.descriptionMarkdown }
            : {}),
          ...(req.assigneeId !== undefined && req.assigneeId !== null
            ? { assigneeId: req.assigneeId }
            : {}),
          clearAssignee: req.clearAssignee ?? req.assigneeId === null,
          ...(req.priority !== undefined
            ? { priority: taskPriorityToProto(req.priority) }
            : {}),
          ...(req.dueDate !== undefined && req.dueDate !== null
            ? { dueDate: req.dueDate }
            : {}),
          clearDueDate: req.clearDueDate ?? req.dueDate === null,
          labelIds: req.labelIds ?? [],
          clearLabels: req.clearLabels ?? false,
        }),
      );
      return mapTask(res);
    },
    async moveTask(req) {
      const res = await rpc(() =>
        clients().projects.moveTask({
          taskId: req.taskId,
          baseVersion: BigInt(req.baseVersion),
          clientRequestId: req.clientRequestId,
          targetSectionId: req.targetSectionId,
          afterTaskId: req.afterTaskId ?? "",
        }),
      );
      return mapTask(res);
    },
    async deleteTask(req) {
      await rpc(() =>
        clients().projects.deleteTask({
          taskId: req.taskId,
          baseVersion: BigInt(req.baseVersion),
          clientRequestId: req.clientRequestId,
        }),
      );
      return {};
    },
    async toggleTaskWatch(req) {
      const res = await rpc(() =>
        clients().projects.toggleTaskWatch({
          taskId: req.taskId,
          watching: req.watching,
          clientRequestId: req.clientRequestId,
        }),
      );
      return { taskId: res.taskId, watching: res.watching };
    },
    async addChecklistItem(req) {
      const res = await rpc(() =>
        clients().projects.addChecklistItem({
          taskId: req.taskId,
          text: req.text,
          clientRequestId: req.clientRequestId,
        }),
      );
      return mapChecklistItem(res);
    },
    async updateChecklistItem(req) {
      const res = await rpc(() =>
        clients().projects.updateChecklistItem({
          itemId: req.itemId,
          baseVersion: BigInt(req.baseVersion),
          clientRequestId: req.clientRequestId,
          ...(req.text !== undefined ? { text: req.text } : {}),
          ...(req.done !== undefined ? { done: req.done } : {}),
        }),
      );
      return mapChecklistItem(res);
    },
    async deleteChecklistItem(req) {
      const res = await rpc(() =>
        clients().projects.deleteChecklistItem({
          itemId: req.itemId,
          baseVersion: BigInt(req.baseVersion),
          clientRequestId: req.clientRequestId,
        }),
      );
      const taskVersion = parseBigInt(res.taskVersion);
      return taskVersion > 0 ? { taskVersion } : {};
    },
    async listTaskComments(req) {
      const res = await rpc(() =>
        clients().projects.listTaskComments({
          taskId: req.taskId,
          cursor: req.cursor ?? "",
          limit: req.limit ?? 0,
        }),
      );
      return {
        comments: res.comments.map(mapTaskComment),
        ...(res.nextCursor ? { nextCursor: res.nextCursor } : {}),
      };
    },
    async createTaskComment(req) {
      const res = await rpc(() =>
        clients().projects.createTaskComment({
          taskId: req.taskId,
          bodyMarkdown: req.bodyMarkdown,
          clientCommentId: req.clientCommentId ?? "",
          clientRequestId: req.clientRequestId,
        }),
      );
      return mapTaskComment(res);
    },
    async updateTaskComment(req) {
      const res = await rpc(() =>
        clients().projects.updateTaskComment({
          commentId: req.commentId,
          baseVersion: BigInt(req.baseVersion),
          clientRequestId: req.clientRequestId,
          bodyMarkdown: req.bodyMarkdown,
        }),
      );
      return mapTaskComment(res);
    },
    async deleteTaskComment(req) {
      const res = await rpc(() =>
        clients().projects.deleteTaskComment({
          commentId: req.commentId,
          baseVersion: BigInt(req.baseVersion),
          clientRequestId: req.clientRequestId,
        }),
      );
      return mapTaskComment(res);
    },
    async bindTaskAttachment(req) {
      const res = await rpc(() =>
        clients().projects.bindTaskAttachment({
          taskId: req.taskId,
          attachmentId: req.attachmentId,
          clientRequestId: req.clientRequestId,
        }),
      );
      return mapTaskAttachment(res);
    },
    async unbindTaskAttachment(req) {
      const res = await rpc(() =>
        clients().projects.unbindTaskAttachment({
          taskId: req.taskId,
          attachmentId: req.attachmentId,
          clientRequestId: req.clientRequestId,
        }),
      );
      const taskVersion = parseBigInt(res.taskVersion);
      return taskVersion > 0 ? { taskVersion } : {};
    },
    async addTaskLink(req) {
      const res = await rpc(() =>
        clients().projects.addTaskLink({
          taskId: req.taskId,
          kind: taskLinkKindToProto(req.kind),
          refId: req.refId ?? "",
          url: req.url ?? "",
          clientRequestId: req.clientRequestId,
        }),
      );
      return mapTaskLink(res);
    },
    async removeTaskLink(req) {
      const res = await rpc(() =>
        clients().projects.removeTaskLink({
          linkId: req.linkId,
          clientRequestId: req.clientRequestId,
        }),
      );
      const taskVersion = parseBigInt(res.taskVersion);
      return taskVersion > 0 ? { taskVersion } : {};
    },
    async createTaskFromMessage(req) {
      const res = await rpc(() =>
        clients().projects.createTaskFromMessage({
          messageId: req.messageId,
          projectId: req.projectId,
          sectionId: req.sectionId ?? "",
          clientRequestId: req.clientRequestId,
          clientTaskId: req.clientTaskId ?? "",
        }),
      );
      return mapTask(res);
    },
    async resolveTaskRefs(req) {
      const res = await rpc(() =>
        clients().projects.resolveTaskRefs({ taskIds: req.taskIds }),
      );
      return {
        results: res.results.map((r) => {
          const task = r.task ? mapTask(r.task) : undefined;
          return {
            taskId: r.taskId,
            accessible: r.accessible,
            ...(task
              ? {
                  task,
                  projectId: task.projectId,
                  projectKey: task.projectKey,
                  number: task.number,
                  taskRef: task.taskRef,
                  title: task.title,
                  completed: !!task.completedAt,
                  assigneeId: task.assigneeId,
                  dueDate: task.dueDate,
                  priority: task.priority,
                }
              : {}),
          };
        }),
      };
    },
    async syncProject(req) {
      const res = await rpc(() =>
        clients().projects.syncProject({
          projectId: req.projectId,
          afterSeq: BigInt(req.afterSeq),
          limit: req.limit ?? 0,
        }),
      );
      const snapshot = res.snapshot ? mapProjectSnapshot(res.snapshot) : undefined;
      return {
        events: res.events.map(mapProjectEvent),
        nextSeq: parseBigInt(res.nextSeq),
        hasMore: res.hasMore,
        fullSnapshot: res.fullSnapshot,
        ...(snapshot?.project
          ? {
              snapshot: {
                project: snapshot.project,
                sections: snapshot.sections,
                labels: snapshot.labels,
              },
            }
          : {}),
      };
    },
    async listNotifications(req) {
      const res = await rpc(() =>
        clients().projects.listNotifications({
          workspaceId: req.workspaceId ?? "",
          unreadOnly: req.unreadOnly ?? false,
          cursor: req.cursor ?? "",
          limit: req.limit ?? 0,
        }),
      );
      return {
        notifications: res.notifications.map(mapNotification),
        unreadCount: res.unreadCount,
        ...(res.nextCursor ? { nextCursor: res.nextCursor } : {}),
      };
    },
    async markNotificationsRead(req) {
      const through = optionalTimestamp(req.throughCreatedAt);
      const res = await rpc(() =>
        clients().projects.markNotificationsRead({
          ids: req.ids ?? [],
          all: req.all ?? false,
          ...(through ? { throughCreatedAt: through } : {}),
        }),
      );
      return { unreadCount: res.unreadCount };
    },
  };
}
