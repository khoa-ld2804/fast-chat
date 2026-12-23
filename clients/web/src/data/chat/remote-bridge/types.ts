/* Public bridge contract exposed to the Qwik chat adapter. */
import type { CreateRoomInput } from "~/core/chat/store";
import type { ChatAttachment } from "~/core/chat/types";

export interface ChatRemoteBridge {
  sendMessage(
    roomId: string,
    text: string,
    attachment?: ChatAttachment,
  ): Promise<void>;
  sendReply(parentId: string, text: string): Promise<void>;
  editMessage(messageId: string, text: string): Promise<void>;
  deleteMessage(messageId: string): Promise<void>;
  toggleReaction(messageId: string, emoji: string): Promise<void>;
  togglePin(messageId: string): Promise<void>;
  selectWorkspace(workspaceId: string): Promise<void>;
  createWorkspace(name: string, initials?: string): Promise<void>;
  createRoom(name: string, options?: CreateRoomInput): Promise<void>;
  sendTyping(roomId: string, typing: boolean): Promise<void>;
  markRead(roomId?: string): void;
  selectRoom(roomId: string): Promise<void>;
  refreshPresence(roomId: string): Promise<void>;
  dispose(): void;
}
