import type { JSXChildren } from "@qwik.dev/core";
import { cx, type ChatMessage } from "../../primitives";

export const PanelShell = ({ children, label }: { children: JSXChildren; label: string }) => (
  <aside
    aria-label={label}
    class="ui-overlay flex h-full w-[var(--panel-w)] shrink-0 flex-col border-l border-[var(--border-subtle)] bg-[var(--surface-1)] shadow-[var(--shadow-2)] max-lg:absolute max-lg:inset-0 max-lg:z-40 max-lg:w-full max-lg:border-l-0 max-lg:shadow-none max-lg:pb-[env(safe-area-inset-bottom)]"
  >
    {children}
  </aside>
);

export const QuietReactions = ({ message }: { message: ChatMessage }) => {
  if (!message.reactions || message.reactions.length === 0) return null;
  return (
    <div class="mt-1.5 flex flex-wrap gap-1.5">
      {message.reactions.map((r) => (
        <span
          key={r.emoji}
          class={cx(
            "inline-flex h-[22px] items-center gap-1.5 rounded-full border px-2 text-[10.5px] leading-none",
            r.mine
              ? "border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
              : "border-[var(--border-subtle)] text-[var(--text-secondary)]",
          )}
        >
          <span class="text-[11px] leading-none" aria-hidden="true">
            {r.emoji}
          </span>
          <span class="font-mono tabular-nums leading-none">{r.count}</span>
        </span>
      ))}
    </div>
  );
};
