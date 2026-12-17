import { component$ } from "@qwik.dev/core";
import type { DocumentHead } from "@qwik.dev/router";
import { Link } from "@qwik.dev/router";
import SettingsMenu from "~/components/SettingsMenu";
import { CursorStudio } from "~/components/ui/CursorStudio";
import { focusRing } from "~/components/ui/cx";

export default component$(() => {
  return (
    <div class="page-enter min-h-screen overflow-x-clip bg-[var(--surface-0)] font-sans text-[13.5px] text-[var(--text-primary)] antialiased">
      <div class="w-full px-4 py-6 sm:px-6 sm:py-8 lg:px-10 xl:px-14 2xl:px-16">
        <header class="pb-7 sm:pb-9">
          <div class="flex flex-wrap items-center justify-between gap-4">
            <Link
              href="/"
              class={`group inline-flex items-center gap-2 rounded-[var(--radius-sm)] text-[13px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:text-[var(--text-primary)] max-lg:min-h-10 max-lg:py-2 ${focusRing}`}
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
              <Link
                href="/design/"
                class={`inline-flex rounded-full border border-[var(--border-subtle)] bg-[var(--surface-1)] px-3 py-1.5 text-[12px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:border-[var(--accent-border)] hover:text-[var(--accent-text)] max-lg:min-h-10 max-lg:items-center max-lg:px-3.5 ${focusRing}`}
              >
                Design lab
              </Link>
              <SettingsMenu />
            </div>
          </div>

          <div class="mt-8 grid gap-7 sm:mt-11 sm:gap-9 lg:grid-cols-[minmax(0,1fr)_328px] lg:items-end lg:gap-12">
            <div class="min-w-0">
              <p class="inline-flex items-center gap-2 rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3 py-1 font-mono text-[10px] leading-none font-semibold tracking-[0.08em] text-[var(--accent-text)] uppercase">
                <span aria-hidden="true" class="size-1.5 rounded-full bg-[var(--accent-2)]" />
                Cursor studio
              </p>
              <h1 class="mt-5 font-display text-[clamp(3.5rem,8vw,7rem)] leading-[0.84] font-extrabold tracking-[-0.058em] text-[var(--text-primary)] sm:mt-6">
                Shape the
                <span class="block">
                  pointer<span class="text-[var(--accent-text)]">.</span>
                </span>
              </h1>
              <p class="mt-4 max-w-[560px] font-display text-[clamp(1.45rem,2.6vw,2.2rem)] leading-[1.02] font-bold tracking-[-0.035em] text-[var(--text-primary)] sm:mt-5">
                Make it <span class="text-[var(--accent-text)]">entirely</span> yours.
              </p>
              <p class="mt-4 max-w-[560px] text-[14px] leading-relaxed text-[var(--text-secondary)] sm:mt-5 sm:text-[14.5px]">
                Five tailless arrowheads with folded depth, matched to your palette by default.
                Pick a silhouette, tune the ink and accent, then test every state right on this
                page — saved to this device.
              </p>
            </div>

            <aside class="relative overflow-hidden rounded-[var(--radius-xl)] border border-[var(--accent-border)] bg-[var(--accent-soft)] p-4 sm:p-5 lg:p-6">
              <span
                aria-hidden="true"
                class="absolute inset-x-0 top-0 h-1 bg-[linear-gradient(90deg,var(--accent),var(--accent-2))]"
              />
              <div class="flex items-center justify-between gap-3">
                <span class="font-mono text-[10px] font-semibold tracking-[0.12em] text-[var(--accent-text)] uppercase">
                  Pointer spec
                </span>
                <span class="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-2 py-0.5 font-mono text-[9.5px] leading-none font-bold tracking-[0.08em] text-[var(--text-on-accent)] uppercase">
                  <span aria-hidden="true" class="size-1 rounded-full bg-[var(--text-on-accent)]" />
                  Live
                </span>
              </div>
              <p class="mt-3 font-display text-[27px] leading-[0.92] font-extrabold tracking-[-0.04em] text-[var(--text-primary)]">
                Five shapes.
                <br />
                Four states.
                <br />
                <span class="text-[var(--accent-text)]">One pointer.</span>
              </p>
              <dl class="mt-5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2.5 border-t border-[var(--accent-border)] pt-4 text-[12px] leading-snug">
                <dt class="font-mono text-[10px] font-medium tracking-[0.04em] text-[var(--accent-text)]">
                  Default
                </dt>
                <dd class="text-[var(--text-primary)]">Folded V · two planes, one crease</dd>
                <dt class="font-mono text-[10px] font-medium tracking-[0.04em] text-[var(--accent-text)]">
                  Color
                </dt>
                <dd class="text-[var(--text-primary)]">
                  Follows palette, or custom ink &amp; accent
                </dd>
                <dt class="font-mono text-[10px] font-medium tracking-[0.04em] text-[var(--accent-text)]">
                  Motion
                </dt>
                <dd class="text-[var(--text-primary)]">Grows on fast sweeps, settles back</dd>
                <dt class="font-mono text-[10px] font-medium tracking-[0.04em] text-[var(--accent-text)]">
                  Saved
                </dt>
                <dd class="text-[var(--text-primary)]">
                  Locally · instant across every route
                </dd>
              </dl>
            </aside>
          </div>
        </header>

        <main>
          <CursorStudio />
        </main>

        <footer class="mt-8 flex flex-wrap items-baseline justify-between gap-2 border-t-2 border-[var(--border-strong)] pt-6 pb-2 sm:mt-12">
          <span class="font-display text-[15px] leading-none font-extrabold tracking-[-0.03em] text-[var(--text-primary)]">
            Chat PC client <span class="text-[var(--accent-text)]">/ cursor studio</span>
          </span>
          <span class="font-mono text-[10.5px] text-[var(--text-tertiary)]">
            five shapes · four states · one pointer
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
