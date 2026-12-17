import { $, component$, useOnWindow, useSignal } from "@qwik.dev/core";
import type { DocumentHead } from "@qwik.dev/router";
import { Link } from "@qwik.dev/router";
import SettingsMenu from "~/components/SettingsMenu";
import { LabControls } from "~/components/ui/LabControls";
import { LabCursorStates } from "~/components/ui/LabCursorStates";
import { LabData } from "~/components/ui/LabData";
import { LabForum } from "~/components/ui/LabForum";
import { LabFoundations } from "~/components/ui/LabFoundations";
import { LabInputs } from "~/components/ui/LabInputs";
import { LabMessaging } from "~/components/ui/LabMessaging";
import { LabOverlays } from "~/components/ui/LabOverlays";
import { LabPalettes } from "~/components/ui/LabPalettes";
import { LabTeams } from "~/components/ui/LabTeams";
import { focusRing } from "~/components/ui/cx";

const SECTIONS = [
  { id: "foundations", index: "01", title: "Foundations", summary: "Color, type, radius, icons" },
  { id: "controls", index: "02", title: "Buttons & controls", summary: "Actions, toggles, menus" },
  { id: "inputs", index: "03", title: "Inputs", summary: "Fields and composer" },
  { id: "data", index: "04", title: "Data display", summary: "People, badges, lists, loading" },
  { id: "messaging", index: "05", title: "Messaging", summary: "Bubbles, attachments, sends" },
  { id: "forum", index: "06", title: "Forum", summary: "Posts, votes, nested replies" },
  { id: "teams", index: "07", title: "Teams", summary: "Your team right, others left" },
  {
    id: "cursor-states",
    index: "08",
    title: "Cursor states",
    summary: "Rest, hand, pressed, text, disabled",
  },
  { id: "overlays", index: "09", title: "Overlays & feedback", summary: "Dialog, toasts, tooltips" },
];

