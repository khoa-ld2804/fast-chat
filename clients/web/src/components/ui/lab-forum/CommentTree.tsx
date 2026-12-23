/** Sortable top-level forum comment list. */

import { component$, useSignal, type QRL } from "@qwik.dev/core";
import { SegmentedControl } from "../SegmentedControl";
import { CommentNode } from "./CommentNode";
import { ROOTS, SORT_OPTIONS } from "./forumData";
import type { SortMode } from "./forumTypes";

/** Sorted top-level comment list. */
export const CommentTree = component$<{
  totalComments: number;
  onReply$: QRL<() => void>;
  onEvent$?: QRL<(message: string) => void>;
}>((props) => {
  const sort = useSignal<SortMode>("top");
  const ordered =
    sort.value === "top"
      ? [...ROOTS].sort((a, b) => a.order - b.order)
      : [...ROOTS].sort((a, b) => b.order - a.order);

  return (
    <div
      data-sort={sort.value}
      class="min-w-0 max-w-full rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-2.5 sm:p-3"
    >
      <div class="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-2.5">
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-[12px] font-semibold text-[var(--text-primary)]">
            {props.totalComments} comments
          </span>
          <span class="text-[10.5px] text-[var(--text-tertiary)]">
            {sort.value === "top" ? "Curated order" : "Newest first"}
          </span>
        </div>
        <div class="flex items-center gap-2">
          <span class="text-[10.5px] font-medium text-[var(--text-tertiary)]">
            Sort
          </span>
          <SegmentedControl
            options={SORT_OPTIONS}
            value={sort.value}
            onChange$={(value) => {
              sort.value = value === "new" ? "new" : "top";
            }}
            size="sm"
            aria-label="Sort comments"
            class="max-sm:[&>button]:h-9 max-sm:[&>button]:px-3"
          />
        </div>
      </div>
      <div class="mt-2.5 flex min-w-0 flex-col gap-2.5">
        {ordered.map((comment) => (
          <CommentNode
            key={comment.id}
            comment={comment}
            depth={0}
            onReply$={props.onReply$}
            onEvent$={props.onEvent$}
          />
        ))}
      </div>
    </div>
  );
});
