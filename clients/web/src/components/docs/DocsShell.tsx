import {
  $,
  component$,
  useComputed$,
  useOnDocument,
  useSignal,
  useTask$,
} from "@qwik.dev/core";
import { useLocation } from "@qwik.dev/router";
import { Icon } from "~/components/Icon";
import { focusRing } from "~/components/ui/cx";
import { DOC_PAGES, getDocNeighbors, resolveDocPage } from "~/lib/docs";
import "~/styles/docs.css";
import { DocsNav } from "./DocsNav";
import { DocsToc } from "./DocsToc";
import { DocsTopbar } from "./DocsTopbar";

async function copyText(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      /* Fall through to the legacy path when clipboard access is blocked. */
    }
  }
  if (typeof document === "undefined") return false;

  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.top = "0";
  area.style.left = "0";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.focus();
  area.select();

  let copied: boolean;
  try {
    copied = document.execCommand("copy");
  } catch {
    copied = false;
  }
  area.remove();
  return copied;
}

const pagerCard =
  "group flex min-w-0 flex-col gap-1 rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[var(--surface-0)] p-3 hover:border-[var(--accent-border)] hover:bg-[var(--surface-2)] max-lg:min-h-12";

export const DocsShell = component$(() => {
  const location = useLocation();
  const page = useComputed$(() => resolveDocPage(location.url.pathname));
  const neighbors = useComputed$(() => {
    const current = page.value;
    return current ? getDocNeighbors(current.slug) : { prev: null, next: null };
  });
  const drawerOpen = useSignal(false);

  const closeDrawer = $(() => {
    drawerOpen.value = false;
  });

  // Close the mobile drawer whenever the route changes (link click, back/forward).
  useTask$(({ track }) => {
    track(() => location.url.pathname);
    drawerOpen.value = false;
  });

  useOnDocument(
    "click",
    $((event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const button = target.closest<HTMLButtonElement>("[data-copy-target]");
      if (!button) return;
      const codeId = button.dataset.copyTarget;
      const codeEl = codeId ? document.getElementById(codeId) : null;
      if (!codeEl) return;

      const original = button.dataset.label ?? button.textContent ?? "Copy";
      button.dataset.label = original;
      void copyText(codeEl.textContent ?? "").then((copied) => {
        button.textContent = copied ? "Copied" : "Copy failed";
        window.setTimeout(() => {
          if (button.isConnected) button.textContent = original;
        }, 1400);
      });
    }),
  );

  const current = page.value;
  const prev = neighbors.value.prev;
  const next = neighbors.value.next;

  return (
    <div class="page-enter min-h-dvh overflow-x-clip bg-[var(--surface-0)] font-sans text-[13.5px] text-[var(--text-primary)] antialiased">
      <DocsTopbar
        onOpenDrawer$={() => {
          drawerOpen.value = true;
        }}
      />

      <div class="mx-auto grid w-full max-w-[1560px] grid-cols-1 gap-6 px-3 pt-4 pb-12 sm:px-5 lg:grid-cols-[236px_minmax(0,1fr)] lg:px-6 lg:pt-5 xl:grid-cols-[236px_minmax(0,1fr)_216px]">
        <aside class="hidden lg:block">
          <div class="sticky top-20 max-h-[calc(100dvh-96px)] overflow-y-auto pr-1 pb-8">
            <div class="mb-4 flex items-baseline justify-between gap-2 px-3">
              <span class="text-[12px] font-semibold text-[var(--text-primary)]">All docs</span>
              <span class="font-mono text-[10px] text-[var(--text-tertiary)]">
                {DOC_PAGES.length} pages
              </span>
            </div>
            <DocsNav activeSlug={current?.slug} />
          </div>
        </aside>

        <main class="min-w-0">
          <article class="min-w-0 overflow-hidden rounded-[var(--radius-2xl)] border border-[var(--border-strong)] bg-[var(--surface-1)]">
            {current ? (
              <>
                <header class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-b border-[var(--border-subtle)] px-4 pt-4 pb-3 sm:px-7 lg:px-10">
                  <span class="text-[11.5px] font-medium text-[var(--text-secondary)]">
                    {current.groupLabel}
                    {current.subgroup ? ` / ${current.subgroup}` : ""}
                  </span>
                  <span class="font-mono text-[10px] leading-none text-[var(--text-tertiary)]">
                    {current.source}
                  </span>
                </header>

                <div class="px-4 py-6 sm:px-7 sm:py-7 lg:px-10 lg:py-9">
                  <div class="docs-prose" dangerouslySetInnerHTML={current.html} />
                </div>

                {prev || next ? (
                  <footer class="border-t border-[var(--border-subtle)] px-4 py-4 sm:px-7 lg:px-10">
                    <nav
                      aria-label="Previous and next pages"
                      class="grid gap-2.5 sm:grid-cols-2"
                    >
                      {prev ? (
                        <a
                          href={`/docs/${prev.slug}/`}
                          class={`${pagerCard} ${focusRing}`}
                        >
                          <span class="flex items-center gap-1.5 text-[11px] leading-none text-[var(--text-tertiary)]">
                            <svg
                              width="12"
                              height="12"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              stroke-width="2"
                              stroke-linecap="round"
                              stroke-linejoin="round"
                              aria-hidden="true"
                              class="shrink-0 transition-transform duration-150 group-hover:-translate-x-0.5"
                            >
                              <path d="m15 18-6-6 6-6" />
                            </svg>
                            Previous
                          </span>
                          <span class="font-display text-[15px] leading-tight font-bold tracking-[-0.025em] break-words text-[var(--text-primary)]">
                            {prev.navTitle}
                          </span>
                        </a>
                      ) : (
                        <span class="hidden sm:block" aria-hidden="true" />
                      )}
                      {next ? (
                        <a
                          href={`/docs/${next.slug}/`}
                          class={`${pagerCard} sm:col-start-2 sm:items-end sm:text-right ${focusRing}`}
                        >
                          <span class="flex items-center gap-1.5 text-[11px] leading-none text-[var(--text-tertiary)]">
                            Next
                            <svg
                              width="12"
                              height="12"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              stroke-width="2"
                              stroke-linecap="round"
                              stroke-linejoin="round"
                              aria-hidden="true"
                              class="shrink-0 transition-transform duration-150 group-hover:translate-x-0.5"
                            >
                              <path d="m9 18 6-6-6-6" />
                            </svg>
                          </span>
                          <span class="font-display text-[15px] leading-tight font-bold tracking-[-0.025em] break-words text-[var(--text-primary)]">
                            {next.navTitle}
                          </span>
                        </a>
                      ) : null}
                    </nav>
                  </footer>
                ) : null}
              </>
            ) : (
              <div class="flex flex-col items-start gap-4 px-5 py-10 sm:px-8 sm:py-12 lg:px-10">
                <p class="font-mono text-[11px] leading-none text-[var(--text-tertiary)]">
                  /docs/
                </p>
                <h1 class="font-display text-[clamp(2.2rem,5vw,3.4rem)] leading-[0.95] font-extrabold tracking-[-0.05em] text-[var(--text-primary)]">
                  Page not found
                </h1>
                <p class="max-w-[440px] text-[14px] leading-relaxed text-[var(--text-secondary)]">
                  There is no documentation page at this address. Pick a page from the sidebar or
                  start with the overview.
                </p>
                <a
                  href="/docs/"
                  class={`inline-flex rounded-full border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--text-secondary)] hover:border-[var(--accent-border)] hover:text-[var(--accent-text)] max-lg:min-h-10 max-lg:items-center ${focusRing}`}
                >
                  Open overview
                </a>
              </div>
            )}
          </article>
        </main>

        <aside class="hidden xl:block">
          <div class="sticky top-20 max-h-[calc(100dvh-96px)] overflow-y-auto pr-1 pb-8">
            {current ? <DocsToc headings={current.outline} /> : null}
          </div>
        </aside>
      </div>

      {drawerOpen.value ? (
        <div class="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            aria-label="Close docs navigation"
            onClick$={closeDrawer}
            class="docs-backdrop absolute inset-0"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Docs navigation"
            class="absolute inset-y-0 left-0 flex w-[min(320px,88vw)] flex-col border-r border-[var(--border-strong)] bg-[var(--surface-1)] shadow-[var(--shadow-2)]"
          >
            <div class="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-3">
              <a
                href="/docs/"
                class={`flex items-center gap-2 rounded-full px-2 py-1.5 ${focusRing}`}
              >
                <span class="font-display text-[19px] leading-none font-extrabold tracking-[-0.05em] text-[var(--text-primary)]">
                  Chat docs
                </span>
                <span class="font-mono text-[10px] leading-none text-[var(--text-tertiary)]">
                  {DOC_PAGES.length} pages
                </span>
              </a>
              <button
                type="button"
                aria-label="Close docs navigation"
                onClick$={closeDrawer}
                class={`inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-0)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] ${focusRing}`}
              >
                <Icon name="x" size={16} />
              </button>
            </div>

            <div class="min-h-0 flex-1 overflow-y-auto px-3 py-4">
              <DocsNav activeSlug={current?.slug} />
            </div>

            <div class="shrink-0 border-t border-[var(--border-subtle)] p-3">
              <a
                href="/"
                class={`flex items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3.5 py-2 text-[12px] font-medium text-[var(--text-secondary)] hover:border-[var(--accent-border)] hover:text-[var(--accent-text)] ${focusRing}`}
              >
                Back to preview
              </a>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
});
