/* Framework-agnostic, proto-shaped client API contracts.
 * Field names are camelCase versions of proto/chat/v1/*.proto; timestamps are
 * ISO-8601 strings, int64 ms/seq remain numbers. Pure TS, no Qwik/DOM. */
import type { AppearancePreferences } from "../appearance/preferences";
import type { WorkspaceState } from "../permissions/types";
import type {
  AddChecklistItemRequest,
  AddTaskLinkRequest,
  ArchiveProjectRequest,
  BindTaskAttachmentRequest,
  ChecklistItem,
  CreateLabelRequest,
  CreateProjectRequest,
  CreateSectionRequest,
  CreateTaskCommentRequest,
  CreateTaskFromMessageRequest,
  CreateTaskRequest,
  DeleteChecklistItemRequest,
  DeleteLabelRequest,
  DeleteProjectRequest,
  DeleteSectionRequest,
  DeleteTaskCommentRequest,
  DeleteTaskRequest,
  GetProjectRequest,
  GetTaskRequest,
  JoinProjectRequest,
  Label,
  ListMyTasksRequest,
  ListMyTasksResponse,
  ListNotificationsRequest,
  ListNotificationsResponse,
  ListProjectMembersRequest,
  ListProjectMembersResponse,
  ListProjectsRequest,
  ListProjectsResponse,
  ListTaskCommentsRequest,
  ListTaskCommentsResponse,
  ListTasksRequest,
  ListTasksResponse,
  MarkNotificationsReadRequest,
  MoveSectionRequest,
  MoveTaskRequest,
  NotificationSummary,
  NotificationsSummary,
  Project,
  ProjectAccessChanged,
  ProjectEvent,
  ProjectMember,
  ProjectSection,
  ProjectView,
  RemoveProjectMemberRequest,
  RemoveTaskLinkRequest,
  ResolveTaskRefsRequest,
  ResolveTaskRefsResponse,
  SearchTasksRequest,
  SearchTasksResponse,
  SetProjectMemberRequest,
  SyncProjectRequest,
  SyncProjectResponse,
  Task,
  TaskAttachment,
  TaskComment,
  TaskDetail,
  TaskLink,
  TaskVersionedResponse,
  TaskWatchState,
  ToggleTaskWatchRequest,
  UnbindTaskAttachmentRequest,
  UpdateChecklistItemRequest,
  UpdateLabelRequest,
  UpdateProjectRequest,
  UpdateSectionRequest,
  UpdateTaskCommentRequest,
  UpdateTaskRequest,
} from "../projects/types";

export type { AppearancePreferences };
export type * from "../projects/types";

/* ---------------- common enums ---------------- */

export type RoomKind = "unspecified" | "group" | "direct" | "forum" | "document";
export type MemberRole = "member" | "admin" | "owner";
export type PresenceStatus = "online" | "idle" | "dnd" | "offline";
export type MessageKind = "text" | "image" | "file" | "audio" | "system";
export type AttachmentStatus = "pending" | "ready" | "deleted";
export type AuthMethod = "password" | "passkey" | "oidc";
export type MfaMethod = "totp" | "recovery_code";
export type PasskeyPurpose = "login" | "step_up";
export type ForumTargetType = "post" | "comment";
export type ForumVoteValue = "up" | "down" | "none";
export type ForumPostSort = "top" | "new";
export type EventType =
  | "message_created"
  | "message_updated"
  | "message_deleted"
  | "room_updated"
  | "forum_post_created"
  | "forum_post_updated"
  | "forum_post_deleted"
  | "forum_comment_created"
  | "forum_comment_updated"
  | "forum_comment_deleted"
  | "forum_vote_updated"
  | "document_updated";
export type UserEventType =
  | "read_state_updated"
  | "session_revoked"
  | "membership_changed"
  | "notification_summary"
  | "project_access_changed";

/* ---------------- users + auth ---------------- */

export interface User {
  id: string;
  handle: string;
  displayName: string;
  avatarUrl?: string;
  createdAt?: string;
  team?: string;
  /** Own profile only (GetMe); omitted for other users/events. */
  email?: string;
  emailVerified?: boolean;
  mfaEnabled?: boolean;
  /** Preview-only presence labels (not part of proto User). */
  presence?: PresenceStatus;
  statusNote?: string;
}

export interface SessionGrant {
  token: string;
  sessionId: string;
  expiresAt: string;
  user: User;
  authMethod: AuthMethod;
  mfaVerified: boolean;
  emailVerified: boolean;
  stepUpExpiresAt?: string;
}

export interface MfaChallenge {
  challengeToken: string;
  expiresAt: string;
  methods: MfaMethod[];
}

