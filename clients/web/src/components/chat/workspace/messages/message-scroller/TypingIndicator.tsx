/* Animated typing indicator with names of users currently composing. */
import { component$ } from "@qwik.dev/core";
import type { ChatUser } from "../../../primitives";

export interface TypingIndicatorProps {
  typingUsers: readonly ChatUser[];
}

export const TypingIndicator = component$<TypingIndicatorProps>((props) => {
  const typers = props.typingUsers;
  const typingLabel =
    typers.length === 0
      ? ""
      : typers.length === 1
        ? `${typers[0]!.name} is typing…`
        : typers.length === 2
          ? `${typers[0]!.name} and ${typers[1]!.name} are typing…`
          : `${typers[0]!.name} and ${typers.length - 1} others are typing…`;
  return (
    <div
      data-typing-indicator
      aria-live="polite"
      class="flex h-6 shrink-0 items-center gap-1.5 px-4 text-[11px] text-[var(--text-secondary)]"
    >
      <span class="inline-flex items-end gap-0.5" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            class="inline-block size-1 animate-bounce rounded-full bg-[var(--accent)]"
            style={{ animationDelay: `${i * 0.14}s`, animationDuration: "0.9s" }}
          />
        ))}
      </span>
      <span>{typingLabel}</span>
    </div>
  );
});
