/* Compact new-post composer: title, optional body, one tag, explicit Post. */

import { $, component$, useSignal, type QRL } from "@qwik.dev/core";
import { Button } from "~/components/ui/Button";
import { Icon } from "~/components/Icon";
import { cx, focusRing } from "~/components/ui/cx";
import { validatePostBody, validatePostTitle } from "~/core/forum";
import type { ForumPostInput } from "~/data/forum";

const POST_TAGS = ["question", "showcase", "bug", "idea"] as const;

export interface NewPostComposerProps {
  roomLabel: string;
  onCreatePost$: QRL<(input: ForumPostInput) => void>;
}

export const NewPostComposer = component$<NewPostComposerProps>((props) => {
  const title = useSignal("");
  const body = useSignal("");
  const tag = useSignal<(typeof POST_TAGS)[number]>("question");
  const error = useSignal("");
  const titleRef = useSignal<HTMLInputElement>();

  const canPost = title.value.trim().length > 0;

  const submit = $(() => {
    const checkedTitle = validatePostTitle(title.value);
    if (checkedTitle.error) {
      error.value =
        checkedTitle.error.reason === "post_title_too_long"
          ? "Title is too long — max 160 characters."
          : "Add a title without line breaks or control characters.";
      titleRef.value?.focus();
      return;
    }
    const bodyError = validatePostBody(body.value);
    if (bodyError) {
      error.value =
        bodyError.reason === "post_body_too_long"
          ? "Post is too long — max 10,000 bytes."
          : "Post contains characters that are not allowed.";
      return;
    }
    error.value = "";
    props.onCreatePost$({
      title: checkedTitle.value,
      bodyMarkdown: body.value,
      tags: [tag.value],
    });
    title.value = "";
    body.value = "";
    tag.value = "question";
  });

  return (
    <section aria-label="New post composer" class="min-w-0">
      <div class="rounded-[var(--radius-2xl)] border border-[var(--border-strong)] bg-[var(--surface-1)] transition-[border-color,box-shadow] duration-150 focus-within:border-[var(--accent-border)] focus-within:ring-2 focus-within:ring-[color:var(--focus-ring)]">
        <div class="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] px-3.5 py-2">
          <span class="text-[11.5px] font-semibold text-[var(--accent-text)]">
            New post
          </span>
          <span class="font-mono text-[10px] text-[var(--text-tertiary)]">
            #{props.roomLabel}
          </span>
        </div>
        <input
          ref={titleRef}
          type="text"
          value={title.value}
          placeholder="Post title"
          aria-label="Post title"
          aria-invalid={error.value && !canPost ? "true" : undefined}
          aria-describedby="new-post-status"
          disabled={false}
          onInput$={(event) => {
            title.value = (event.target as HTMLInputElement).value;
            if (error.value) error.value = "";
          }}
          class="block w-full min-w-0 bg-transparent px-3.5 pt-2.5 pb-0.5 font-display text-[17px] leading-tight font-bold tracking-[-0.02em] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)]"
        />
        <textarea
          rows={2}
          value={body.value}
          placeholder="Add details, context or a question… (Markdown supported)"
          aria-label="Post body"
          onInput$={(event) => {
            body.value = (event.target as HTMLTextAreaElement).value;
            if (error.value) error.value = "";
          }}
          class="block min-h-[52px] w-full min-w-0 resize-y bg-transparent px-3.5 pt-1 pb-2 text-[12.5px] leading-relaxed text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)]"
        />
        <div class="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] px-3 py-2">
          <div
            class="flex min-w-0 flex-wrap items-center gap-1"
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
                    "inline-flex h-8 items-center rounded-full border px-2.5 text-[11px] font-medium transition-colors duration-150 sm:h-7 sm:px-2.5",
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
          <Button
            size="md"
            class="h-9 max-sm:h-11"
            disabled={!canPost}
            onClick$={submit}
          >
            <Icon name="send" size={14} />
            Post
          </Button>
        </div>
      </div>
      <p
        id="new-post-status"
        class={cx(
          "mt-2 min-h-4 px-1 text-[11px] leading-snug",
          error.value ? "text-[var(--danger)]" : "text-[var(--text-tertiary)]",
        )}
        role={error.value ? "alert" : undefined}
        aria-live="polite"
      >
        {error.value
          ? error.value
          : canPost
            ? `Ready to post #${tag.value} in #${props.roomLabel}`
            : "Add a title to enable posting"}
      </p>
    </section>
  );
});
