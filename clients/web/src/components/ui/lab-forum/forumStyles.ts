/** Shared Tailwind class tokens for the forum lab post, comments and composer. */

import { focusRing } from "../cx";

export const CONNECTOR_LINES = [
  "forum-connector-lines pointer-events-none absolute inset-0 block",
  "text-[var(--border-strong)] opacity-[0.55] transition-[color,opacity] duration-150",
  "group-hover:text-[var(--accent-border)] group-hover:opacity-100",
  "group-focus-visible:text-[var(--accent-border)] group-focus-visible:opacity-100",
  "group-has-[>.forum-branch>[data-forum-hidden-count]:hover]/trunk:text-[var(--accent-border)] group-has-[>.forum-branch>[data-forum-hidden-count]:hover]/trunk:opacity-100",
  "group-has-[>.forum-branch>[data-forum-hidden-count]:focus-visible]/trunk:text-[var(--accent-border)] group-has-[>.forum-branch>[data-forum-hidden-count]:focus-visible]/trunk:opacity-100",
  "group-has-[>.forum-branch-flat>[data-forum-hidden-count]:hover]/trunk:text-[var(--accent-border)] group-has-[>.forum-branch-flat>[data-forum-hidden-count]:hover]/trunk:opacity-100",
  "group-has-[>.forum-branch-flat>[data-forum-hidden-count]:focus-visible]/trunk:text-[var(--accent-border)] group-has-[>.forum-branch-flat>[data-forum-hidden-count]:focus-visible]/trunk:opacity-100",
].join(" ");

export const CONNECTOR_PATH = [
  "fill-none stroke-current stroke-1 transition-[stroke-width] duration-150",
  "group-hover:[stroke-width:1.5px]",
  "group-focus-visible:[stroke-width:1.5px]",
  "group-has-[>.forum-branch>[data-forum-hidden-count]:hover]/trunk:[stroke-width:1.5px]",
  "group-has-[>.forum-branch>[data-forum-hidden-count]:focus-visible]/trunk:[stroke-width:1.5px]",
  "group-has-[>.forum-branch-flat>[data-forum-hidden-count]:hover]/trunk:[stroke-width:1.5px]",
  "group-has-[>.forum-branch-flat>[data-forum-hidden-count]:focus-visible]/trunk:[stroke-width:1.5px]",
].join(" ");

export const CANVAS =
  "min-w-0 max-w-full rounded-[var(--radius-2xl)] bg-[var(--surface-0)] p-2.5 sm:p-3";

export const actionButton = `inline-flex h-6 items-center gap-1 rounded-full px-2 text-[11px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] ${focusRing}`;
