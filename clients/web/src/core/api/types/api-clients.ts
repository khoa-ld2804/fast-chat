/* RPC client surface interfaces grouped by domain, plus the aggregate ChatApi. */

import type {
  SearchTasksRequest,
  SearchTasksResponse,
} from "../../projects/types";
import type {
  BeginOidcLinkRequest,
  BeginOidcLinkResponse,
  BeginPasskeyAssertionRequest,
  BeginPasskeyAssertionResponse,
  BeginPasskeyRegistrationRequest,
  BeginPasskeyRegistrationResponse,
  BeginTotpEnrollmentRequest,
  BeginTotpEnrollmentResponse,
  ChangePasswordRequest,
  ChangePasswordResponse,
  CompleteMfaRequest,
  ConfirmTotpEnrollmentRequest,
  ConfirmTotpEnrollmentResponse,
  DeletePasskeyRequest,
  DeletePasskeyResponse,
  DisableTotpRequest,
  DisableTotpResponse,
  ExchangeAuthCodeRequest,
  FinishPasskeyAssertionRequest,
  FinishPasskeyRegistrationRequest,
  GetMfaStatusRequest,
  ListIdentitiesRequest,
  ListIdentitiesResponse,
  ListOidcProvidersRequest,
  ListOidcProvidersResponse,
  ListPasskeysRequest,
  ListPasskeysResponse,
  LoginEmailRequest,
  RegisterEmailRequest,
  RegisterEmailResponse,
  RegenerateRecoveryCodesRequest,
  RegenerateRecoveryCodesResponse,
  RequestPasswordResetRequest,
  RequestPasswordResetResponse,
  ResendVerificationEmailRequest,
  ResendVerificationEmailResponse,
  ResetPasswordRequest,
  ResetPasswordResponse,
  StepUpRequest,
  StepUpResponse,
  UnlinkOidcIdentityRequest,
  UnlinkOidcIdentityResponse,
  VerifyEmailRequest,
  VerifyEmailResponse,
  AuthResult,
  MfaStatus,
  PasskeyAssertionResult,
  PasskeyInfo,
  User,
} from "./auth";
import type { Attachment } from "./messages";
import type {
  CompleteUploadRequest,
  CreateUploadRequest,
  CreateUploadResponse,
} from "./attachments";
import type { EmptyResponse } from "./common";
import type {
  CreateForumCommentRequest,
  CreateForumCommentResponse,
  CreateForumPostRequest,
  CreateForumPostResponse,
  DeleteForumCommentRequest,
  DeleteForumCommentResponse,
  DeleteForumPostRequest,
  DeleteForumPostResponse,
  ForumVoteResult,
  ListForumCommentsRequest,
  ListForumCommentsResponse,
  ListForumPostsRequest,
  ListForumPostsResponse,
  SetForumVoteRequest,
  UpdateForumCommentRequest,
  UpdateForumCommentResponse,
  UpdateForumPostRequest,
  UpdateForumPostResponse,
} from "./forum";
import type {
  DeleteMessageRequest,
  DeleteMessageResponse,
  EditMessageRequest,
  GetHistoryRequest,
  GetHistoryResponse,
  Message,
  PinMessageRequest,
  PinMessageResponse,
  SendMessageRequest,
  ToggleMessageReactionRequest,
  ToggleMessageReactionResponse,
} from "./messages";
import type { ProjectApi } from "./projects-api";
import type {
  GetPresenceRequest,
  GetPresenceResponse,
  RealtimeEvent,
  SendTypingRequest,
  SendTypingResponse,
} from "./realtime";
import type {
  CreateRoomRequest,
  GetReadStatesRequest,
  GetReadStatesResponse,
  GetRoomRequest,
  JoinRoomRequest,
  LeaveRoomRequest,
  LeaveRoomResponse,
  ListRoomsRequest,
  ListRoomsResponse,
  MarkReadRequest,
  ReadState,
  Room,
  RoomMember,
} from "./rooms";
import type { SearchMessagesRequest, SearchMessagesResponse } from "./search";
import type {
  GetMeRequest,
  GetPreferencesRequest,
  ListSessionsRequest,
  ListSessionsResponse,
  LogoutAllRequest,
  LogoutAllResponse,
  LogoutRequest,
  LogoutResponse,
  RefreshSessionRequest,
  RefreshSessionResponse,
  RevokeSessionRequest,
  RevokeSessionResponse,
  UpdatePreferencesRequest,
  UserPreferences,
} from "./sessions";
import type {
  CreateWorkspaceChannelRequest,
  CreateWorkspaceRequest,
  DeleteWorkspaceRequest,
  GetWorkspaceAccessRequest,
  OpenWorkspaceDmRequest,
  RenameWorkspaceRequest,
  SelectWorkspaceRequest,
  UpdateWorkspaceAccessRequest,
  UpdateWorkspaceGeneralRequest,
  WorkspaceAccessResponse,
  WorkspaceDirectoryView,
  WorkspaceMutationResponse,
} from "./workspaces";
import type {
  GetDocumentRequest,
  GetDocumentResponse,
  UpdateDocumentRequest,
  UpdateDocumentResponse,
} from "./documents";

