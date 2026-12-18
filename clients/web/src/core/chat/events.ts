/* Typed action/event union plus a tiny synchronous emitter. Pure TS. */

import type {
  ChannelNotifyMode,
  ChatAttachment,
  ChatMessage,
  ChatRoom,
  ChatRoomKind,
  ChatSearchResultView,
  ChatUser,
  ChatWorkspace,
  ConnectionState,
  PresenceState,
  SearchScope,
  SettingsSectionId,
} from "./types";

export type ChatEvent =
  /* backend hydration (real ConnectRPC history) */
  | {
      type: "messages/hydrateFromRemote";
      messagesByRoom: Record<string, ChatMessage[]>;
      repliesByParent?: Record<string, ChatMessage[]>;
    }
  | {
      type: "rooms/hydrateFromRemote";
      rooms: ChatRoom[];
    }
  | {
      type: "workspaces/hydrateFromRemote";
      workspaces: ChatWorkspace[];
      activeWorkspaceId?: string;
    }
  | {
      type: "rooms/replaceActive";
      workspaceId: string;
      rooms: ChatRoom[];
      activeRoomId?: string | null;
      resetSession?: boolean;
    }
  | {
      type: "users/hydrateRemote";
      users: ChatUser[];
      currentUserId?: string;
    }
  /* realtime remote apply (live room events from Centrifugo) */
  | { type: "messages/applyRemote"; roomId: string; message: ChatMessage }
  | { type: "messages/deleteRemote"; roomId: string; messageId: string }
  | { type: "messages/removeLocal"; roomId: string; messageId: string }
  | { type: "messages/markLocalFailed"; messageId: string }
  | { type: "rooms/upsertRemote"; room: ChatRoom }
  | { type: "rooms/removeRemote"; roomId: string }
  /* conversation */
  | { type: "conversation/clearReply" }
  | {
      type: "conversation/sendMessage";
      roomId: string;
      text: string;
      attachment?: ChatAttachment;
    }
  | { type: "conversation/toggleReaction"; messageId: string; emoji: string }
  | { type: "conversation/setReply"; messageId: string; quote?: string }
  | { type: "conversation/sendReply"; parentId: string; text: string }
  | { type: "conversation/openThread"; messageId: string }
  | { type: "conversation/showThreadList" }
  | { type: "conversation/closeThreads" }
  | { type: "conversation/toggleThreads" }
  | { type: "conversation/toggleDetails" }
  | { type: "conversation/selectThread"; parentId: string }
  /* message lifecycle + read state + drafts + presence */
  | { type: "conversation/editMessage"; messageId: string; text: string }
  | { type: "conversation/deleteMessage"; messageId: string }
  | { type: "conversation/togglePin"; messageId: string }
  | { type: "conversation/copyMessageLink"; messageId: string }
  | { type: "conversation/markRead"; roomId?: string }
  | { type: "conversation/markUnread"; roomId?: string }
  | { type: "conversation/clearUnread" }
  | { type: "attachment/update"; messageId: string; attachmentId: string; patch: Partial<ChatAttachment> }
  | { type: "typing/set"; roomId: string; userId?: string; typing: boolean }
  | { type: "typing/clearRoom"; roomId: string }
  | { type: "presence/set"; userId: string; presence: PresenceState; statusNote?: string }
  | { type: "composer/saveDraft"; roomId: string; text: string }
  | { type: "composer/clearDraft"; roomId: string }
  | { type: "connection/set"; state: ConnectionState }
  /* rooms + voice */
  | { type: "room/select"; roomId: string }
  | { type: "room/loadCommit"; roomId: string; toast?: string }
  | { type: "room/loadCancel" }
  | { type: "room/searchResult"; result: ChatSearchResultView }
  | { type: "room/workspaceSelect"; workspaceId: string }
  | { type: "workspace/create"; name: string; id?: string }
  | {
      type: "room/create";
      name: string;
      kind?: ChatRoomKind;
      topic?: string;
      id?: string;
      memberIds?: string[];
    }
  | { type: "room/join"; roomId: string; userId?: string }
  | { type: "room/leaveRoom"; roomId: string; userId?: string }
  | { type: "room/topicSave"; topic: string }
  | { type: "room/notifySet"; mode: ChannelNotifyMode }
  | { type: "room/copyLink" }
  | { type: "room/leaveChannel" }
  | { type: "room/leaveVoice" }
  | { type: "room/toggleMic" }
  | { type: "room/toggleDeafen" }
  /* search */
  | { type: "search/open" }
  | { type: "search/openMentions" }
  | { type: "search/setQuery"; query: string }
  | { type: "search/setScope"; scope: SearchScope }
  | { type: "search/close" }
  /* settings + chrome */
  | { type: "settings/open"; section?: SettingsSectionId }
  | { type: "settings/close" }
  | { type: "settings/syncSection"; section: SettingsSectionId }
  | { type: "settings/save"; name: string }
  | { type: "settings/fromUrl"; section: SettingsSectionId | null; initial?: boolean }
  | { type: "chrome/signOut" }
  | { type: "chrome/keyDown"; key: string; metaKey?: boolean; ctrlKey?: boolean }
  /* mobile sidebar drawer */
  | { type: "sidebar/open" }
  | { type: "sidebar/close" }
  | { type: "sidebar/selectRoom"; roomId: string }
  | { type: "sidebar/showThreads" }
  | { type: "sidebar/openMentions" }
  | { type: "sidebar/openSettings"; section?: SettingsSectionId }
  | { type: "sidebar/openSearch" }
  /* toast + lifecycle */
  | { type: "toast/set"; message: string }
  | { type: "toast/clear" }
  | { type: "toast/dismiss" }
  | { type: "nav/warm" };

export type ChatEventListener = (event: ChatEvent) => void;

export class ChatEventEmitter {
  private listeners = new Set<ChatEventListener>();

  on(listener: ChatEventListener): () => void {
    this.listeners.add(listener);
    return () => this.off(listener);
  }

  off(listener: ChatEventListener): void {
    this.listeners.delete(listener);
  }

  emit(event: ChatEvent): void {
    for (const listener of [...this.listeners]) listener(event);
  }

  clear(): void {
    this.listeners.clear();
  }
}
