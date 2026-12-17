import { component$, type QRL } from "@qwik.dev/core";
import { cx, focusRing } from "~/components/ui/cx";
import { DOC_PAGES } from "~/lib/docs";
import type { DocSearchHit, DocSearchResults } from "~/lib/docs";
import { DocsSearchHighlight } from "./DocsSearchHighlight";

export const kbdClass =
  "inline-flex h-5 items-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-2)] px-1.5 font-mono text-[10px] leading-none text-[var(--text-tertiary)]";

export interface DocsSearchPanelProps {
  query: string;
  results: DocSearchResults;
  onSelect$: QRL<() => void>;
}

const resultLinkClass =
  "flex flex-col gap-0.5 rounded-[var(--radius-xl)] px-3 py-2 hover:bg-[var(--surface-2)]";
const resultTitleClass =
  "min-w-0 text-[13px] leading-snug font-medium break-words text-[var(--text-primary)]";
const resultBadgeClass =
  "shrink-0 rounded-full border border-[var(--border-subtle)] px-1.5 py-px font-mono text-[9.5px] leading-tight text-[var(--text-tertiary)]";

const PageHits = component$<{
  hits: DocSearchHit[];
  query: string;
  onSelect$: QRL<() => void>;
}>((props) => (
  <div class="flex flex-col gap-0.5">
    <p class="px-3 pt-1.5 pb-1 text-[11px] leading-tight font-semibold text-[var(--text-tertiary)]">
      Pages
    </p>
    {props.hits.map((hit) => (
      <a
        key={`page:${hit.href}`}
        href={hit.href}
        onClick$={props.onSelect$}
        class={cx(resultLinkClass, focusRing)}
      >
        <span class="flex items-center justify-between gap-2">
          <span class={resultTitleClass}>
            <DocsSearchHighlight text={hit.title} query={props.query} />
          </span>
          <span class={resultBadgeClass}>Page</span>
        </span>
        <span class="truncate text-[11.5px] text-[var(--text-tertiary)]">
          <DocsSearchHighlight text={hit.context} query={props.query} />
        </span>
      </a>
    ))}
  </div>
));

const HeadingHits = component$<{
  hits: DocSearchHit[];
  query: string;
  onSelect$: QRL<() => void>;
}>((props) => (
  <div class="mt-1 flex flex-col gap-0.5">
    <p class="px-3 pt-1.5 pb-1 text-[11px] leading-tight font-semibold text-[var(--text-tertiary)]">
      Headings
    </p>
    {props.hits.map((hit) => (
      <a
        key={`heading:${hit.href}`}
        href={hit.href}
        onClick$={props.onSelect$}
        class={cx(resultLinkClass, focusRing)}
      >
        <span class="flex items-center justify-between gap-2">
          <span class={resultTitleClass}>
            <DocsSearchHighlight text={hit.title} query={props.query} />
          </span>
          <span class={resultBadgeClass}>Heading</span>
        </span>
        <span class="truncate text-[11.5px] text-[var(--text-tertiary)]">{hit.context}</span>
      </a>
    ))}
  </div>
));

/** Scrollable search results body inside the docs topbar search dialog. */
export const DocsSearchPanel = component$<DocsSearchPanelProps>((props) => {
  const query = props.query.trim();
  const hasResults = props.results.pages.length > 0 || props.results.headings.length > 0;
  const totalMatches = props.results.pageTotal + props.results.headingTotal;
  const truncated =
    props.results.pageTotal > props.results.pages.length ||
    props.results.headingTotal > props.results.headings.length;

  return (
    <div class="max-h-[min(62dvh,520px)] overflow-y-auto p-2">
      {query.length === 0 ? (
        <p class="px-3 py-3 text-[12px] leading-relaxed text-[var(--text-secondary)]">
          Search titles, headings and source paths across {DOC_PAGES.length} pages. Press{" "}
          <kbd class={kbdClass}>Esc</kbd> to close.
        </p>
      ) : !hasResults ? (
        <div class="px-3 py-4">
          <p class="text-[13px] leading-snug font-medium text-[var(--text-primary)]">
            No pages or headings match “{query}”.
          </p>
          <p class="mt-1 text-[12px] leading-relaxed text-[var(--text-secondary)]">
            Try a shorter term or browse the groups in the sidebar.
          </p>
        </div>
      ) : (
        <>
          <div class="flex items-center justify-between gap-3 px-3 pt-1.5 pb-1">
            <span class="text-[11px] font-medium text-[var(--text-tertiary)]">
              {totalMatches} {totalMatches === 1 ? "match" : "matches"}
            </span>
            <span class="font-mono text-[10px] text-[var(--text-tertiary)]">Find in docs</span>
          </div>
          {props.results.pages.length > 0 ? (
            <PageHits
              hits={props.results.pages}
              query={props.query}
              onSelect$={props.onSelect$}
            />
          ) : null}
          {props.results.headings.length > 0 ? (
            <HeadingHits
              hits={props.results.headings}
              query={props.query}
              onSelect$={props.onSelect$}
            />
          ) : null}
          {truncated ? (
            <p class="px-3 pt-2 pb-1 text-[11px] text-[var(--text-tertiary)]">
              Showing the closest matches. Refine the query to narrow results.
            </p>
          ) : null}
        </>
      )}
    </div>
  );
});
