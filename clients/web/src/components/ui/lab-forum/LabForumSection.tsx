/** Forum lab section composing the post card, comment tree and composer specimens. */

import { $, component$, useSignal } from "@qwik.dev/core";
import { LabSection, Specimen } from "../LabShell";
import { CommentTree } from "./CommentTree";
import { TOTAL_COMMENTS } from "./forumData";
import { CANVAS } from "./forumStyles";
import { NewPostComposer } from "./NewPostComposer";
import { PostCard } from "./PostCard";

/** 06 — Forum channel: post card, nested comment tree and compact composer. */
export const LabForum = component$(() => {
  const extraComments = useSignal(0);
  const lastAction = useSignal("");

  const handleReply = $(() => {
    extraComments.value += 1;
    lastAction.value = "reply posted";
  });

  const handlePost = $((title: string) => {
    lastAction.value = `post created, ${title}`;
  });

  return (
    <LabSection
      id="forum"
      index="06"
      title="Forum"
      intro="Forum channels slow the conversation down: one post carries the question, votes and reactions sit under each post and comment, and threaded replies stay readable without squeezing text into a narrow column."
    >
      <Specimen
        label="forum.post_card"
        caption="Post card with pinned badge, author, tags and a horizontal footer: vote arrows, reaction chips with an add-reaction picker, comment count and share."
      >
        <div class={CANVAS}>
          <PostCard
            comments={TOTAL_COMMENTS + extraComments.value}
            onEvent$={(message) => {
              lastAction.value = message;
            }}
          />
        </div>
      </Specimen>

      <Specimen
        label="forum.comment_tree"
        caption="Three visual nesting levels with one standalone curved connector per reply edge; clicking a connector collapses or expands its branch, and collapsed branches show a text-only “N replies hidden” control. Votes and reactions sit in each compact action row, Reply opens an inline field, and removed comments leave a tombstone with replies intact."
      >
        <div class={CANVAS}>
          <CommentTree
            totalComments={TOTAL_COMMENTS + extraComments.value}
            onReply$={handleReply}
            onEvent$={(message) => {
              lastAction.value = message;
            }}
          />
        </div>
      </Specimen>

      <Specimen
        label="forum.composer"
        caption="Compact new-post composer: title, optional body and one tag. Post stays disabled until the title has text."
      >
        <NewPostComposer onPosted$={handlePost} />
      </Specimen>

      <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-3 sm:gap-x-4 sm:px-6 sm:py-3.5 md:px-8">
        <p class="text-[11.5px] text-[var(--text-tertiary)]">
          Vote, react, collapse a branch or open Reply.
        </p>
        <p
          class="font-mono text-[10.5px] text-[var(--text-secondary)]"
          aria-live="polite"
        >
          {lastAction.value ? `Event: ${lastAction.value}` : "No event yet"}
        </p>
      </div>
    </LabSection>
  );
});