export interface AuthResult {
  session?: SessionGrant;
  mfa?: MfaChallenge;
}

export interface PasskeyInfo {
  id: string;
  name: string;
  transports: string[];
  backupEligible: boolean;
  backupState: boolean;
  createdAt: string;
  lastUsedAt?: string;
}

export interface IdentityInfo {
  provider: string;
  email?: string;
  emailVerified: boolean;
  createdAt: string;
}

export interface OidcProviderInfo {
  id: string;
  displayName: string;
}

export interface MfaStatus {
  totpEnabled: boolean;
  recoveryCodesRemaining: number;
  stepUpExpiresAt?: string;
}

export interface StepUpGrant {
  stepUpExpiresAt: string;
}

export interface SessionInfo {
  id: string;
  deviceId: string;
  deviceName?: string;
  userAgent?: string;
  authMethod: AuthMethod;
  mfaVerified: boolean;
  createdAt: string;
  lastUsedAt?: string;
  expiresAt: string;
  current: boolean;
}

export interface RegisterEmailRequest {
  email: string;
  password: string;
  handle: string;
  displayName?: string;
}

export interface RegisterEmailResponse {
  /** Mock convenience; proto response is empty (no account enumeration). */
  userId?: string;
  /** Mock convenience for verification flows; omitted in production shape. */
  verificationToken?: string;
}

export interface LoginEmailRequest {
  email: string;
  password: string;
  deviceId: string;
  deviceName?: string;
}

export interface VerifyEmailRequest {
  token: string;
}

export interface VerifyEmailResponse {
  userId?: string;
}

export interface ResendVerificationEmailRequest {
  email: string;
}

export interface ResendVerificationEmailResponse {
  /** Mock convenience only. */
  verificationToken?: string;
}

export interface RequestPasswordResetRequest {
  email: string;
}

export interface RequestPasswordResetResponse {
  /** Mock convenience only. */
  resetToken?: string;
}

export interface ResetPasswordRequest {
  token: string;
  newPassword: string;
}

/** Proto empty response payload. */
export type EmptyResponse = Record<string, never>;

export type ResetPasswordResponse = EmptyResponse;

export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}

export type ChangePasswordResponse = EmptyResponse;

export interface BeginPasskeyRegistrationRequest {
  name?: string;
}

export interface BeginPasskeyRegistrationResponse {
  ceremonyId: string;
  publicKeyOptionsJson: string;
  expiresAt: string;
}

export interface FinishPasskeyRegistrationRequest {
  ceremonyId: string;
  credentialJson: string;
  name?: string;
}

export interface BeginPasskeyAssertionRequest {
  purpose: PasskeyPurpose;
  deviceId?: string;
  deviceName?: string;
}

export interface BeginPasskeyAssertionResponse {
  ceremonyId: string;
  publicKeyOptionsJson: string;
  expiresAt: string;
}

export interface FinishPasskeyAssertionRequest {
  ceremonyId: string;
  credentialJson: string;
}

export interface PasskeyAssertionResult {
  auth?: AuthResult;
  stepUp?: StepUpGrant;
}

export type ListPasskeysRequest = EmptyResponse;

export interface ListPasskeysResponse {
  passkeys: PasskeyInfo[];
}

export interface DeletePasskeyRequest {
  passkeyId: string;
}

export type DeletePasskeyResponse = EmptyResponse;

export type ListOidcProvidersRequest = EmptyResponse;

export interface ListOidcProvidersResponse {
  providers: OidcProviderInfo[];
}

export interface ExchangeAuthCodeRequest {
  code: string;
  deviceId: string;
  deviceName?: string;
}

export interface BeginOidcLinkRequest {
  providerId: string;
}

export interface BeginOidcLinkResponse {
  startUrl: string;
}

export interface UnlinkOidcIdentityRequest {
  providerId: string;
}

export type UnlinkOidcIdentityResponse = EmptyResponse;

export type ListIdentitiesRequest = EmptyResponse;

export interface ListIdentitiesResponse {
  identities: IdentityInfo[];
}

export interface CompleteMfaRequest {
  challengeToken: string;
  method: MfaMethod;
  code: string;
}

export type GetMfaStatusRequest = EmptyResponse;

export type BeginTotpEnrollmentRequest = EmptyResponse;

export interface BeginTotpEnrollmentResponse {
  ceremonyId: string;
  otpauthUri: string;
  secretBase32: string;
  expiresAt: string;
}

export interface ConfirmTotpEnrollmentRequest {
  ceremonyId: string;
  code: string;
}

export interface ConfirmTotpEnrollmentResponse {
  recoveryCodes: string[];
}

export interface DisableTotpRequest {
  method: MfaMethod;
  code: string;
}

