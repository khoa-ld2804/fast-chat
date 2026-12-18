/* Optional non-blocking mirror from store events into the mock API sink. */
import type { ChatEvent } from "../../core/chat/events.ts";
import type { ChatStore } from "../../core/chat/store.ts";
import type { ChatApi } from "../../core/api/types.ts";

export interface ChatApiSinkHandle {
  dispose(): void;
  /** Number of mirrored mutations that rejected (e.g. offline/unauthenticated). */
  failures(): number;
}

/**
 * Subscribe a chat store to a mock ChatApi client. Calls are fire-and-forget;
 * failures are counted, never thrown into UI dispatch. Only mutations with
 * unambiguous API parity are mirrored (message send/edit/delete/pin).
 */
export function attachChatApiSink(store: ChatStore, api: ChatApi): ChatApiSinkHandle {
  let failures = 0;
  let counter = 0;
  const messageId = () => {
    try {
      if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return crypto.randomUUID();
      }
    } catch {
      /* fall through */
    }
    counter += 1;
    return `00000000-0000-4000-8000-${String(counter).padStart(12, "0")}`;
  };
  const run = (promise: Promise<unknown>) => {
    void promise.catch(() => {
      failures += 1;
    });
  };

  const onEvent = (event: ChatEvent) => {
    switch (event.type) {
      case "conversation/sendMessage": {
        run(
          api.messages.sendMessage({
            roomId: event.roomId,
            clientMessageId: messageId(),
            kind: "text",
            text: event.text,
          }),
        );
        break;
      }
      case "conversation/editMessage": {
        run(api.messages.editMessage({ messageId: event.messageId, text: event.text }));
        break;
      }
      case "conversation/deleteMessage": {
        run(api.messages.deleteMessage({ messageId: event.messageId }));
        break;
      }
      case "conversation/toggleReaction": {
        run(
          api.messages.toggleMessageReaction({
            messageId: event.messageId,
            emoji: event.emoji,
          }),
        );
        break;
      }
      case "conversation/togglePin": {
        const ctx = store.getContext();
        let pinned = false;
        for (const list of Object.values(ctx.messagesByRoom)) {
          const found = list.find((message) => message.id === event.messageId);
          if (found) {
            pinned = !!found.pinned;
            break;
          }
        }
        run(api.messages.pinMessage({ messageId: event.messageId, pinned }));
        break;
      }
    }
  };

  const unsubscribe = store.onEvent(onEvent);
  return {
    dispose: unsubscribe,
    failures: () => failures,
  };
}
