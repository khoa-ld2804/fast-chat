/* Public types shared across the message scroller modules. */
import type { QRL } from "@qwik.dev/core";
import type { CustomEmojiDef } from "~/core/markdown";
import type {
  ChatMessage,
  ChatRoomKind,
  ConnectionState,
  ChatUser,
} from "../../../primitives";

export interface MessageRowView {
  message: ChatMessage;
  author?: ChatUser;
  grouped: boolean;
  showDay: boolean;
  day: string;
}

export interface MessageScrollerProps {
  rows: MessageRowView[];
  currentUserId: string;
  roomName: string;
  roomKind: ChatRoomKind;
  topic?: string;
  eyebrow: string;
  icon: string;
  anchor: "top" | "bottom";
  onOpenThread$: QRL<(messageId: string) => void>;
  onReply$?: QRL<(messageId: string, quote?: string) => void>;
  onReact$: QRL<(messageId: string, emoji: string) => void>;
  /* Additive product features (safe to omit). */
  onEdit$?: QRL<(messageId: string, text: string) => void>;
  onDelete$?: QRL<(messageId: string) => void>;
  onPin$?: QRL<(messageId: string) => void>;
  onCopyLink$?: QRL<(messageId: string) => void>;
  onMention$?: QRL<(name: string) => void>;
  onChannel$?: QRL<(name: string) => void>;
  customEmojis?: readonly CustomEmojiDef[];
  typingUsers?: readonly ChatUser[];
  connectionState?: ConnectionState;
}
