import { component$ } from "@qwik.dev/core";
import type { DocumentHead } from "@qwik.dev/router";
import { Link } from "@qwik.dev/router";
import SettingsMenu from "~/components/SettingsMenu";
import { CursorStudio } from "~/components/ui/CursorStudio";
import { GradientMark } from "~/components/ui/GradientMark";
import { focusRing } from "~/components/ui/cx";

export default component$(() => {
  return (
    <div class="page-enter min-h-screen overflow-x-clip bg-[var(--surface-0)] font-sans text-[13.5px] text-[var(--text-primary)] antialiased">
      <div class="w-full px-4 py-6 sm:px-6 sm:py-8 lg:px-10 xl:px-14 2xl:px-16">
        <header class="pb-7 sm:pb-9">
          <div class="flex flex-wrap items-center justify-between gap-4">
            <Link
              href="/"
              class={`group inline-flex items-center gap-2 rounded-full px-2.5 py-1.5 text-[13px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] max-lg:min-h-10 max-lg:py-2 ${focusRing}`}
            >
              <span
                aria-hidden="true"
                class="transition-transform duration-150 group-hover:-translate-x-0.5"
              >
                ←
              </span>
              Back to workspace
            </Link>
            <div class="flex items-center gap-3">
              <a
                href="/docs/"
                class={`inline-flex rounded-full border border-[var(--border-subtle)] bg-[var(--surface-1)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:border-[var(--accent-border)] hover:text-[var(--accent-text)] max-lg:min-h-10 max-lg:items-center max-lg:px-3.5 ${focusRing}`}
              >
                Docs
              </a>
              <Link
                href="/design/"
                class={`inline-flex rounded-full border border-[var(--border-subtle)] bg-[var(--surface-1)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:border-[var(--accent-border)] hover:text-[var(--accent-text)] max-lg:min-h-10 max-lg:items-center max-lg:px-3.5 ${focusRing}`}
              >
                Design lab
              </Link>
              <SettingsMenu />
            </div>
          </div>

          <div class="mt-8 grid gap-7 sm:mt-11 sm:gap-9 lg:grid-cols-[minmax(0,1fr)_328px] lg:items-end lg:gap-12">
            <div class="min-w-0">
              <p class="inline-flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-1)] py-1 pl-2.5 pr-3 text-[11.5px] leading-none font-medium text-[var(--text-secondary)]">
                <GradientMark rule />
                Cursor studio
              </p>
              <h1 class="mt-5 font-display text-[clamp(3.5rem,8vw,7rem)] leading-[0.84] font-extrabold tracking-[-0.058em] text-[var(--text-primary)] sm:mt-6">
                Shape the
                <span class="block">pointer.</span>
              </h1>
              <p class="mt-4 max-w-[560px] font-display text-[clamp(1.45rem,2.6vw,2.2rem)] leading-[1.02] font-bold tracking-[-0.035em] text-[var(--text-primary)] sm:mt-5">
                Make it entirely yours.
              </p>
              <p class="mt-4 max-w-[560px] text-[14px] leading-relaxed text-[var(--text-secondary)] sm:mt-5 sm:text-[14.5px]">
                Five tailless arrowheads with folded depth, matched to your palette by default.
                Pick a silhouette, tune the ink and accent, then test every state right on this
                page. Saved to this device.
              </p>
            </div>

            <aside class="rounded-[var(--radius-2xl)] border border-[var(--border-strong)] bg-[var(--surface-1)] p-4 sm:p-5 lg:p-6">
              <div class="flex items-center justify-between gap-3">
                <span class="text-[11.5px] font-semibold text-[var(--text-secondary)]">
                  Pointer spec
                </span>
                <span class="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-1 text-[10.5px] leading-none font-semibold text-[var(--accent-text)]">
                  <span aria-hidden="true" class="size-1.5 rounded-full bg-[var(--accent)]" />
                  Live
                </span>
              </div>
              <p class="mt-3 font-display text-[27px] leading-[0.95] font-extrabold tracking-[-0.04em] text-[var(--text-primary)]">
                Five shapes.
                <br />
                Four states.
                <br />
                One pointer.
              </p>
              <dl class="mt-5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2.5 border-t border-[var(--border-subtle)] pt-4 text-[12px] leading-snug">
                <dt class="text-[11px] font-medium text-[var(--text-tertiary)]">Default</dt>
                <dd class="text-[var(--text-primary)]">Folded V, two planes, one crease</dd>
                <dt class="text-[11px] font-medium text-[var(--text-tertiary)]">Color</dt>
                <dd class="text-[var(--text-primary)]">
                  Follows palette, or custom ink &amp; accent
                </dd>
                <dt class="text-[11px] font-medium text-[var(--text-tertiary)]">Motion</dt>
                <dd class="text-[var(--text-primary)]">Grows on fast sweeps, settles back</dd>
                <dt class="text-[11px] font-medium text-[var(--text-tertiary)]">Saved</dt>
                <dd class="text-[var(--text-primary)]">
                  Locally, instant across every route
                </dd>
              </dl>
            </aside>
          </div>
        </header>

        <main>
          <CursorStudio />
        </main>

        <footer class="mt-8 flex flex-wrap items-baseline justify-between gap-2 border-t border-[var(--border-subtle)] pt-6 pb-2 sm:mt-12">
          <span class="font-display text-[15px] leading-none font-extrabold tracking-[-0.03em] text-[var(--text-primary)]">
            Chat PC client / cursor studio
          </span>
          <span class="text-[11.5px] text-[var(--text-tertiary)]">
            Five shapes, four states, one pointer
          </span>
        </footer>
      </div>
    </div>
  );
});

export const head: DocumentHead = {
  title: "Cursor studio · Chat",
  meta: [
    {
      name: "description",
      content:
        "Customize the Chat pointer: five folded arrowhead designs, palette-matched or custom colors, size and motion.",
    },
  ],
};