export default component$(() => {
  const active = useSignal(SECTIONS[0]!.id);

  useOnWindow(
    "scroll",
    $(() => {
      if (typeof window === "undefined") return;
      let current = SECTIONS[0]!.id;
      for (const section of SECTIONS) {
        const el = document.getElementById(section.id);
        if (el && el.getBoundingClientRect().top <= 132) current = section.id;
      }
      active.value = current;
    }),
  );

  return (
    <div class="page-enter min-h-screen overflow-x-clip bg-[var(--surface-0)] font-sans text-[13.5px] text-[var(--text-primary)] antialiased">
      <div class="w-full px-4 py-6 sm:px-6 sm:py-8 lg:px-10 xl:px-14 2xl:px-16">
        <header class="pb-6 sm:pb-8">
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
                href="/cursors/"
                class={`inline-flex rounded-full border border-[var(--border-subtle)] bg-[var(--surface-1)] px-3 py-1.5 text-[12px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:border-[var(--accent-border)] hover:text-[var(--accent-text)] max-lg:min-h-10 max-lg:items-center max-lg:px-3.5 ${focusRing}`}
              >
                Cursor studio
              </Link>
              <SettingsMenu />
            </div>
          </div>

          <div class="mt-8 grid gap-7 sm:mt-11 sm:gap-9 lg:grid-cols-[minmax(0,1fr)_328px] lg:items-end lg:gap-12">
            <div class="min-w-0">
              <p class="inline-flex items-center gap-2 rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3 py-1 font-mono text-[10px] leading-none font-semibold tracking-[0.08em] text-[var(--accent-text)] uppercase">
                <span aria-hidden="true" class="size-1.5 rounded-full bg-[var(--accent-2)]" />
                Design lab · live specimens
              </p>
              <h1 class="mt-5 font-display text-[clamp(3.5rem,8vw,7rem)] leading-[0.84] font-extrabold tracking-[-0.058em] text-[var(--text-primary)] sm:mt-6">
                A design
                <span class="block">
                  system<span class="text-[var(--accent-text)]">.</span>
                </span>
              </h1>
              <p class="mt-4 max-w-[560px] font-display text-[clamp(1.45rem,2.6vw,2.2rem)] leading-[1.02] font-bold tracking-[-0.035em] text-[var(--text-primary)] sm:mt-5">
                For <span class="text-[var(--accent-text)]">conversations</span> that matter.
              </p>
              <p class="mt-4 max-w-[560px] text-[14px] leading-relaxed text-[var(--text-secondary)] sm:mt-5 sm:text-[14.5px]">
                Specimens for the PC chat client: controls, inputs, data display, messaging, forum,
                teams, cursor states and overlays. Everything below is live — switch a tab, open
                the dialog, type into the composer; Teams and cursor states are design previews.
              </p>
            </div>

            <aside class="relative overflow-hidden rounded-[var(--radius-xl)] border border-[var(--accent-border)] bg-[var(--accent-soft)] p-4 sm:p-5 lg:p-6">
              <span
                aria-hidden="true"
                class="absolute inset-x-0 top-0 h-1 bg-[linear-gradient(90deg,var(--accent),var(--accent-2))]"
              />
              <div class="flex items-center justify-between gap-3">
                <span class="font-mono text-[10px] font-semibold tracking-[0.12em] text-[var(--accent-text)] uppercase">
                  Spec sheet
                </span>
                <span class="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-2 py-0.5 font-mono text-[9.5px] leading-none font-bold tracking-[0.08em] text-[var(--text-on-accent)] uppercase">
                  <span aria-hidden="true" class="size-1 rounded-full bg-[var(--text-on-accent)]" />
                  Live
                </span>
              </div>
              <p class="mt-3 font-display text-[27px] leading-[0.92] font-extrabold tracking-[-0.04em] text-[var(--text-primary)]">
                Heavy type.
                <br />
                High contrast.
                <br />
                <span class="text-[var(--accent-text)]">Zero noise.</span>
              </p>
              <dl class="mt-5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2.5 border-t border-[var(--accent-border)] pt-4 text-[12px] leading-snug">
                <dt class="font-mono text-[10px] font-medium tracking-[0.04em] text-[var(--accent-text)]">
                  Stack
                </dt>
                <dd class="text-[var(--text-primary)]">Qwik 2 RC · Tailwind CSS 4</dd>
                <dt class="font-mono text-[10px] font-medium tracking-[0.04em] text-[var(--accent-text)]">
                  Type
                </dt>
                <dd class="text-[var(--text-primary)]">
                  Bricolage Grotesque · Geist · Geist Mono
                </dd>
                <dt class="font-mono text-[10px] font-medium tracking-[0.04em] text-[var(--accent-text)]">
                  Theme
                </dt>
                <dd class="text-[var(--text-primary)]">
                  Discord, Slack, Linear &amp; Mono · light &amp; dark
                </dd>
                <dt class="font-mono text-[10px] font-medium tracking-[0.04em] text-[var(--accent-text)]">
                  Rules
                </dt>
                <dd class="text-[var(--text-primary)]">
                  Semantic tokens · 8px rhythm · 150ms easing
                </dd>
              </dl>
            </aside>
          </div>
        </header>

        <nav
          aria-label="Lab chapters"
          class="sticky top-0 z-30 -mx-4 mt-2 border-y border-[var(--border-subtle)] bg-[color-mix(in_srgb,var(--surface-0)_92%,transparent)] backdrop-blur-md sm:-mx-6 lg:hidden"
        >
          <div class="flex items-center gap-1.5 overflow-x-auto px-4 py-2 [-webkit-overflow-scrolling:touch] [scrollbar-width:none] sm:px-6 [&::-webkit-scrollbar]:hidden">
            {SECTIONS.map((section) => {
              const current = active.value === section.id;
              return (
                <a
                  key={section.id}
                  href={`#${section.id}`}
                  aria-current={current ? "location" : undefined}
                  onClick$={() => {
                    active.value = section.id;
                  }}
                  class={`inline-flex h-11 shrink-0 items-center gap-2 rounded-full border px-3 text-[12px] font-semibold whitespace-nowrap transition-colors duration-150 ${
                    current
                      ? "border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
                      : "border-[var(--border-subtle)] bg-[var(--surface-1)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                  } ${focusRing}`}
                >
                  <span class="font-mono text-[10px] tabular-nums opacity-70">
                    {section.index}
                  </span>
                  {section.title}
                </a>
              );
            })}
          </div>
        </nav>

        <LabPalettes />

        <div class="grid gap-8 pt-8 sm:pt-9 lg:grid-cols-[204px_minmax(0,1fr)] lg:gap-10">
          <aside class="hidden lg:block">
            <nav aria-label="Design system sections" class="sticky top-8 flex flex-col gap-0.5">
              <p class="px-3 pb-2.5 font-mono text-[10px] font-semibold tracking-[0.12em] text-[var(--text-tertiary)] uppercase">
                Chapters
              </p>
              {SECTIONS.map((section) => (
                <a
                  key={section.id}
                  href={`#${section.id}`}
                  class={`group flex items-start gap-3 rounded-r-[var(--radius-sm)] border-l-2 border-transparent px-3 py-2 transition-colors duration-150 hover:border-[var(--accent)] hover:bg-[var(--surface-1)] ${focusRing}`}
                >
                  <span class="font-display text-[15px] leading-none font-extrabold tracking-[-0.04em] text-[var(--text-tertiary)] tabular-nums group-hover:text-[var(--accent-text)]">
                    {section.index}
                  </span>
                  <span class="flex min-w-0 flex-col gap-0.5">
                    <span class="text-[12.5px] leading-tight font-semibold text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]">
                      {section.title}
                    </span>
                    <span class="text-[11px] leading-snug text-[var(--text-tertiary)]">
                      {section.summary}
                    </span>
                  </span>
                </a>
              ))}
              <p class="mt-5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-1)] px-3 py-3 text-[11px] leading-relaxed text-[var(--text-tertiary)]">
                Palette is atmosphere, not decoration.{" "}
                <span class="font-medium text-[var(--text-primary)]">Switch it above.</span>
              </p>
            </nav>
          </aside>

          <main class="flex min-w-0 flex-col gap-12">
            <LabFoundations />
            <LabControls />
            <LabInputs />
            <LabData />
            <LabMessaging />
            <LabForum />
            <LabTeams />
            <LabCursorStates />
            <LabOverlays />
            <footer class="flex flex-wrap items-baseline justify-between gap-2 border-t-2 border-[var(--border-strong)] pt-6 pb-2">
              <span class="font-display text-[15px] leading-none font-extrabold tracking-[-0.03em] text-[var(--text-primary)]">
                Chat PC client <span class="text-[var(--accent-text)]">/ design lab</span>
              </span>
              <span class="font-mono text-[10.5px] text-[var(--text-tertiary)]">
                tokens → components → screens
              </span>
            </footer>
          </main>
        </div>
      </div>
    </div>
  );
});

export const head: DocumentHead = {
  title: "Design lab · Chat",
  meta: [
    {
      name: "description",
      content:
        "Discord, Slack, Linear and Mono themes, bold product typography and the live base UI kit for the PC chat client.",
    },
  ],
};