export type DisableTotpResponse = EmptyResponse;

export interface RegenerateRecoveryCodesRequest {
  method: MfaMethod;
  code: string;
}

export interface RegenerateRecoveryCodesResponse {
  recoveryCodes: string[];
}

export type StepUpProof =
  | { kind: "password"; password: string }
  | { kind: "totp"; code: string }
  | { kind: "recovery_code"; code: string };

export interface StepUpRequest {
  proof: StepUpProof;
}

export interface StepUpResponse {
  stepUpExpiresAt: string;
}

/* ---------------- sessions + preferences ---------------- */

export type GetMeRequest = EmptyResponse;

export type RefreshSessionRequest = EmptyResponse;

export interface RefreshSessionResponse {
  token: string;
  expiresAt: string;
}

export type LogoutRequest = EmptyResponse;

export type LogoutResponse = EmptyResponse;

export type LogoutAllRequest = EmptyResponse;

export type LogoutAllResponse = EmptyResponse;

export type ListSessionsRequest = EmptyResponse;

export interface ListSessionsResponse {
  sessions: SessionInfo[];
}

export interface RevokeSessionRequest {
  sessionId: string;
}

export type RevokeSessionResponse = EmptyResponse;

export interface UserPreferences {
  appearance: AppearancePreferences;
  version: number;
  updatedAt?: string;
}

export type GetPreferencesRequest = EmptyResponse;

export interface UpdatePreferencesRequest {
  appearance: AppearancePreferences;
  expectedVersion: number;
  clientRequestId: string;
}

/* ---------------- rooms + read state ---------------- */

export interface Room {
  id: string;
  kind: RoomKind;
  name: string;
  topic: string;
  ownerId: string;
  lastSeq: number;
  lastActivityAtMs: number;
  createdAt: string;
  /** Local mock convenience: member ids + per-user read state. */
  memberIds?: string[];
  unread?: number;
  mentions?: number;
  muted?: boolean;
}

export interface RoomMember {
  roomId: string;
  userId: string;
  role: MemberRole;
  joinedAt: string;
}

export interface ReadState {
  roomId: string;
  userId: string;
  lastReadSeq: number;
  updatedAt: string;
}

export interface CreateRoomRequest {
  kind: RoomKind;
  name: string;
  topic?: string;
  memberIds?: string[];
  clientRequestId?: string;
  /** Workspace scope (defaults to caller's active workspace when omitted). */
  workspaceId?: string;
}

export interface ListRoomsRequest {
  pageSize?: number;
  cursor?: string;
  /** Workspace filter (omitted = all caller rooms). */
  workspaceId?: string;
}

export interface ListRoomsResponse {
  rooms: Room[];
  readStates: ReadState[];
  nextCursor?: string;
}

export interface GetRoomRequest {
  roomId: string;
}

export interface JoinRoomRequest {
  roomId: string;
  clientRequestId?: string;
}

export interface LeaveRoomRequest {
  roomId: string;
  clientRequestId?: string;
}

export type LeaveRoomResponse = EmptyResponse;

export interface MarkReadRequest {
  roomId: string;
  upToSeq: number;
}

export interface GetReadStatesRequest {
  roomIds: string[];
}

export interface GetReadStatesResponse {
  readStates: ReadState[];
}

/* ---------------- messages ---------------- */

export interface Attachment {
  id: string;
  filename: string;
  contentType: string;
  size: number;
  status: AttachmentStatus;
  downloadUrl: string;
  width?: number;
  height?: number;
  createdAt: string;
  kind?: "image" | "file" | "voice";
  durationMs?: number;
  /** Client mock upload progress 0..100 while pending. */
  progress?: number;
}

export interface Reaction {
  emoji: string;
  count: number;
  mine?: boolean;
}

export interface ToggleMessageReactionRequest {
  messageId: string;
  emoji: string;
}

export interface ToggleMessageReactionResponse {
  message: Message;
}

export interface Message {
  id: string;
  roomId: string;
  roomSeq: number;
  senderId: string;
  clientMessageId: string;
  kind: MessageKind;
  text: string;
  attachments: Attachment[];
  replyToMessageId?: string;
  createdAt: string;
  editedAt?: string;
  deletedAt?: string;
  /** Preview extensions for reactions/pinning. */
  reactions?: Reaction[];
  pinned?: boolean;
}

export interface SendMessageRequest {
  roomId: string;
  clientMessageId: string;
  kind?: MessageKind;
  text: string;
  attachmentIds?: string[];
  replyToMessageId?: string;
}

export interface EditMessageRequest {
  messageId: string;
  text: string;
  clientRequestId?: string;
}

export interface DeleteMessageRequest {
  messageId: string;
  clientRequestId?: string;
}

