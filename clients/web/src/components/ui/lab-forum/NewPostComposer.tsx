/** Compact forum new-post composer specimen. */

import { $, component$, useSignal, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Button } from "../Button";
import { cx, focusRing } from "../cx";
import { POST_TAGS, type PostTag } from "./forumData";
import { CANVAS } from "./forumStyles";

/** Compact new-post composer with title, body, one tag and a guarded Post button. */
export const NewPostComposer = component$<{
  onPosted$: QRL<(title: string) => void>;
}>((props) => {
  const title = useSignal("");
  const body = useSignal("");
  const tag = useSignal<PostTag>("question");
  const canPost = title.value.trim().length > 0;

  const submit = $(() => {
    const clean = title.value.trim();
    if (!clean) return;
    props.onPosted$(clean);
    title.value = "";
    body.value = "";
  });

  return (
    <div class={CANVAS}>
      <div class="rounded-[var(--radius-2xl)] border border-[var(--border-strong)] bg-[var(--surface-1)] transition-[border-color,box-shadow] duration-150 focus-within:border-[var(--accent-border)] focus-within:ring-2 focus-within:ring-[color:var(--focus-ring)]">
        <div class="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] px-3.5 py-2">
          <span class="text-[11.5px] font-semibold text-[var(--accent-text)]">
            New post
          </span>
          <span class="font-mono text-[10px] text-[var(--text-tertiary)]">
            #design-review
          </span>
        </div>
        <input
          type="text"
          value={title.value}
          maxLength={120}
          placeholder="Post title"
          aria-label="Post title"
          onInput$={(event) => {
            title.value = (event.target as HTMLInputElement).value;
          }}
          class="block w-full bg-transparent px-3.5 pt-2.5 pb-0.5 font-display text-[17px] leading-tight font-bold tracking-[-0.02em] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)]"
        />
        <textarea
          rows={2}
          maxLength={600}
          value={body.value}
          placeholder="Add details, context or a question…"
          aria-label="Post body"
          onInput$={(event) => {
            body.value = (event.target as HTMLTextAreaElement).value;
          }}
          class="block w-full resize-none bg-transparent px-3.5 pt-1 pb-2 text-[12.5px] leading-relaxed text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)]"
        />
        <div class="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] px-3 py-2">
          <div
            class="flex flex-wrap items-center gap-1"
            role="group"
            aria-label="Post tag"
          >
            {POST_TAGS.map((item) => {
              const selected = tag.value === item;
              return (
                <button
                  key={item}
                  type="button"
                  aria-pressed={selected}
                  onClick$={() => {
                    tag.value = item;
                  }}
                  class={cx(
                    "inline-flex h-7 items-center rounded-full border px-2.5 text-[11px] font-medium transition-colors duration-150 max-sm:h-9 max-sm:px-3",
                    focusRing,
                    selected
                      ? "border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
                      : "border-[var(--border-subtle)] bg-[var(--surface-2)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]",
                  )}
                >
                  #{item}
                </button>
              );
            })}
          </div>
          <Button size="sm" disabled={!canPost} onClick$={() => submit()}>
            <Icon name="send" size={14} />
            Post
          </Button>
        </div>
      </div>
      <p
        class="mt-2 px-1 text-[11px] text-[var(--text-tertiary)]"
        aria-live="polite"
      >
        {canPost
          ? `Ready to post #${tag.value} in #design-review`
          : "Add a title to enable posting"}
      </p>
    </div>
  );
});
