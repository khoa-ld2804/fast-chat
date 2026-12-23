/** Forum post card specimen with pinned badge, tags and horizontal footer actions. */

import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Avatar } from "../Avatar";
import { cx, focusRing } from "../cx";
import { POST } from "./forumData";
import { ReactionBar } from "./ReactionBar";
import { VoteControl } from "./VoteControl";

/** Forum post card: horizontal vote + reactions in the footer, pinned badge, tags and comments. */
export const PostCard = component$<{
  comments: number;
  onEvent$?: QRL<(message: string) => void>;
}>((props) => (
  <article class="min-w-0 max-w-full rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-3 sm:p-4">
    <div class="flex min-w-0 items-start gap-2">
      <Avatar name={POST.author} size={24} class="mt-px" />
      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span class="text-[12px] leading-none font-semibold text-[var(--text-primary)]">
            {POST.author}
          </span>
          <span class="font-mono text-[10px] leading-none tabular-nums text-[var(--text-tertiary)]">
            {POST.time}
          </span>
          {POST.pinned ? (
            <span class="inline-flex items-center gap-1 rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] leading-none font-semibold text-[var(--accent-text)]">
              <Icon name="pin" size={10} />
              Pinned
            </span>
          ) : null}
        </div>
        <h3 class="mt-1.5 font-display text-[20px] leading-[1.05] font-extrabold tracking-[-0.035em] break-words text-[var(--text-primary)] sm:text-[23px]">
          {POST.title}
        </h3>
        <p class="mt-1.5 text-[13px] leading-relaxed break-words text-[var(--text-secondary)]">
          {POST.body}
        </p>
        <div class="mt-2.5 flex flex-wrap items-center gap-1.5">
          {POST.tags.map((tag) => (
            <span
              key={tag}
              class="inline-flex h-6 items-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-2)] px-2.5 font-mono text-[10px] text-[var(--text-secondary)]"
            >
              #{tag}
            </span>
          ))}
        </div>
        <div class="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1.5 border-t border-[var(--border-subtle)] pt-2.5">
          <VoteControl
            score={POST.score}
            label="this post"
            onVote$={(score) => props.onEvent$?.(`post vote, score ${score}`)}
          />
          <ReactionBar
            initial={POST.reactions}
            label="this post"
            onReact$={(emoji, active) =>
              props.onEvent$?.(`post reaction ${emoji} ${active ? "added" : "removed"}`)
            }
          />
          <span class="inline-flex h-6 items-center gap-1.5 rounded-full px-2 text-[11px] font-medium text-[var(--text-secondary)]">
            <Icon name="message-square" size={13} />
            {props.comments} {props.comments === 1 ? "comment" : "comments"}
          </span>
          <span class="font-mono text-[10px] tabular-nums text-[var(--text-tertiary)] max-sm:basis-full max-sm:pl-0.5">
            Last reply 35m ago
          </span>
          <span class="ml-auto inline-flex items-center gap-0.5">
            <button
              type="button"
              aria-label="Share post"
              title="Share post"
              onClick$={() => props.onEvent$?.("post share opened")}
              class={cx(
                "grid size-6 place-items-center rounded-full text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
                focusRing,
              )}
            >
              <Icon name="share" size={13} />
            </button>
            <button
              type="button"
              aria-label="More post actions"
              title="More actions"
              class={cx(
                "grid size-6 place-items-center rounded-full text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
                focusRing,
              )}
            >
              <Icon name="more-horizontal" size={14} />
            </button>
          </span>
        </div>
      </div>
    </div>
  </article>
));
