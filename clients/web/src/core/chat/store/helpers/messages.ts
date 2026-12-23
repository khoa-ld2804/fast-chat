/* Immutable message lookup, update, reaction, and reply-quote helpers. */
import type { ChatContext } from "../../context";
import type { ChatMessage } from "../../types";

export function toggleReactionOnMessage(
  msg: ChatMessage,
  emoji: string,
): ChatMessage {
  const reactions = (msg.reactions ?? []).map((r) => ({ ...r }));
  const existing = reactions.find((r) => r.emoji === emoji);
  if (!existing) {
    reactions.push({ emoji, count: 1, mine: true });
  } else if (existing.mine) {
    existing.count -= 1;
    existing.mine = false;
    if (existing.count <= 0) {
      const idx = reactions.indexOf(existing);
      if (idx >= 0) reactions.splice(idx, 1);
    }
  } else {
    existing.count += 1;
    existing.mine = true;
  }
  return { ...msg, reactions };
}
export function findMessageLocation(
  ctx: ChatContext,
  messageId: string,
): { message: ChatMessage; roomId: string; inReplies: boolean } | null {
  for (const roomId of Object.keys(ctx.messagesByRoom)) {
    const found = ctx.messagesByRoom[roomId]!.find((m) => m.id === messageId);
    if (found) return { message: found, roomId, inReplies: false };
  }
  for (const parentId of Object.keys(ctx.repliesByParent)) {
    const found = ctx.repliesByParent[parentId]!.find(
      (m) => m.id === messageId,
    );
    if (found) {
      for (const roomId of Object.keys(ctx.messagesByRoom)) {
        if (ctx.messagesByRoom[roomId]!.some((m) => m.id === parentId)) {
          return { message: found, roomId, inReplies: true };
        }
      }
      return {
        message: found,
        roomId: ctx.activeRoomId ?? "",
        inReplies: true,
      };
    }
  }
  return null;
}

export function updateMessageAnywhere(
  ctx: ChatContext,
  messageId: string,
  updater: (message: ChatMessage) => ChatMessage | null,
): ChatContext | null {
  for (const roomId of Object.keys(ctx.messagesByRoom)) {
    const list = ctx.messagesByRoom[roomId]!;
    const idx = list.findIndex((m) => m.id === messageId);
    if (idx < 0) continue;
    const nextMessage = updater(list[idx]!);
    if (!nextMessage || nextMessage === list[idx]) return null;
    const nextList = list.slice();
    nextList[idx] = nextMessage;
    return {
      ...ctx,
      messagesByRoom: { ...ctx.messagesByRoom, [roomId]: nextList },
    };
  }
  for (const parentId of Object.keys(ctx.repliesByParent)) {
    const list = ctx.repliesByParent[parentId]!;
    const idx = list.findIndex((m) => m.id === messageId);
    if (idx < 0) continue;
    const nextMessage = updater(list[idx]!);
    if (!nextMessage || nextMessage === list[idx]) return null;
    const nextList = list.slice();
    nextList[idx] = nextMessage;
    return {
      ...ctx,
      repliesByParent: { ...ctx.repliesByParent, [parentId]: nextList },
    };
  }
  return null;
}
export function normalizeReplyQuote(
  raw: string | undefined,
): string | undefined {
  if (!raw) return undefined;
  const clean = raw.replace(/\s+/g, " ").trim();
  if (!clean) return undefined;
  return clean.length > 280 ? `${clean.slice(0, 279).trimEnd()}…` : clean;
}
