/* Real ConnectRPC backend adapter. Implements the existing `ChatApi` surface
 * (core/api/types.ts) over generated protobuf-es v2 clients + Connect-Web.
 * Pure TS, SSR-safe at module load (no window/localStorage until called). */
import { createClient, ConnectError, Code } from "@connectrpc/connect";
import { createConnectTransport } from "@connectrpc/connect-web";
import { timestampDate, type Timestamp } from "@bufbuild/protobuf/wkt";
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
  MessageKind,
  MessageService,
  MfaMethod,
  RoomKind,
  RoomService,
  SearchService,
  SessionService,
  WorkspaceService,
  type AuthResult as ProtoAuthResult,
  type Attachment as ProtoAttachment,
  type Document as ProtoDocument,
  type ForumComment as ProtoForumComment,
  type ForumPost as ProtoForumPost,
  type Message as ProtoMessage,
  type MessageSearchHit as ProtoMessageSearchHit,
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
  defaultChannelCategory,
  isWorkspaceTone,
} from "../../core/workspace/index";
import { normalizeWorkspaceState } from "../../core/permissions/index";
import type { WorkspaceState } from "../../core/permissions/types";
import type {
  Attachment,
  AuthResult,
  ChatApi,
  Document,
  ForumComment,
  ForumPost,
  ForumVoteResult,
  Message,
  MessageSearchHit,
  ReadState,
  Room,
  RoomKind as ApiRoomKind,
  User,
  Workspace,
  WorkspaceApi,
  WorkspaceChannel,
  WorkspaceChannelKind,
  WorkspaceDirectoryView,
  WorkspaceMutationResponse,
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

function workspaceChannelKind(kind: RoomKind): WorkspaceChannelKind {
  switch (kind) {
    case RoomKind.DIRECT:
      return "dm";
    case RoomKind.FORUM:
      return "forum";
    case RoomKind.DOCUMENT:
      return "document";
    default:
      return "text";
  }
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
  const kind = workspaceChannelKind(room.kind);
  return {
    id: room.id,
    workspaceId: room.workspaceId || fallbackWorkspaceId,
    name: room.name,
    kind,
    topic: room.topic,
    category: defaultChannelCategory(kind),
    memberIds: [],
    createdBy: room.ownerId,
    createdAt: isoOr(room.createdAt),
  };
}

async function listWorkspaceChannels(workspaceId: string): Promise<WorkspaceChannel[]> {
  const channels: WorkspaceChannel[] = [];
  let cursor = "";
  for (let page = 0; page < 100; page += 1) {
    const res = await workspaceRpc(() =>
      clients().rooms.listRooms({
        pageSize: 200,
        cursor,
        workspaceId,
      }),
    );
    for (const room of res.rooms) channels.push(mapWorkspaceChannel(room, workspaceId));
    if (!res.nextCursor || res.nextCursor === cursor) break;
    cursor = res.nextCursor;
  }
  return channels;
}

async function fetchWorkspaceDirectory(): Promise<WorkspaceDirectoryView> {
  const res = await workspaceRpc(() => clients().workspaces.listWorkspaces({}));
  const workspaces = res.workspaces.map(mapWorkspace);
  const workspaceIds = new Set(workspaces.map((workspace) => workspace.id));
  const channelsByWorkspace = await Promise.all(
    workspaces.map((workspace) => listWorkspaceChannels(workspace.id)),
  );
  const channels = channelsByWorkspace
    .flat()
    .filter((channel) => workspaceIds.has(channel.workspaceId));
  const activeWorkspaceId = workspaceIds.has(res.activeWorkspaceId)
    ? res.activeWorkspaceId
    : (workspaces[0]?.id ?? "");
  return { workspaces, activeWorkspaceId, channels };
}

function createRemoteWorkspacesApi(): WorkspaceApi {
  const accessCache = new Map<string, WorkspaceState>();

  const withWorkspace = async (
    workspace: ProtoWorkspace | undefined,
  ): Promise<WorkspaceMutationResponse> => {
    const view = await fetchWorkspaceDirectory();
    return {
      ...view,
      ...(workspace ? { workspace: mapWorkspace(workspace) } : {}),
    };
  };

  return {
    list: () => fetchWorkspaceDirectory(),
    async select(req) {
      const res = await workspaceRpc(() =>
        clients().workspaces.selectWorkspace({ workspaceId: req.workspaceId }),
      );
      const view = await withWorkspace(res.workspace);
      return {
        ...view,
        activeWorkspaceId: res.activeWorkspaceId || view.activeWorkspaceId,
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
      const view = await withWorkspace(res.workspace);
      const channelId = res.workspace?.id ?? view.workspace?.id ?? "";
      const channel = res.generalChannel
        ? mapWorkspaceChannel(res.generalChannel, channelId)
        : undefined;
      return {
        ...view,
        ...(channel ? { channel } : {}),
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
      return withWorkspace(res.workspace);
    },
    async rename(req) {
      const res = await workspaceRpc(() =>
        clients().workspaces.renameWorkspace({
          workspaceId: req.workspaceId,
          name: req.name,
        }),
      );
      return withWorkspace(res.workspace);
    },
    async deleteWorkspace(req) {
      const removed = await workspaceRpc(() =>
        clients().workspaces.getWorkspace({ workspaceId: req.workspaceId }),
      );
      const res = await workspaceRpc(() =>
        clients().workspaces.deleteWorkspace({ workspaceId: req.workspaceId }),
      );
      const view = await withWorkspace(removed);
      return {
        ...view,
        activeWorkspaceId: res.activeWorkspaceId || view.activeWorkspaceId,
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
      const view = await fetchWorkspaceDirectory();
      const mapped = mapWorkspaceChannel(room, req.workspaceId);
      const channel = view.channels.find((item) => item.id === mapped.id) ?? mapped;
      return { ...view, channel, created: true };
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
      const view = await fetchWorkspaceDirectory();
      const mapped = mapWorkspaceChannel(room, req.workspaceId);
      const channel = view.channels.find((item) => item.id === mapped.id) ?? mapped;
      return { ...view, channel, created: true };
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
      return fetchWorkspaceDirectory();
    },
  };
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
      subscribe() {
        // Durable catch-up comes from GetHistory hydration; live Centrifugo
        // WebSocket delivery is wired separately when available.
        return () => {};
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
    },
    workspaces: createRemoteWorkspacesApi(),
  } satisfies ChatApi;
}

/** Mint a short-lived Centrifugo connection + channel token bundle. */
export async function getRealtimeGrant(roomIds: string[]): Promise<{
  wsUrl: string;
  token: string;
  channelTokens: Record<string, string>;
  expiresAtMs: number;
}> {
  const res = await rpc(() => clients().realtime.getRealtimeToken({ roomIds }));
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
