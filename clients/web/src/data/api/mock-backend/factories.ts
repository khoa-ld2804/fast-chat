import type { ApiTransport } from "../../../core/api/client.ts";
import { apiErrors } from "../../../core/api/index.ts";
import type {
  CompleteUploadRequest,
  CreateForumCommentRequest,
  CreateForumPostRequest,
  CreateRoomRequest,
  CreateUploadRequest,
  CreateWorkspaceChannelRequest,
  CreateWorkspaceRequest,
  DeleteForumCommentRequest,
  DeleteForumPostRequest,
  DeleteMessageRequest,
  DeletePasskeyRequest,
  DeleteWorkspaceRequest,
  DisableTotpRequest,
  EditMessageRequest,
  FinishPasskeyAssertionRequest,
  FinishPasskeyRegistrationRequest,
  GetHistoryRequest,
  GetPresenceRequest,
  GetReadStatesRequest,
  GetWorkspaceAccessRequest,
  ListForumCommentsRequest,
  ListForumPostsRequest,
  ListRoomsRequest,
  LoginEmailRequest,
  MfaMethod,
  OpenWorkspaceDmRequest,
  PinMessageRequest,
  RegisterEmailRequest,
  RenameWorkspaceRequest,
  ResetPasswordRequest,
  RevokeSessionRequest,
  SearchMessagesRequest,
  SelectWorkspaceRequest,
  SendMessageRequest,
  SendTypingRequest,
  SetForumVoteRequest,
  StepUpRequest,
  ToggleMessageReactionRequest,
  UpdateDocumentRequest,
  UpdateForumCommentRequest,
  UpdateForumPostRequest,
  UpdatePreferencesRequest,
  UpdateWorkspaceAccessRequest,
  UpdateWorkspaceGeneralRequest,
} from "../../../core/api/types.ts";
import type { MockBackendOptions } from "./types.ts";
import { MockChatBackend } from "./backend.ts";

export function createMockBackend(
  options: MockBackendOptions = {},
): MockChatBackend {
  return new MockChatBackend(options);
}

