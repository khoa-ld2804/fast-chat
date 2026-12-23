/* One virtualized message row: measures wrapper, day divider, and message actions. */
import { component$, type QRL } from "@qwik.dev/core";
import type { CustomEmojiDef } from "~/core/markdown";
import { teamLabelFor, teamForUser, teamSideFor } from "~/core/appearance/teams";
import { DayDivider, MessageRow } from "../MessageRow";
import type { MessageRowView } from "./types";

export interface MessageListRowProps {
  row: MessageRowView;
  currentUserId: string;
  teams: boolean;
  pickerOpen: boolean;
  onTogglePicker$: QRL<(messageId: string, anchor: HTMLElement) => void>;
  onOpenThread$: QRL<(messageId: string) => void>;
  onReply$?: QRL<(messageId: string, quote?: string) => void>;
  onReact$: QRL<(messageId: string, emoji: string) => void>;
  onEdit$?: QRL<(messageId: string, text: string) => void>;
  onDelete$?: QRL<(messageId: string) => void>;
  onPin$?: QRL<(messageId: string) => void>;
  onCopyLink$?: QRL<(messageId: string) => void>;
  onMention$?: QRL<(name: string) => void>;
  onChannel$?: QRL<(name: string) => void>;
  customEmojis?: readonly CustomEmojiDef[];
}

export const MessageListRow = component$<MessageListRowProps>((props) => {
  const { row, teams } = props;
  return (
    <div class="msg-vrow" data-mid={row.message.id}>
      {row.showDay && <DayDivider day={row.day} />}
      <MessageRow
        message={row.message}
        author={row.author}
        isOwn={row.message.authorId === props.currentUserId}
        grouped={teams ? false : row.grouped}
        teamSide={
          teams ? teamSideFor(row.message.authorId, props.currentUserId) : undefined
        }
        teamLabel={
          teams
            ? teamLabelFor(teamForUser(row.message.authorId)) ?? undefined
            : undefined
        }
        pickerOpen={props.pickerOpen}
        onTogglePicker$={props.onTogglePicker$}
        onOpenThread$={props.onOpenThread$}
        onReply$={props.onReply$}
        onReact$={props.onReact$}
        onEdit$={props.onEdit$}
        onDelete$={props.onDelete$}
        onPin$={props.onPin$}
        onCopyLink$={props.onCopyLink$}
        onMention$={props.onMention$}
        onChannel$={props.onChannel$}
        customEmojis={props.customEmojis}
      />
    </div>
  );
});