export interface AuthApi {
  registerEmail(req: RegisterEmailRequest): Promise<RegisterEmailResponse>;
  loginEmail(req: LoginEmailRequest): Promise<AuthResult>;
  verifyEmail(req: VerifyEmailRequest): Promise<VerifyEmailResponse>;
  resendVerificationEmail(
    req: ResendVerificationEmailRequest,
  ): Promise<ResendVerificationEmailResponse>;
  requestPasswordReset(
    req: RequestPasswordResetRequest,
  ): Promise<RequestPasswordResetResponse>;
  resetPassword(req: ResetPasswordRequest): Promise<ResetPasswordResponse>;
  changePassword(req: ChangePasswordRequest): Promise<ChangePasswordResponse>;
  beginPasskeyRegistration(
    req?: BeginPasskeyRegistrationRequest,
  ): Promise<BeginPasskeyRegistrationResponse>;
  finishPasskeyRegistration(
    req: FinishPasskeyRegistrationRequest,
  ): Promise<PasskeyInfo>;
  beginPasskeyAssertion(
    req: BeginPasskeyAssertionRequest,
  ): Promise<BeginPasskeyAssertionResponse>;
  finishPasskeyAssertion(
    req: FinishPasskeyAssertionRequest,
  ): Promise<PasskeyAssertionResult>;
  listPasskeys(req?: ListPasskeysRequest): Promise<ListPasskeysResponse>;
  deletePasskey(req: DeletePasskeyRequest): Promise<DeletePasskeyResponse>;
  listOidcProviders(
    req?: ListOidcProvidersRequest,
  ): Promise<ListOidcProvidersResponse>;
  exchangeAuthCode(req: ExchangeAuthCodeRequest): Promise<AuthResult>;
  beginOidcLink(req: BeginOidcLinkRequest): Promise<BeginOidcLinkResponse>;
  unlinkOidcIdentity(
    req: UnlinkOidcIdentityRequest,
  ): Promise<UnlinkOidcIdentityResponse>;
  listIdentities(req?: ListIdentitiesRequest): Promise<ListIdentitiesResponse>;
  completeMfa(req: CompleteMfaRequest): Promise<AuthResult>;
  getMfaStatus(req?: GetMfaStatusRequest): Promise<MfaStatus>;
  beginTotpEnrollment(
    req?: BeginTotpEnrollmentRequest,
  ): Promise<BeginTotpEnrollmentResponse>;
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
  toggleMessageReaction(
    req: ToggleMessageReactionRequest,
  ): Promise<ToggleMessageReactionResponse>;
  /** Pin/unpin RPC (desired final state; idempotent). */
  pinMessage(req: PinMessageRequest): Promise<PinMessageResponse>;
}

export interface ForumApi {
  listForumPosts(req: ListForumPostsRequest): Promise<ListForumPostsResponse>;
  createForumPost(
    req: CreateForumPostRequest,
  ): Promise<CreateForumPostResponse>;
  updateForumPost(
    req: UpdateForumPostRequest,
  ): Promise<UpdateForumPostResponse>;
  deleteForumPost(
    req: DeleteForumPostRequest,
  ): Promise<DeleteForumPostResponse>;
  listForumComments(
    req: ListForumCommentsRequest,
  ): Promise<ListForumCommentsResponse>;
  createForumComment(
    req: CreateForumCommentRequest,
  ): Promise<CreateForumCommentResponse>;
  updateForumComment(
    req: UpdateForumCommentRequest,
  ): Promise<UpdateForumCommentResponse>;
  deleteForumComment(
    req: DeleteForumCommentRequest,
  ): Promise<DeleteForumCommentResponse>;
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

export interface SearchApi {
  searchMessages(req: SearchMessagesRequest): Promise<SearchMessagesResponse>;
  /** PM task search (docs/13 §5.3); requires workspace visibility filtering. */
  searchTasks?(req: SearchTasksRequest): Promise<SearchTasksResponse>;
}

export interface WorkspaceApi {
  list(req?: EmptyResponse): Promise<WorkspaceDirectoryView>;
  select(req: SelectWorkspaceRequest): Promise<WorkspaceDirectoryView>;
  create(req: CreateWorkspaceRequest): Promise<WorkspaceMutationResponse>;
  updateGeneral(
    req: UpdateWorkspaceGeneralRequest,
  ): Promise<WorkspaceMutationResponse>;
  rename(req: RenameWorkspaceRequest): Promise<WorkspaceMutationResponse>;
  deleteWorkspace(
    req: DeleteWorkspaceRequest,
  ): Promise<WorkspaceMutationResponse>;
  createChannel(
    req: CreateWorkspaceChannelRequest,
  ): Promise<WorkspaceMutationResponse>;
  openDirectMessage(
    req: OpenWorkspaceDmRequest,
  ): Promise<WorkspaceMutationResponse>;
  getAccess(req: GetWorkspaceAccessRequest): Promise<WorkspaceAccessResponse>;
  updateAccess(
    req: UpdateWorkspaceAccessRequest,
  ): Promise<WorkspaceAccessResponse>;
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