/** Adapt the mock backend to the unary transport used by ChatApi clients. */
export function createMockTransport(backend: MockChatBackend): ApiTransport {
  const dispatch: Record<string, (input: unknown) => Promise<unknown>> = {
    "auth.registerEmail": (input) =>
      backend.registerEmail(input as RegisterEmailRequest),
    "auth.loginEmail": (input) =>
      backend.loginEmail(input as LoginEmailRequest),
    "auth.verifyEmail": (input) =>
      backend.verifyEmail(input as { token: string }),
    "auth.resendVerificationEmail": (input) =>
      backend.resendVerificationEmail(input as { email: string }),
    "auth.requestPasswordReset": (input) =>
      backend.requestPasswordReset(input as { email: string }),
    "auth.resetPassword": (input) =>
      backend.resetPassword(input as ResetPasswordRequest),
    "auth.changePassword": (input) =>
      backend.changePassword(
        input as { currentPassword: string; newPassword: string },
      ),
    "auth.beginPasskeyRegistration": (input) =>
      backend.beginPasskeyRegistration(input as { name?: string }),
    "auth.finishPasskeyRegistration": (input) =>
      backend.finishPasskeyRegistration(
        input as FinishPasskeyRegistrationRequest,
      ),
    "auth.beginPasskeyAssertion": (input) =>
      backend.beginPasskeyAssertion(
        input as {
          purpose?: "login" | "step_up";
          deviceId?: string;
          deviceName?: string;
        },
      ),
    "auth.finishPasskeyAssertion": (input) =>
      backend.finishPasskeyAssertion(input as FinishPasskeyAssertionRequest),
    "auth.listPasskeys": () => backend.listPasskeys(),
    "auth.deletePasskey": (input) =>
      backend.deletePasskey(input as DeletePasskeyRequest),
    "auth.listOidcProviders": () => backend.listOidcProviders(),
    "auth.exchangeAuthCode": (input) =>
      backend.exchangeAuthCode(
        input as { code: string; deviceId: string; deviceName?: string },
      ),
    "auth.beginOidcLink": (input) =>
      backend.beginOidcLink(input as { providerId: string }),
    "auth.unlinkOidcIdentity": (input) =>
      backend.unlinkOidcIdentity(input as { providerId: string }),
    "auth.listIdentities": () => backend.listIdentities(),
    "auth.completeMfa": (input) =>
      backend.completeMfa(
        input as { challengeToken: string; method: MfaMethod; code: string },
      ),
    "auth.getMfaStatus": () => backend.getMfaStatus(),
    "auth.beginTotpEnrollment": () => backend.beginTotpEnrollment(),
    "auth.confirmTotpEnrollment": (input) =>
      backend.confirmTotpEnrollment(
        input as { ceremonyId: string; code: string },
      ),
    "auth.disableTotp": (input) =>
      backend.disableTotp(input as DisableTotpRequest),
    "auth.regenerateRecoveryCodes": (input) =>
      backend.regenerateRecoveryCodes(
        input as { method: MfaMethod; code: string },
      ),
    "auth.stepUp": (input) => backend.stepUp(input as StepUpRequest),
    "session.getMe": () => backend.getMe(),
    "session.refreshSession": () => backend.refreshSession(),
    "session.logout": () => backend.logout(),
    "session.logoutAll": () => backend.logoutAll(),
    "session.listSessions": () => backend.listSessions(),
    "session.revokeSession": (input) =>
      backend.revokeSession(input as RevokeSessionRequest),
    "session.getPreferences": () => backend.getPreferences(),
    "session.updatePreferences": (input) =>
      backend.updatePreferences(input as UpdatePreferencesRequest),
    "rooms.createRoom": (input) =>
      backend.createRoom(input as CreateRoomRequest),
    "rooms.listRooms": (input) =>
      backend.listRooms((input ?? {}) as ListRoomsRequest),
    "rooms.getRoom": (input) => backend.getRoom(input as { roomId: string }),
    "rooms.joinRoom": (input) =>
      backend.joinRoom(input as { roomId: string; clientRequestId?: string }),
    "rooms.leaveRoom": (input) =>
      backend.leaveRoom(input as { roomId: string; clientRequestId?: string }),
    "rooms.markRead": (input) =>
      backend.markRead(input as { roomId: string; upToSeq: number }),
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
    "messages.sendMessage": (input) =>
      backend.sendMessage(input as SendMessageRequest),
    "messages.editMessage": (input) =>
      backend.editMessage(input as EditMessageRequest),
    "messages.deleteMessage": (input) =>
      backend.deleteMessage(input as DeleteMessageRequest),
    "messages.getHistory": (input) =>
      backend.getHistory(input as GetHistoryRequest),
    "messages.toggleMessageReaction": (input) =>
      backend.toggleMessageReaction(input as ToggleMessageReactionRequest),
    "messages.pinMessage": (input) =>
      backend.pinMessage(input as PinMessageRequest),
    "forum.listForumPosts": (input) =>
      backend.listForumPosts(input as ListForumPostsRequest),
    "forum.createForumPost": (input) =>
      backend.createForumPost(input as CreateForumPostRequest),
    "forum.updateForumPost": (input) =>
      backend.updateForumPost(input as UpdateForumPostRequest),
    "forum.deleteForumPost": (input) =>
      backend.deleteForumPost(input as DeleteForumPostRequest),
    "forum.listForumComments": (input) =>
      backend.listForumComments(input as ListForumCommentsRequest),
    "forum.createForumComment": (input) =>
      backend.createForumComment(input as CreateForumCommentRequest),
    "forum.updateForumComment": (input) =>
      backend.updateForumComment(input as UpdateForumCommentRequest),
    "forum.deleteForumComment": (input) =>
      backend.deleteForumComment(input as DeleteForumCommentRequest),
    "forum.setForumVote": (input) =>
      backend.setForumVote(input as SetForumVoteRequest),
    "documents.getDocument": (input) =>
      backend.getDocument(input as { roomId: string }),
    "documents.updateDocument": (input) =>
      backend.updateDocument(input as UpdateDocumentRequest),
    "attachments.createUpload": (input) =>
      backend.createUpload(input as CreateUploadRequest),
    "attachments.completeUpload": (input) =>
      backend.completeUpload(input as CompleteUploadRequest),
    "realtime.sendTyping": (input) =>
      backend.sendTyping(input as SendTypingRequest),
    "realtime.getPresence": (input) =>
      backend.getPresence(input as GetPresenceRequest),
    "search.searchMessages": (input) =>
      backend.searchMessages(input as SearchMessagesRequest),
    "search.searchTasks": (input) => backend.searchTasks(input as any),
    "projects.createProject": (input) =>
      backend.projects.createProject(input as any),
    "projects.getProject": (input) => backend.projects.getProject(input as any),
    "projects.listProjects": (input) =>
      backend.projects.listProjects(input as any),
    "projects.updateProject": (input) =>
      backend.projects.updateProject(input as any),
    "projects.archiveProject": (input) =>
      backend.projects.archiveProject(input as any),
    "projects.unarchiveProject": (input) =>
      backend.projects.unarchiveProject(input as any),
    "projects.deleteProject": (input) =>
      backend.projects.deleteProject(input as any),
    "projects.joinProject": (input) =>
      backend.projects.joinProject(input as any),
    "projects.listProjectMembers": (input) =>
      backend.projects.listProjectMembers(input as any),
    "projects.setProjectMember": (input) =>
      backend.projects.setProjectMember(input as any),
    "projects.removeProjectMember": (input) =>
      backend.projects.removeProjectMember(input as any),
    "projects.createSection": (input) =>
      backend.projects.createSection(input as any),
    "projects.updateSection": (input) =>
      backend.projects.updateSection(input as any),
    "projects.moveSection": (input) =>
      backend.projects.moveSection(input as any),
    "projects.deleteSection": (input) =>
      backend.projects.deleteSection(input as any),
    "projects.createLabel": (input) =>
      backend.projects.createLabel(input as any),
    "projects.updateLabel": (input) =>
      backend.projects.updateLabel(input as any),
    "projects.deleteLabel": (input) =>
      backend.projects.deleteLabel(input as any),
    "projects.createTask": (input) => backend.projects.createTask(input as any),
    "projects.getTask": (input) => backend.projects.getTask(input as any),
    "projects.listTasks": (input) => backend.projects.listTasks(input as any),
    "projects.listMyTasks": (input) =>
      backend.projects.listMyTasks(input as any),
    "projects.updateTask": (input) => backend.projects.updateTask(input as any),
    "projects.moveTask": (input) => backend.projects.moveTask(input as any),
    "projects.deleteTask": (input) => backend.projects.deleteTask(input as any),
    "projects.toggleTaskWatch": (input) =>
      backend.projects.toggleTaskWatch(input as any),
    "projects.addChecklistItem": (input) =>
      backend.projects.addChecklistItem(input as any),
    "projects.updateChecklistItem": (input) =>
      backend.projects.updateChecklistItem(input as any),
    "projects.deleteChecklistItem": (input) =>
      backend.projects.deleteChecklistItem(input as any),
    "projects.listTaskComments": (input) =>
      backend.projects.listTaskComments(input as any),
    "projects.createTaskComment": (input) =>
      backend.projects.createTaskComment(input as any),
    "projects.updateTaskComment": (input) =>
      backend.projects.updateTaskComment(input as any),
    "projects.deleteTaskComment": (input) =>
      backend.projects.deleteTaskComment(input as any),
    "projects.bindTaskAttachment": (input) =>
      backend.projects.bindTaskAttachment(input as any),
    "projects.unbindTaskAttachment": (input) =>
      backend.projects.unbindTaskAttachment(input as any),
    "projects.addTaskLink": (input) =>
      backend.projects.addTaskLink(input as any),
    "projects.removeTaskLink": (input) =>
      backend.projects.removeTaskLink(input as any),
    "projects.createTaskFromMessage": (input) =>
      backend.projects.createTaskFromMessage(input as any),
    "projects.resolveTaskRefs": (input) =>
      backend.projects.resolveTaskRefs(input as any),
    "projects.syncProject": (input) =>
      backend.projects.syncProject(input as any),
    "projects.listNotifications": (input) =>
      backend.projects.listNotifications(input as any),
    "projects.markNotificationsRead": (input) =>
      backend.projects.markNotificationsRead(input as any),
  };
  return {
    call(method, input) {
      const handler = dispatch[method];
      if (!handler) {
        return Promise.reject(
          apiErrors.notImplemented(`Unknown API method: ${method}`),
        );
      }
      return handler(input);
    },
    subscribe(rooms, onEvent, projectIds, hooks) {
      return backend.subscribe(rooms, onEvent, projectIds, hooks);
    },
  };
}
