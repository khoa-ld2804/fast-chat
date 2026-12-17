import { $, component$, useOnDocument, useSignal, useTask$ } from "@qwik.dev/core";
import { useLocation } from "@qwik.dev/router";
import { focusRing } from "~/components/ui/cx";
import {
  DOC_PAGES,
  copyText,
  getDocNeighbors,
  resolveDocPage,
  resolveDocSlug,
} from "~/lib/docs";
import "~/styles/docs.css";
import { DocsDrawer } from "./DocsDrawer";
import { DocsNav } from "./DocsNav";
import { DocsPager } from "./DocsPager";
import { DocsToc } from "./DocsToc";
import { DocsTopbar } from "./DocsTopbar";

export const DocsShell = component$(() => {
  const location = useLocation();
  // Docs navigation uses native SSR anchors, so the page is resolved once per
  // document request/render. Keeping this non-reactive avoids serializing the
  // rendered HTML string into Qwik state (it already lives in the DOM).
  const slug = resolveDocSlug(location.url.pathname);
  const current = resolveDocPage(location.url.pathname);
  const neighbors = slug ? getDocNeighbors(slug) : { prev: null, next: null };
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

  return (
    <div class="min-h-dvh overflow-x-clip bg-[var(--surface-0)] font-sans text-[13.5px] text-[var(--text-primary)] antialiased">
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
            {DocsNav({ activeSlug: current?.slug })}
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

                {DocsPager({ neighbors })}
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
            {current ? DocsToc({ headings: current.outline }) : null}
          </div>
        </aside>
      </div>

      {drawerOpen.value ? <DocsDrawer activeSlug={current?.slug} onClose$={closeDrawer} /> : null}
    </div>
  );
});
