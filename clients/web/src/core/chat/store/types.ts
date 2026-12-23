/* Public contracts for the chat store facade: constructor options, room-creation
 * input, the action surface, and the store handle. */
import type { ChatContext } from "../context";
import type { ChatEvent, ChatEventListener } from "../events";
import type { ChatPorts } from "../ports";
import type { ChatView } from "../selectors";
import type {
  ChannelNotifyMode,
  ChatAttachment,
  ChatInitOptions,
  ChatMessage,
  ChatRoom,
  ChatRoomKind,
  ChatSearchResultView,
  ChatSeed,
  ChatUser,
  ConnectionState,
  SearchScope,
  SettingsSectionId,
} from "../types";

export interface ChatStoreOptions extends ChatInitOptions {
  seed?: ChatSeed;
  ports?: Partial<ChatPorts>;
}

export interface CreateRoomInput {
  kind?: ChatRoomKind;
  topic?: string;
  id?: string;
  memberIds?: string[];
}

export interface ChatActions {
  /* conversation */
  clearReply(): void;
  sendMessage(roomId: string, text: string, attachment?: ChatAttachment): void;
  toggleReaction(messageId: string, emoji: string): void;
  setReply(messageId: string, quote?: string): void;
  sendReply(parentId: string, text: string): void;
  openThread(messageId: string): void;
  showThreadList(): void;
  closeThreads(): void;
  toggleThreads(): void;
  toggleDetails(): void;
  selectThread(parentId: string): void;
  editMessage(messageId: string, text: string): void;
  deleteMessage(messageId: string): void;
  togglePin(messageId: string): void;
  copyMessageLink(messageId: string): void;
  markRead(roomId?: string): void;
  markUnread(roomId?: string): void;
  clearUnread(): void;
  updateAttachment(
    messageId: string,
    attachmentId: string,
    patch: Partial<ChatAttachment>,
  ): void;
  setTyping(roomId: string, typing: boolean, userId?: string): void;
  clearTyping(roomId: string): void;
  setPresence(
    userId: string,
    presence: ChatUser["presence"],
    statusNote?: string,
  ): void;
  saveDraft(roomId: string, text: string): void;
  clearDraft(roomId: string): void;
  setConnectionState(state: ConnectionState): void;
  /* realtime remote apply */
  applyRemoteMessage(roomId: string, message: ChatMessage): void;
  deleteRemoteMessage(roomId: string, messageId: string): void;
  removeLocalMessage(roomId: string, messageId: string): void;
  markLocalMessageFailed(messageId: string): void;
  upsertRemoteRoom(room: ChatRoom): void;
  removeRemoteRoom(roomId: string): void;
  /* rooms + voice */
  selectRoom(roomId: string): void;
  createWorkspace(name: string, id?: string): void;
  createRoom(name: string, options?: CreateRoomInput): void;
  joinRoom(roomId: string, userId?: string): void;
  leaveRoom(roomId: string, userId?: string): void;
  cancelRoomLoad(): void;
  selectSearchResult(result: ChatSearchResultView): void;
  selectWorkspace(workspaceId: string): void;
  saveRoomTopic(topic: string): void;
  setRoomNotify(mode: ChannelNotifyMode): void;
  copyChannelLink(): void;
  leaveChannel(): void;
  leaveVoice(): void;
  toggleMic(): void;
  toggleDeafen(): void;
  /* search */
  openSearch(): void;
  openMentions(): void;
  setSearchQuery(query: string): void;
  setSearchScope(scope: SearchScope): void;
  closeSearch(): void;
  /* settings + chrome */
  openSettings(section?: SettingsSectionId): void;
  closeSettings(): void;
  syncSettingsSection(section: SettingsSectionId): void;
  saveSettings(name: string): void;
  signOut(): void;
  /* sidebar drawer */
  openSidebar(): void;
  closeSidebar(): void;
  selectFromSidebar(roomId: string): void;
  threadsFromSidebar(): void;
  mentionsFromSidebar(): void;
  settingsFromSidebar(section?: SettingsSectionId): void;
  toastFromSettings(message: string): void;
  searchFromSidebar(): void;
  /* toast + lifecycle */
  setToast(message: string): void;
  clearToast(): void;
  dismissToast(): void;
  warmNav(): void;
  syncSettingsFromUrl(initial?: boolean): void;
}

export interface ChatStore {
  getContext(): ChatContext;
  getView(): ChatView;
  select<T>(selector: (ctx: ChatContext) => T): T;
  getEvents(): readonly ChatEvent[];
  dispatch(event: ChatEvent): void;
  subscribe(
    listener: (ctx: ChatContext, event: ChatEvent | null) => void,
  ): () => void;
  onEvent(listener: ChatEventListener): () => void;
  handleKeyDown(
    key: string,
    mods?: { metaKey?: boolean; ctrlKey?: boolean },
  ): boolean;
  cancelRoomLoad(): void;
  dispose(): void;
  readonly actions: ChatActions;
}
