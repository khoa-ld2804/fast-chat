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
  const run = (promise: Promise<unknown>) => {
    void promise.catch(() => {
      failures += 1;
    });
  };

  const onEvent = (event: ChatEvent) => {
    switch (event.type) {
      case "conversation/sendMessage": {
        counter += 1;
        run(
          api.messages.sendMessage({
            roomId: event.roomId,
            clientMessageId: `store-${counter}`,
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
