import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import type { SendModeId } from "~/lib/send-strategy";
import { AttachmentCard } from "../messages/AttachmentCard";
import { Composer } from "../../Composer";
import { RichContent } from "../../RichContent";
import {
  Avatar,
  type ChatAttachment,
  type ChatMessage,
  type ChatUser,
} from "../../primitives";

export interface VoiceChatRailProps {
  roomName: string;
  messages: ChatMessage[];
  users: Record<string, ChatUser>;
  sendMode?: SendModeId;
  onSendChat$: QRL<(text: string, attachment?: ChatAttachment) => void>;
}

/** Right-hand in-call chat rail for the voice stage. */
export const VoiceChatRail = component$<VoiceChatRailProps>((props) => {
  return (
    <aside
      aria-label="In-call chat"
      class="hidden w-[324px] shrink-0 flex-col border-l border-[var(--border-subtle)] bg-[var(--surface-1)] xl:flex max-md:flex max-md:w-full max-md:shrink-0 max-md:border-l-0 max-md:border-t max-md:border-[var(--border-subtle)] max-md:pb-[env(safe-area-inset-bottom)]"
    >
      <header class="flex h-[var(--header-h)] shrink-0 items-center border-b border-[var(--border-subtle)] px-5 max-md:px-4">
        <div class="min-w-0 flex-1">
          <h2 class="m-0 flex min-w-0 items-baseline gap-2 font-display text-[22px] font-bold leading-none tracking-[-0.035em] text-[var(--text-primary)] max-md:text-[19px]">
            <span class="shrink-0">In-call chat</span>
            <span class="min-w-0 truncate font-mono text-[10px] font-medium text-[var(--text-secondary)]">
              #{props.roomName}
            </span>
          </h2>
        </div>
      </header>

      <div class="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto px-4 py-4 [scrollbar-width:thin] max-md:block max-md:max-h-[46dvh] max-md:flex-none max-md:overflow-y-auto max-md:px-3.5 max-md:py-3.5">
        <div class="space-y-4">
          {props.messages.length === 0 && (
            <div class="flex flex-col items-center gap-2 rounded-[var(--radius-2xl)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-4 py-5 text-center">
              <Icon name="message-square" size={16} class="text-[var(--accent-text)]" />
              <p class="m-0 font-display text-[15px] font-semibold leading-snug tracking-[-0.02em] text-[var(--text-primary)]">
                Notes shared here stay with the call. Say hello.
              </p>
            </div>
          )}
          {props.messages.map((m) => {
            const author = props.users[m.authorId];
            return (
              <div key={m.id} class="flex gap-2.5">
                <Avatar name={author?.name ?? "Unknown"} tone={author?.tone} size={24} class="mt-0.5" />
                <div class="min-w-0 flex-1">
                  <div class="flex flex-wrap items-baseline gap-x-2">
                    <span class="text-[12px] font-semibold leading-tight text-[var(--text-primary)]">
                      {author?.name ?? "Unknown member"}
                    </span>
                    <span class="font-mono text-[9px] tabular-nums text-[var(--text-secondary)]">{m.time}</span>
                  </div>
                  <div class="mt-1 min-w-0 break-words text-[12.5px] leading-[1.6] text-[var(--text-primary)]">
                    <RichContent text={m.text} />
                  </div>
                  {m.attachments && m.attachments.length > 0 && (
                    <div class="mt-2 flex flex-col items-start gap-1.5">
                      {m.attachments.map((a) => (
                        <AttachmentCard key={a.id} attachment={a} />
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <Composer
        compact
        roomName={props.roomName}
        roomKind="voice"
        sendMode={props.sendMode}
        onSend$={props.onSendChat$}
      />
    </aside>
  );
});
