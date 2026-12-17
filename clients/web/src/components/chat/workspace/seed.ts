import type { ChatMessage, ChatUser } from "../primitives";

/** Plain-value copies keep the workspace's editable stores isolated from the seed. */
export function cloneMessage(m: ChatMessage): ChatMessage {
  return {
    ...m,
    replyTo: m.replyTo ? { ...m.replyTo } : null,
    attachments: m.attachments?.map((a) => ({ ...a })),
    reactions: m.reactions?.map((r) => ({ ...r })),
    thread: m.thread
      ? {
          ...m.thread,
          participantIds: m.thread.participantIds ? [...m.thread.participantIds] : undefined,
        }
      : null,
  };
}

export function cloneUser(u: ChatUser): ChatUser {
  return { ...u };
}
