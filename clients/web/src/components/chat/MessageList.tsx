import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import {
  parseClock,
  type ChatMessage,
  type ChatRoomKind,
  type ChatUser,
} from "./primitives";
import { MessageScroller, type MessageRowView } from "./workspace/messages/MessageScroller";

export { AttachmentCard } from "./workspace/messages/AttachmentCard";

export interface MessageListProps {
  messages: ChatMessage[];
  users: Record<string, ChatUser>;
  currentUserId: string;
  roomName: string;
  roomKind: ChatRoomKind;
  topic?: string;
  /** "bottom" keeps the latest message in view (live chat); "top" opens at the intro (gallery). */
  anchor?: "top" | "bottom";
  onOpenThread$: QRL<(messageId: string) => void>;
  onReply$?: QRL<(messageId: string) => void>;
  onReact$: QRL<(messageId: string, emoji: string) => void>;
}

export const MessageList = component$<MessageListProps>((props) => {
  const { onOpenThread$, onReply$, onReact$, currentUserId } = props;
  const icon =
    props.roomKind === "dm"
      ? "at-sign"
      : props.roomKind === "voice"
        ? "volume-2"
        : "hash";

  if (props.messages.length === 0) {
    return (
      <div class="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto bg-transparent px-5 py-10 text-center sm:px-6">
        <span class="grid size-10 place-items-center rounded-[var(--radius-2xl)] border border-[var(--border-subtle)] bg-[var(--surface-1)] text-[var(--text-tertiary)]">
          <Icon name={icon} size={17} />
        </span>
        <h2 class="mt-4 font-display text-[24px] font-semibold leading-tight tracking-[-0.035em] text-[var(--text-primary)] sm:text-[30px]">
          {props.roomKind === "dm"
            ? `A quiet page with ${props.roomName}`
            : `A quiet start to ${props.roomName}`}
        </h2>
        <p class="mt-2 max-w-[46ch] text-[13px] leading-relaxed text-[var(--text-tertiary)]">
          {props.topic ?? "No messages here yet. Write the first line below."}
        </p>
      </div>
    );
  }

  const rows: MessageRowView[] = [];
  let prev: ChatMessage | undefined;
  let prevDay = "";
  for (const m of props.messages) {
    const day = m.day ?? "Today";
    const showDay = day !== prevDay;
    let grouped = false;
    if (
      prev &&
      !showDay &&
      !m.deleted &&
      !prev.deleted &&
      !m.replyTo &&
      prev.authorId === m.authorId &&
      !prev.thread
    ) {
      const a = parseClock(prev.time);
      const b = parseClock(m.time);
      grouped = a === null || b === null || (b >= a && b - a <= 8);
    }
    rows.push({
      message: m,
      author: props.users[m.authorId],
      grouped,
      showDay,
      day,
    });
    prev = m;
    prevDay = day;
  }

  const eyebrow =
    props.roomKind === "dm"
      ? "Direct message"
      : props.roomKind === "voice"
        ? "Voice room"
        : "Channel";

  return (
    <MessageScroller
      rows={rows}
      currentUserId={currentUserId}
      roomName={props.roomName}
      roomKind={props.roomKind}
      topic={props.topic}
      eyebrow={eyebrow}
      icon={icon}
      anchor={props.anchor === "top" ? "top" : "bottom"}
      onOpenThread$={onOpenThread$}
      onReply$={onReply$}
      onReact$={onReact$}
    />
  );
});