export type DeleteMessageResponse = EmptyResponse;

export interface GetHistoryRequest {
  roomId: string;
  afterSeq?: number;
  beforeSeq?: number;
  limit?: number;
}

export interface GetHistoryResponse {
  messages: Message[];
  hasMore: boolean;
  firstSeq: number;
  lastSeq: number;
}

/** Mock/preview message moderation helpers (no proto RPC; local action parity). */
export interface PinMessageRequest {
  messageId: string;
  pinned: boolean;
  clientRequestId?: string;
}

export interface PinMessageResponse {
  message: Message;
}

/* ---------------- forum ---------------- */

export interface ForumPost {
  id: string;
  roomId: string;
  roomSeq: number;
  authorId: string;
  clientPostId: string;
  title: string;
  body: string;
  score: number;
  upvotes: number;
  downvotes: number;
  myVote: ForumVoteValue;
  commentCount: number;
  pinned: boolean;
  tags: string[];
  createdAt: string;
  editedAt?: string;
  deletedAt?: string;
}

export interface ForumComment {
  id: string;
  roomId: string;
  postId: string;
  roomSeq: number;
  authorId: string;
  clientCommentId: string;
  parentCommentId: string;
  depth: number;
  body: string;
  score: number;
  upvotes: number;
  downvotes: number;
  myVote: ForumVoteValue;
  replyCount: number;
  createdAt: string;
  editedAt?: string;
  deletedAt?: string;
}

export interface ListForumPostsRequest {
  roomId: string;
  sort?: ForumPostSort;
  cursor?: string;
  limit?: number;
}

export interface ListForumPostsResponse {
  posts: ForumPost[];
  nextCursor?: string;
}

export interface CreateForumPostRequest {
  roomId: string;
  clientPostId: string;
  title: string;
  body: string;
  tags?: string[];
}

export interface CreateForumPostResponse {
  post: ForumPost;
}

export interface DeleteForumPostRequest {
  postId: string;
  clientRequestId?: string;
}

export type DeleteForumPostResponse = EmptyResponse;

export interface UpdateForumPostRequest {
  postId: string;
  title: string;
  body: string;
  tags?: string[];
  clientRequestId?: string;
}

export interface UpdateForumPostResponse {
  post: ForumPost;
}

export interface ListForumCommentsRequest {
  postId: string;
  parentCommentId?: string;
  cursor?: string;
  limit?: number;
}

export interface ListForumCommentsResponse {
  comments: ForumComment[];
  nextCursor?: string;
}

export interface CreateForumCommentRequest {
  postId: string;
  parentCommentId?: string;
  clientCommentId: string;
  body: string;
}

export interface CreateForumCommentResponse {
  comment: ForumComment;
}

export interface DeleteForumCommentRequest {
  commentId: string;
  clientRequestId?: string;
}

export type DeleteForumCommentResponse = EmptyResponse;

export interface UpdateForumCommentRequest {
  commentId: string;
  body: string;
  clientRequestId?: string;
}

export interface UpdateForumCommentResponse {
  comment: ForumComment;
}

export interface SetForumVoteRequest {
  targetType: ForumTargetType;
  targetId: string;
  value: ForumVoteValue;
}

export interface ForumVoteResult {
  score: number;
  upvotes: number;
  downvotes: number;
  myVote: ForumVoteValue;
}

/* ---------------- documents ---------------- */

export interface Document {
  roomId: string;
  title: string;
  bodyMarkdown: string;
  revision: number;
  updatedBy: string;
  updatedAt: string;
  createdAt: string;
}

export interface GetDocumentRequest {
  roomId: string;
}

export interface GetDocumentResponse {
  document: Document;
}

export interface UpdateDocumentRequest {
  roomId: string;
  baseRevision: number;
  title: string;
  bodyMarkdown: string;
}

export interface UpdateDocumentResponse {
  document: Document;
}

/* ---------------- attachments ---------------- */

export interface CreateUploadRequest {
  filename: string;
  contentType: string;
  size: number;
  roomId?: string;
}

export interface CreateUploadResponse {
  attachmentId: string;
  uploadUrl: string;
  method: string;
  headers: Record<string, string>;
  expiresAt: string;
}

export interface CompleteUploadRequest {
  attachmentId: string;
}

/* ---------------- realtime payloads ---------------- */

export interface StreamReady {
  rooms: string[];
  readyAtMs: number;
}

export interface RoomEvent {
  version: number;
  type: EventType;
  roomId: string;
  roomSeq: number;
  createdAtMs: number;
  message?: Message;
  messageId?: string;
  room?: Room;
  post?: ForumPost;
  postId?: string;
  comment?: ForumComment;
  commentId?: string;
  document?: Document;
  vote?: ForumVoteResult & { targetType: ForumTargetType; targetId: string };
}

