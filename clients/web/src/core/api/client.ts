/* Configurable transport -> typed ChatApi client. A real ConnectRPC adapter or
 * the in-memory mock transport plugs in via `ApiTransport`. Pure TS, no Qwik/DOM. */
import { ChatApiError, apiErrors, toChatApiError } from "./errors";
import type { ChatApi, RealtimeEvent } from "./types";

export interface ApiTransport {
  /** Invoke a service method by `"<service>.<method>"` (e.g. `"auth.loginEmail"`). */
  call(method: string, input?: unknown): Promise<unknown>;
  /** Optional push channel; returns an unsubscribe function. */
  subscribe?(rooms: string[], onEvent: (event: RealtimeEvent) => void): () => void;
}

async function call<T>(transport: ApiTransport, method: string, input?: unknown): Promise<T> {
  try {
    return (await transport.call(method, input)) as T;
  } catch (error) {
    throw toChatApiError(error);
  }
}

/** Build the nested ChatApi facade over any unary transport. */
export function createTransportClient(transport: ApiTransport): ChatApi {
  return {
    auth: {
      registerEmail: (req) => call(transport, "auth.registerEmail", req),
      loginEmail: (req) => call(transport, "auth.loginEmail", req),
      verifyEmail: (req) => call(transport, "auth.verifyEmail", req),
      resendVerificationEmail: (req) =>
        call(transport, "auth.resendVerificationEmail", req),
      requestPasswordReset: (req) => call(transport, "auth.requestPasswordReset", req),
      resetPassword: (req) => call(transport, "auth.resetPassword", req),
      changePassword: (req) => call(transport, "auth.changePassword", req),
      beginPasskeyRegistration: (req = {}) =>
        call(transport, "auth.beginPasskeyRegistration", req),
      finishPasskeyRegistration: (req) =>
        call(transport, "auth.finishPasskeyRegistration", req),
      beginPasskeyAssertion: (req) => call(transport, "auth.beginPasskeyAssertion", req),
      finishPasskeyAssertion: (req) =>
        call(transport, "auth.finishPasskeyAssertion", req),
      listPasskeys: (req = {}) => call(transport, "auth.listPasskeys", req),
      deletePasskey: (req) => call(transport, "auth.deletePasskey", req),
      listOidcProviders: (req = {}) => call(transport, "auth.listOidcProviders", req),
      exchangeAuthCode: (req) => call(transport, "auth.exchangeAuthCode", req),
      beginOidcLink: (req) => call(transport, "auth.beginOidcLink", req),
      unlinkOidcIdentity: (req) => call(transport, "auth.unlinkOidcIdentity", req),
      listIdentities: (req = {}) => call(transport, "auth.listIdentities", req),
      completeMfa: (req) => call(transport, "auth.completeMfa", req),
      getMfaStatus: (req = {}) => call(transport, "auth.getMfaStatus", req),
      beginTotpEnrollment: (req = {}) =>
        call(transport, "auth.beginTotpEnrollment", req),
      confirmTotpEnrollment: (req) => call(transport, "auth.confirmTotpEnrollment", req),
      disableTotp: (req) => call(transport, "auth.disableTotp", req),
      regenerateRecoveryCodes: (req) =>
        call(transport, "auth.regenerateRecoveryCodes", req),
      stepUp: (req) => call(transport, "auth.stepUp", req),
    },
    session: {
      getMe: (req = {}) => call(transport, "session.getMe", req),
      refreshSession: (req = {}) => call(transport, "session.refreshSession", req),
      logout: (req = {}) => call(transport, "session.logout", req),
      logoutAll: (req = {}) => call(transport, "session.logoutAll", req),
      listSessions: (req = {}) => call(transport, "session.listSessions", req),
      revokeSession: (req) => call(transport, "session.revokeSession", req),
      getPreferences: (req = {}) => call(transport, "session.getPreferences", req),
      updatePreferences: (req) => call(transport, "session.updatePreferences", req),
    },
    rooms: {
      createRoom: (req) => call(transport, "rooms.createRoom", req),
      listRooms: (req = {}) => call(transport, "rooms.listRooms", req),
      getRoom: (req) => call(transport, "rooms.getRoom", req),
      joinRoom: (req) => call(transport, "rooms.joinRoom", req),
      leaveRoom: (req) => call(transport, "rooms.leaveRoom", req),
      markRead: (req) => call(transport, "rooms.markRead", req),
      getReadStates: (req) => call(transport, "rooms.getReadStates", req),
    },
    messages: {
      sendMessage: (req) => call(transport, "messages.sendMessage", req),
      editMessage: (req) => call(transport, "messages.editMessage", req),
      deleteMessage: (req) => call(transport, "messages.deleteMessage", req),
      getHistory: (req) => call(transport, "messages.getHistory", req),
      toggleMessageReaction: (req) =>
        call(transport, "messages.toggleMessageReaction", req),
      pinMessage: (req) => call(transport, "messages.pinMessage", req),
    },
    forum: {
      listForumPosts: (req) => call(transport, "forum.listForumPosts", req),
      createForumPost: (req) => call(transport, "forum.createForumPost", req),
      updateForumPost: (req) => call(transport, "forum.updateForumPost", req),
      deleteForumPost: (req) => call(transport, "forum.deleteForumPost", req),
      listForumComments: (req) => call(transport, "forum.listForumComments", req),
      createForumComment: (req) => call(transport, "forum.createForumComment", req),
      updateForumComment: (req) => call(transport, "forum.updateForumComment", req),
      deleteForumComment: (req) => call(transport, "forum.deleteForumComment", req),
      setForumVote: (req) => call(transport, "forum.setForumVote", req),
    },
    documents: {
      getDocument: (req) => call(transport, "documents.getDocument", req),
      updateDocument: (req) => call(transport, "documents.updateDocument", req),
    },
    attachments: {
      createUpload: (req) => call(transport, "attachments.createUpload", req),
      completeUpload: (req) => call(transport, "attachments.completeUpload", req),
    },
    realtime: {
      subscribe: (rooms, onEvent) => {
        if (!transport.subscribe) {
          throw new ChatApiError(
            "not_implemented",
            "Transport does not provide realtime subscriptions",
          );
        }
        return transport.subscribe(rooms, onEvent);
      },
      sendTyping: (req) => call(transport, "realtime.sendTyping", req),
      getPresence: (req) => call(transport, "realtime.getPresence", req),
    },
    search: {
      searchMessages: (req) => call(transport, "search.searchMessages", req),
    },
    workspaces: {
      list: (req = {}) => call(transport, "workspaces.list", req),
      select: (req) => call(transport, "workspaces.select", req),
      create: (req) => call(transport, "workspaces.create", req),
      updateGeneral: (req) => call(transport, "workspaces.updateGeneral", req),
      rename: (req) => call(transport, "workspaces.rename", req),
      deleteWorkspace: (req) => call(transport, "workspaces.deleteWorkspace", req),
      createChannel: (req) => call(transport, "workspaces.createChannel", req),
      openDirectMessage: (req) => call(transport, "workspaces.openDirectMessage", req),
      getAccess: (req) => call(transport, "workspaces.getAccess", req),
      updateAccess: (req) => call(transport, "workspaces.updateAccess", req),
      reset: (req = {}) => call(transport, "workspaces.reset", req),
    },
  };
}

export const API_UNIMPLEMENTED = apiErrors.notImplemented;