export interface TypingEvent {
  roomId: string;
  userId: string;
  typing: boolean;
  sentAtMs: number;
}

export interface SessionRevoked {
  sessionId: string;
  reason: string;
}

export interface RoomMembershipChanged {
  roomId: string;
  roomEvent: "joined" | "left" | "removed";
  userId?: string;
}

export interface UserEvent {
  version: number;
  type: UserEventType;
  sentAtMs: number;
  readState?: ReadState;
  sessionRevoked?: SessionRevoked;
  membershipChanged?: RoomMembershipChanged;
  notificationSummary?: NotificationSummary;
  projectAccessChanged?: ProjectAccessChanged;
}

export interface PresenceEvent {
  roomId: string;
  userIds: string[];
  updatedAtMs: number;
}

export type RealtimeEvent =
  | { kind: "ready"; ready: StreamReady }
  | { kind: "room"; event: RoomEvent }
  | { kind: "typing"; event: TypingEvent }
  | { kind: "user"; event: UserEvent }
  | { kind: "presence"; event: PresenceEvent }
  | { kind: "project"; event: ProjectEvent }
  | { kind: "heartbeat"; timestampMs: number };

export interface RealtimeSubscription {
  rooms: string[];
  onEvent: (event: RealtimeEvent) => void;
}

export interface SendTypingRequest {
  roomId: string;
  typing: boolean;
}

export type SendTypingResponse = EmptyResponse;

export interface GetPresenceRequest {
  roomId: string;
}

export interface GetPresenceResponse {
  roomId: string;
  userIds: string[];
  updatedAtMs: number;
}

/* ---------------- API client surfaces ---------------- */

export interface AuthApi {
  registerEmail(req: RegisterEmailRequest): Promise<RegisterEmailResponse>;
  loginEmail(req: LoginEmailRequest): Promise<AuthResult>;
  verifyEmail(req: VerifyEmailRequest): Promise<VerifyEmailResponse>;
  resendVerificationEmail(
    req: ResendVerificationEmailRequest,
  ): Promise<ResendVerificationEmailResponse>;
  requestPasswordReset(req: RequestPasswordResetRequest): Promise<RequestPasswordResetResponse>;
  resetPassword(req: ResetPasswordRequest): Promise<ResetPasswordResponse>;
  changePassword(req: ChangePasswordRequest): Promise<ChangePasswordResponse>;
  beginPasskeyRegistration(
    req?: BeginPasskeyRegistrationRequest,
  ): Promise<BeginPasskeyRegistrationResponse>;
  finishPasskeyRegistration(req: FinishPasskeyRegistrationRequest): Promise<PasskeyInfo>;
  beginPasskeyAssertion(
    req: BeginPasskeyAssertionRequest,
  ): Promise<BeginPasskeyAssertionResponse>;
  finishPasskeyAssertion(
    req: FinishPasskeyAssertionRequest,
  ): Promise<PasskeyAssertionResult>;
  listPasskeys(req?: ListPasskeysRequest): Promise<ListPasskeysResponse>;
  deletePasskey(req: DeletePasskeyRequest): Promise<DeletePasskeyResponse>;
  listOidcProviders(req?: ListOidcProvidersRequest): Promise<ListOidcProvidersResponse>;
  exchangeAuthCode(req: ExchangeAuthCodeRequest): Promise<AuthResult>;
  beginOidcLink(req: BeginOidcLinkRequest): Promise<BeginOidcLinkResponse>;
  unlinkOidcIdentity(req: UnlinkOidcIdentityRequest): Promise<UnlinkOidcIdentityResponse>;
  listIdentities(req?: ListIdentitiesRequest): Promise<ListIdentitiesResponse>;
  completeMfa(req: CompleteMfaRequest): Promise<AuthResult>;
  getMfaStatus(req?: GetMfaStatusRequest): Promise<MfaStatus>;
  beginTotpEnrollment(req?: BeginTotpEnrollmentRequest): Promise<BeginTotpEnrollmentResponse>;
  confirmTotpEnrollment(
    req: ConfirmTotpEnrollmentRequest,
  ): Promise<ConfirmTotpEnrollmentResponse>;
  disableTotp(req: DisableTotpRequest): Promise<DisableTotpResponse>;
  regenerateRecoveryCodes(
    req: RegenerateRecoveryCodesRequest,
  ): Promise<RegenerateRecoveryCodesResponse>;
  stepUp(req: StepUpRequest): Promise<StepUpResponse>;
}

export interface SessionApi {
  getMe(req?: GetMeRequest): Promise<User>;
  refreshSession(req?: RefreshSessionRequest): Promise<RefreshSessionResponse>;
  logout(req?: LogoutRequest): Promise<LogoutResponse>;
  logoutAll(req?: LogoutAllRequest): Promise<LogoutAllResponse>;
  listSessions(req?: ListSessionsRequest): Promise<ListSessionsResponse>;
  revokeSession(req: RevokeSessionRequest): Promise<RevokeSessionResponse>;
  getPreferences(req?: GetPreferencesRequest): Promise<UserPreferences>;
  updatePreferences(req: UpdatePreferencesRequest): Promise<UserPreferences>;
}

export interface RoomApi {
  createRoom(req: CreateRoomRequest): Promise<Room>;
  listRooms(req?: ListRoomsRequest): Promise<ListRoomsResponse>;
  getRoom(req: GetRoomRequest): Promise<Room>;
  joinRoom(req: JoinRoomRequest): Promise<RoomMember>;
  leaveRoom(req: LeaveRoomRequest): Promise<LeaveRoomResponse>;
  markRead(req: MarkReadRequest): Promise<ReadState>;
  getReadStates(req: GetReadStatesRequest): Promise<GetReadStatesResponse>;
}

export interface MessageApi {
  sendMessage(req: SendMessageRequest): Promise<Message>;
  editMessage(req: EditMessageRequest): Promise<Message>;
  deleteMessage(req: DeleteMessageRequest): Promise<DeleteMessageResponse>;
  getHistory(req: GetHistoryRequest): Promise<GetHistoryResponse>;
  /** Reaction toggle RPC (caller-accurate mine). */
  toggleMessageReaction(req: ToggleMessageReactionRequest): Promise<ToggleMessageReactionResponse>;
  /** Pin/unpin RPC (desired final state; idempotent). */
  pinMessage(req: PinMessageRequest): Promise<PinMessageResponse>;
}

export interface ForumApi {
  listForumPosts(req: ListForumPostsRequest): Promise<ListForumPostsResponse>;
  createForumPost(req: CreateForumPostRequest): Promise<CreateForumPostResponse>;
  updateForumPost(req: UpdateForumPostRequest): Promise<UpdateForumPostResponse>;
  deleteForumPost(req: DeleteForumPostRequest): Promise<DeleteForumPostResponse>;
  listForumComments(req: ListForumCommentsRequest): Promise<ListForumCommentsResponse>;
  createForumComment(req: CreateForumCommentRequest): Promise<CreateForumCommentResponse>;
  updateForumComment(req: UpdateForumCommentRequest): Promise<UpdateForumCommentResponse>;
  deleteForumComment(req: DeleteForumCommentRequest): Promise<DeleteForumCommentResponse>;
  setForumVote(req: SetForumVoteRequest): Promise<ForumVoteResult>;
}

export interface DocumentApi {
  getDocument(req: GetDocumentRequest): Promise<GetDocumentResponse>;
  updateDocument(req: UpdateDocumentRequest): Promise<UpdateDocumentResponse>;
}

export interface AttachmentApi {
  createUpload(req: CreateUploadRequest): Promise<CreateUploadResponse>;
  completeUpload(req: CompleteUploadRequest): Promise<Attachment>;
}

export interface RealtimeSubscriptionHooks {
  /** Fired when a channel subscription becomes active (including reconnects). */
  onSubscribed?(channel: string): void;
}

export interface RealtimeApi {
  subscribe(
    rooms: string[],
    onEvent: (event: RealtimeEvent) => void,
    projectIds?: string[],
    hooks?: RealtimeSubscriptionHooks,
  ): () => void;
  sendTyping(req: SendTypingRequest): Promise<SendTypingResponse>;
  getPresence(req: GetPresenceRequest): Promise<GetPresenceResponse>;
}

/* ---------------- search ---------------- */

export interface SearchMessagesRequest {
  /** Keyword query; supports Japanese via Lindera/IPADIC tokenization. */
  query: string;
  /** Optional filter: caller's-joined rooms in this workspace only. */
  workspaceId?: string;
  /** Default 25, max 50. */
  limit?: number;
  /** Opaque offset cursor from a previous response. */
  cursor?: string;
}

export interface MessageSearchHit {
  message: Message;
  /** BM25 relevance score (higher = better). */
  score: number;
  roomName: string;
  /** Plain-text excerpt around the match (message.text stays full text). */
  snippet: string;
}

export interface SearchMessagesResponse {
  hits: MessageSearchHit[];
  nextCursor?: string;
  tookMs: number;
}

export interface SearchApi {
  searchMessages(req: SearchMessagesRequest): Promise<SearchMessagesResponse>;
  /** PM task search (docs/13 §5.3); requires workspace visibility filtering. */
  searchTasks?(req: SearchTasksRequest): Promise<SearchTasksResponse>;
}

/* ---------------- project management (docs/13 §6) ---------------- */

/** Proto-shaped `ProjectService` client surface; field names mirror
 * proto/chat/v1/chat.proto (camelCase, ISO timestamps, numbers for int64). */
export interface ProjectApi {
  createProject(req: CreateProjectRequest): Promise<Project>;
  getProject(req: GetProjectRequest): Promise<ProjectView>;
  listProjects(req: ListProjectsRequest): Promise<ListProjectsResponse>;
  updateProject(req: UpdateProjectRequest): Promise<Project>;
  archiveProject(req: ArchiveProjectRequest): Promise<Project>;
  unarchiveProject(req: ArchiveProjectRequest): Promise<Project>;
  deleteProject(req: DeleteProjectRequest): Promise<EmptyResponse>;
  joinProject(req: JoinProjectRequest): Promise<ProjectMember>;
  listProjectMembers(req: ListProjectMembersRequest): Promise<ListProjectMembersResponse>;
  setProjectMember(req: SetProjectMemberRequest): Promise<ProjectMember>;
  removeProjectMember(req: RemoveProjectMemberRequest): Promise<EmptyResponse>;

  createSection(req: CreateSectionRequest): Promise<ProjectSection>;
  updateSection(req: UpdateSectionRequest): Promise<ProjectSection>;
  moveSection(req: MoveSectionRequest): Promise<ProjectSection>;
  deleteSection(req: DeleteSectionRequest): Promise<EmptyResponse>;
  createLabel(req: CreateLabelRequest): Promise<Label>;
  updateLabel(req: UpdateLabelRequest): Promise<Label>;
  deleteLabel(req: DeleteLabelRequest): Promise<EmptyResponse>;

  createTask(req: CreateTaskRequest): Promise<Task>;
  getTask(req: GetTaskRequest): Promise<TaskDetail>;
  listTasks(req: ListTasksRequest): Promise<ListTasksResponse>;
  listMyTasks(req: ListMyTasksRequest): Promise<ListMyTasksResponse>;
  updateTask(req: UpdateTaskRequest): Promise<Task>;
  moveTask(req: MoveTaskRequest): Promise<Task>;
  deleteTask(req: DeleteTaskRequest): Promise<EmptyResponse>;
  toggleTaskWatch(req: ToggleTaskWatchRequest): Promise<TaskWatchState>;

  addChecklistItem(req: AddChecklistItemRequest): Promise<ChecklistItem>;
  updateChecklistItem(req: UpdateChecklistItemRequest): Promise<ChecklistItem>;
  deleteChecklistItem(req: DeleteChecklistItemRequest): Promise<TaskVersionedResponse>;
  listTaskComments(req: ListTaskCommentsRequest): Promise<ListTaskCommentsResponse>;
  createTaskComment(req: CreateTaskCommentRequest): Promise<TaskComment>;
  updateTaskComment(req: UpdateTaskCommentRequest): Promise<TaskComment>;
  deleteTaskComment(req: DeleteTaskCommentRequest): Promise<TaskComment>;
  bindTaskAttachment(req: BindTaskAttachmentRequest): Promise<TaskAttachment>;
  unbindTaskAttachment(req: UnbindTaskAttachmentRequest): Promise<TaskVersionedResponse>;
  addTaskLink(req: AddTaskLinkRequest): Promise<TaskLink>;
  removeTaskLink(req: RemoveTaskLinkRequest): Promise<TaskVersionedResponse>;

  createTaskFromMessage(req: CreateTaskFromMessageRequest): Promise<Task>;
  resolveTaskRefs(req: ResolveTaskRefsRequest): Promise<ResolveTaskRefsResponse>;
  syncProject(req: SyncProjectRequest): Promise<SyncProjectResponse>;

  listNotifications(req: ListNotificationsRequest): Promise<ListNotificationsResponse>;
  markNotificationsRead(req: MarkNotificationsReadRequest): Promise<NotificationsSummary>;
}

/* ---------------- workspaces (company/workspace directory extension) ---------------- */

export type WorkspaceTone = "accent" | "success" | "warning" | "danger" | "neutral";
export type WorkspaceChannelKind = "text" | "voice" | "forum" | "document" | "dm";

export interface Workspace {
  id: string;
  name: string;
  initials: string;
  tone: WorkspaceTone;
  domain: string;
  inviteCode: string;
  ownerId: string;
  createdAt: string;
  /** Caller's workspace role from WorkspaceService (owner/admin/member). */
  role?: MemberRole;
  memberCount?: number;
  unread?: boolean;
}

export interface WorkspaceChannel {
  id: string;
  workspaceId: string;
  name: string;
  kind: WorkspaceChannelKind;
  topic: string;
  category: string;
  memberIds: string[];
  createdBy: string;
  createdAt: string;
  unread?: number;
  mentions?: number;
  muted?: boolean;
}

export interface WorkspaceDirectoryView {
  workspaces: Workspace[];
  activeWorkspaceId: string;
  channels: WorkspaceChannel[];
  /** Mock convenience: per-workspace member/role/invite/audit state (permissions shape). */
  access?: Record<string, WorkspaceState>;
}

export interface GetWorkspaceAccessRequest {
  workspaceId: string;
}

export interface UpdateWorkspaceAccessRequest {
  workspaceId: string;
  state: WorkspaceState;
}

export interface WorkspaceAccessResponse {
  workspaceId: string;
  state: WorkspaceState;
}

export interface WorkspaceMutationResponse extends WorkspaceDirectoryView {
  workspace?: Workspace;
  channel?: WorkspaceChannel;
  created?: boolean;
}

export interface SelectWorkspaceRequest {
  workspaceId: string;
}

export interface CreateWorkspaceRequest {
  name: string;
  initials?: string;
  clientRequestId?: string;
}

export interface UpdateWorkspaceGeneralRequest {
  workspaceId: string;
  name: string;
  icon: string;
  domain: string;
  inviteCode: string;
}

export interface RenameWorkspaceRequest {
  workspaceId: string;
  name: string;
}

export interface DeleteWorkspaceRequest {
  workspaceId: string;
}

export interface CreateWorkspaceChannelRequest {
  workspaceId: string;
  name: string;
  kind?: Exclude<WorkspaceChannelKind, "dm"> | "text" | "voice" | "forum" | "document";
  topic?: string;
  category?: string;
  clientRequestId?: string;
}

export interface OpenWorkspaceDmRequest {
  workspaceId: string;
  userId: string;
  userName?: string;
  clientRequestId?: string;
}

export interface WorkspaceApi {
  list(req?: EmptyResponse): Promise<WorkspaceDirectoryView>;
  select(req: SelectWorkspaceRequest): Promise<WorkspaceDirectoryView>;
  create(req: CreateWorkspaceRequest): Promise<WorkspaceMutationResponse>;
  updateGeneral(req: UpdateWorkspaceGeneralRequest): Promise<WorkspaceMutationResponse>;
  rename(req: RenameWorkspaceRequest): Promise<WorkspaceMutationResponse>;
  deleteWorkspace(req: DeleteWorkspaceRequest): Promise<WorkspaceMutationResponse>;
  createChannel(req: CreateWorkspaceChannelRequest): Promise<WorkspaceMutationResponse>;
  openDirectMessage(req: OpenWorkspaceDmRequest): Promise<WorkspaceMutationResponse>;
  getAccess(req: GetWorkspaceAccessRequest): Promise<WorkspaceAccessResponse>;
  updateAccess(req: UpdateWorkspaceAccessRequest): Promise<WorkspaceAccessResponse>;
  reset(req?: EmptyResponse): Promise<WorkspaceDirectoryView>;
}

/** Complete mockable client surface consumed by UI/data adapters. */
export interface ChatApi {
  auth: AuthApi;
  session: SessionApi;
  rooms: RoomApi;
  messages: MessageApi;
  forum: ForumApi;
  documents: DocumentApi;
  attachments: AttachmentApi;
  realtime: RealtimeApi;
  search: SearchApi;
  workspaces: WorkspaceApi;
  projects: ProjectApi;
}

/** Alias used by transports/tests. */
export type MockBackend = ChatApi;

/** Stable machine error reasons (docs/10-limits-and-errors.md). */
export type ApiErrorReason =
  | "unauthenticated"
  | "permission_denied"
  | "not_found"
  | "already_exists"
  | "invalid_argument"
  | "failed_precondition"
  | "preference_version_conflict"
  | "email_not_verified"
  | "invalid_credentials"
  | "invalid_code"
  | "step_up_required"
  | "rate_limited"
  | "unavailable"
  | "not_implemented"
  | "internal"
  | (string & {});

/** Plain wire-shape error payload (proto ErrorInfo + transport status). */
export interface ApiErrorShape {
  reason: ApiErrorReason;
  message: string;
  field?: string;
  retryable?: boolean;
  retryAfterMs?: number;
  limit?: number;
  currentRevision?: number;
  stepUpMaxAgeS?: number;
  providerId?: string;
  action?: string;
  /** HTTP/Connect code name, e.g. "unauthenticated", "failed_precondition". */
  code?: string;
}
