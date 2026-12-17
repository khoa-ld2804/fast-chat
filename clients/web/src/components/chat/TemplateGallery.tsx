import { $, component$, useOnWindow, useSignal, type JSXChildren } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import SettingsMenu from "~/components/SettingsMenu";
import { Workspace, type WorkspaceTemplate } from "./Workspace";
import { cx } from "./primitives";

interface TemplateDef {
  id: string;
  index: string;
  name: string;
  description: string;
  tags: string[];
  template: WorkspaceTemplate;
  route: string;
  frameHeight: string;
}

const TEMPLATES: TemplateDef[] = [
  {
    id: "chat",
    index: "01",
    name: "Chat workspace",
    description:
      "The full workspace: channels in the left rail, a conversation with replies, reactions and attachments in the middle, and a composer that holds its ground.",
    tags: ["Three panes", "Threads", "Attachments"],
    template: "chat",
    route: "chat.local/#design",
    frameHeight: "h-[880px] max-md:h-[640px]",
  },
  {
    id: "threads",
    index: "02",
    name: "Threads",
    description:
      "A focused side panel for one conversation. The parent stays in view, replies stack cleanly, and the reply box waits at the foot of the panel.",
    tags: ["Side panel", "Focus", "Replies"],
    template: "threads",
    route: "chat.local/#design/thread/m-design-07",
    frameHeight: "h-[700px] max-md:h-[620px]",
  },
  {
    id: "search",
    index: "03",
    name: "Command search",
    description:
      "A command palette with scope tabs, matched text and keyboard hints. It opens over a dimmed workspace so context is never lost.",
    tags: ["Overlay", "Scopes", "Keyboard"],
    template: "search",
    route: "chat.local/#design?search=design+tokens",
    frameHeight: "h-[680px] max-md:h-[560px]",
  },
  {
    id: "voice",
    index: "04",
    name: "Voice room",
    description:
      "A connected call rendered as portrait plates, a floating control dock, and an in-call chat rail. The sidebar keeps participants close while you talk.",
    tags: ["Call", "Controls", "In-call chat"],
    template: "voice",
    route: "chat.local/#design-critique/voice",
    frameHeight: "h-[700px] max-md:h-[620px]",
  },
  {
    id: "empty",
    index: "05",
    name: "Empty state",
    description:
      "Nothing selected, nothing broken. A clean starting point with one clear action, a way back to recent rooms, and only the shortcuts worth remembering.",
    tags: ["Zero state", "Shortcuts", "Recent rooms"],
    template: "empty",
    route: "chat.local/",
    frameHeight: "h-[720px] max-md:h-[560px]",
  },
  {
    id: "settings",
    index: "06",
    name: "Settings dialog",
    description:
      "Profile, palette, notifications and build details in one centred dialog, with the workspace dimmed behind it and a toast to confirm the save.",
    tags: ["Dialog", "Palette", "Toggles"],
    template: "settings",
    route: "chat.local/#design/settings",
    frameHeight: "h-[800px] max-md:h-[640px]",
  },
];

const cap = "font-mono text-[9.5px] font-semibold uppercase tracking-[0.15em]";
const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]";
const brandMark =
  "grid size-8 shrink-0 place-items-center rounded-[var(--radius-sm)] bg-[linear-gradient(135deg,var(--accent),var(--accent-2))] font-display text-[17px] font-extrabold leading-none text-[var(--text-on-accent)]";

const WindowFrame = ({ tpl, children }: { tpl: TemplateDef; children: JSXChildren }) => (
  <div class="relative overflow-hidden rounded-[var(--radius-xl)] border border-[var(--border-strong)] bg-[var(--surface-1)] shadow-[0_30px_80px_-34px_color-mix(in_srgb,var(--accent)_55%,transparent),var(--shadow-2)]">
    <div class="relative flex h-12 items-center gap-2.5 border-b border-[var(--border-strong)] bg-[linear-gradient(90deg,var(--surface-2),var(--surface-1))] px-3 sm:gap-3 sm:px-4">
      <span
        aria-hidden="true"
        class="absolute inset-x-0 top-0 h-[2px] bg-[linear-gradient(90deg,var(--accent),var(--accent-2))]"
      />
      <span class="grid size-7 shrink-0 place-items-center rounded-[var(--radius-sm)] bg-[var(--accent)] font-mono text-[10px] font-bold tabular-nums text-[var(--text-on-accent)] shadow-[0_4px_12px_-4px_color-mix(in_srgb,var(--accent)_70%,transparent)]">
        {tpl.index}
      </span>
      <span class="truncate font-display text-[14px] font-bold tracking-[-0.02em] text-[var(--text-primary)]">
        {tpl.name}
      </span>
      <span class="ml-auto hidden min-w-0 items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[color-mix(in_srgb,var(--surface-0)_75%,transparent)] px-2.5 py-1 font-mono text-[9.5px] text-[var(--text-tertiary)] sm:inline-flex">
        <Icon name="lock" size={10} class="shrink-0" />
        <span class="truncate">{tpl.route}</span>
      </span>
      <span
        class={cx(
          cap,
          "hidden shrink-0 items-center gap-1.5 rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-1 text-[9px] text-[var(--accent-text)] sm:inline-flex",
        )}
      >
        <span class="relative flex size-1.5" aria-hidden="true">
          <span class="absolute inline-flex size-full rounded-full bg-[var(--accent-2)] opacity-70 motion-safe:animate-ping" />
          <span class="relative inline-flex size-1.5 rounded-full bg-[var(--accent-2)]" />
        </span>
        Live
      </span>
    </div>
    <div
      class={cx(
        "relative flex min-h-0 flex-col overflow-hidden bg-[var(--surface-0)]",
        tpl.frameHeight,
      )}
    >
      {children}
    </div>
  </div>
);

export const TemplateGallery = component$(() => {
  const active = useSignal(TEMPLATES[0].id);

  useOnWindow(
    "scroll",
    $(() => {
      if (typeof document === "undefined") return;
      const threshold = window.matchMedia("(min-width: 768px)").matches ? 150 : 180;
      let current = TEMPLATES[0].id;
      for (const tpl of TEMPLATES) {
        const el = document.getElementById(tpl.id);
        if (el && el.getBoundingClientRect().top <= threshold) current = tpl.id;
      }
      active.value = current;
    }),
  );

  return (
    <div class="page-enter min-h-dvh overflow-x-clip bg-[var(--surface-0)] font-sans text-[13.5px] text-[var(--text-primary)] antialiased">
      {/* Top bar */}
      <header class="sticky top-0 z-40 border-b border-[var(--border-subtle)] bg-[color-mix(in_srgb,var(--surface-0)_90%,transparent)] backdrop-blur-md">
        <div class="flex h-14 w-full items-center gap-3 px-4 sm:h-16 sm:gap-5 sm:px-8 lg:px-10 xl:px-14">
          <a
            href="/"
            class={cx(
              "flex shrink-0 items-center gap-2.5 rounded-[var(--radius-sm)] max-md:min-h-10",
              focusRing,
            )}
          >
            <span class={brandMark} aria-hidden="true">
              C
            </span>
            <span class="flex items-baseline gap-2">
              <span class="font-display text-[24px] font-extrabold leading-none tracking-[-0.055em] text-[var(--text-primary)]">
                Chat
              </span>
              <span class="rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[8.5px] font-bold uppercase leading-none tracking-[0.14em] text-[var(--accent-text)]">
                Preview
              </span>
            </span>
          </a>

          <span class="hidden h-4 w-px bg-[var(--border-strong)] sm:block" aria-hidden="true" />

          <nav aria-label="Preview pages" class="hidden items-center gap-1.5 md:flex">
            <a
              href="/"
              class={cx(
                "rounded-[var(--radius-sm)] px-3 py-2 text-[12.5px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--surface-1)] hover:text-[var(--text-primary)]",
                focusRing,
              )}
            >
              Workspace
            </a>
            <a
              href="/templates"
              aria-current="page"
              class={cx(
                "relative rounded-[var(--radius-sm)] px-3 py-2 text-[12.5px] font-semibold text-[var(--text-primary)] after:absolute after:inset-x-3 after:bottom-0 after:h-[2px] after:rounded-full after:bg-[linear-gradient(90deg,var(--accent),var(--accent-2))] after:content-['']",
                focusRing,
              )}
            >
              Templates
            </a>
            <a
              href="/design"
              class={cx(
                "rounded-[var(--radius-sm)] px-3 py-2 text-[12.5px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--surface-1)] hover:text-[var(--text-primary)]",
                focusRing,
              )}
            >
              Design lab
            </a>
          </nav>

          <div class="ml-auto flex items-center gap-2">
            <SettingsMenu />
          </div>
        </div>

        <nav
          aria-label="Preview pages"
          class="flex items-center gap-1 overflow-x-auto border-t border-[var(--border-subtle)] px-3 [-webkit-overflow-scrolling:touch] [scrollbar-width:none] md:hidden [&::-webkit-scrollbar]:hidden"
        >
          <a
            href="/"
            class={cx(
              "inline-flex h-10 shrink-0 items-center rounded-[var(--radius-sm)] px-2.5 text-[12px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--surface-1)] hover:text-[var(--text-primary)]",
              focusRing,
            )}
          >
            Workspace
          </a>
          <a
            href="/templates"
            aria-current="page"
            class={cx(
              "inline-flex h-10 shrink-0 items-center rounded-[var(--radius-sm)] bg-[var(--accent-soft)] px-2.5 text-[12px] font-semibold text-[var(--accent-text)]",
              focusRing,
            )}
          >
            Templates
          </a>
          <a
            href="/design"
            class={cx(
              "inline-flex h-10 shrink-0 items-center rounded-[var(--radius-sm)] px-2.5 text-[12px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--surface-1)] hover:text-[var(--text-primary)]",
              focusRing,
            )}
          >
            Design lab
          </a>
        </nav>
      </header>

      <main class="w-full px-4 pb-14 sm:px-8 sm:pb-20 lg:px-10 xl:px-14">
        {/* Bold product-editorial hero */}
        <section class="relative mt-4 overflow-hidden rounded-[var(--radius-xl)] border border-[var(--border-strong)] bg-[var(--surface-1)] shadow-[var(--shadow-1)] sm:mt-6 lg:mt-8">
          <div
            aria-hidden="true"
            class="pointer-events-none absolute inset-x-0 top-0 h-1 bg-[linear-gradient(90deg,var(--accent),var(--accent-2))]"
          />
          <div
            aria-hidden="true"
            class="pointer-events-none absolute -right-32 -top-44 size-[560px] rounded-full opacity-60"
            style={{
              background:
                "radial-gradient(circle, color-mix(in oklab, var(--accent) 52%, transparent), transparent 68%)",
            }}
          />
          <div
            aria-hidden="true"
            class="pointer-events-none absolute -bottom-48 -left-24 size-[440px] rounded-full opacity-45"
            style={{
              background:
                "radial-gradient(circle, color-mix(in oklab, var(--accent-2) 36%, transparent), transparent 70%)",
            }}
          />
          <div
            aria-hidden="true"
            class="pointer-events-none absolute inset-0 opacity-60"
            style={{
              backgroundImage:
                "linear-gradient(to right, color-mix(in oklab, var(--border-subtle) 55%, transparent) 1px, transparent 1px), linear-gradient(to bottom, color-mix(in oklab, var(--border-subtle) 55%, transparent) 1px, transparent 1px)",
              backgroundSize: "56px 56px",
              maskImage: "linear-gradient(to bottom, black, transparent 88%)",
            }}
          />
          <div
            aria-hidden="true"
            class="pointer-events-none absolute -bottom-16 right-4 hidden select-none font-display text-[300px] font-extrabold leading-none tracking-[-0.08em] text-[var(--accent)] opacity-[0.07] lg:block"
          >
            06
          </div>

          <div class="relative grid gap-5 p-4 sm:gap-9 sm:p-8 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-end lg:gap-12 lg:p-10 xl:gap-16 xl:p-12">
            <div class="min-w-0">
              <div class="inline-flex items-center gap-2.5 rounded-full border border-[var(--border-strong)] bg-[color-mix(in_srgb,var(--surface-0)_72%,transparent)] py-1 pl-1.5 pr-3">
                <span class="grid size-5 place-items-center rounded-full bg-[var(--accent)] text-[var(--text-on-accent)]">
                  <Icon name="sparkles" size={11} />
                </span>
                <span class={cx(cap, "text-[var(--text-secondary)]")}>Template gallery</span>
                <span class="font-mono text-[9.5px] font-bold tabular-nums text-[var(--accent-text)]">
                  06
                </span>
              </div>

              <h1 class="mt-5 pb-[0.06em] text-balance font-display text-[clamp(2.75rem,12.5vw,4.25rem)] font-extrabold leading-[0.9] tracking-[-0.055em] text-[var(--text-primary)] sm:mt-6 sm:text-[68px] lg:text-[clamp(3.9rem,6vw,5.8rem)] lg:leading-[0.87]">
                Six live views.
                <span class="mt-1 block bg-[linear-gradient(100deg,var(--accent-text),var(--accent-2))] bg-clip-text text-transparent">
                  One workspace.
                </span>
              </h1>

              <p class="mt-4 max-w-[54ch] text-[14px] leading-relaxed text-[var(--text-secondary)] sm:mt-6 sm:text-[14.5px]">
                Every plate below is a live Qwik view rendered from the same local mock. The
                interface is drawn entirely from semantic tokens, so light, dark and every palette
                settle in everywhere at once.
              </p>

              <div class="mt-6 flex flex-wrap items-center gap-3 sm:mt-8 sm:gap-4">
                <a
                  href="/"
                  class={cx(
                    "inline-flex h-11 items-center gap-2.5 rounded-[var(--radius-md)] bg-[var(--accent)] px-5 text-[13px] font-semibold text-[var(--text-on-accent)] shadow-[0_10px_26px_-10px_color-mix(in_srgb,var(--accent)_85%,transparent)] transition-all duration-150 hover:bg-[var(--accent-hover)] motion-safe:hover:-translate-y-px max-sm:w-full max-sm:justify-center",
                    focusRing,
                  )}
                >
                  Open the live workspace
                  <Icon name="arrow-down" size={13} class="rotate-[-90deg]" />
                </a>
                <a
                  href="#chat"
                  onClick$={() => (active.value = "chat")}
                  class={cx(
                    "inline-flex h-11 items-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[color-mix(in_srgb,var(--surface-0)_72%,transparent)] px-4 text-[13px] font-semibold text-[var(--text-primary)] transition-colors duration-150 hover:border-[var(--accent-border)] hover:bg-[var(--surface-2)] max-sm:w-full max-sm:justify-center",
                    focusRing,
                  )}
                >
                  Browse the plates
                  <Icon name="arrow-down" size={13} class="text-[var(--accent-text)]" />
                </a>
              </div>

              <div class="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[var(--border-strong)] pt-4 sm:mt-8 sm:gap-x-5 sm:gap-y-2.5 sm:pt-5">
                <span
                  class={cx(
                    cap,
                    "flex items-center gap-2 text-[var(--text-secondary)]",
                  )}
                >
                  <span class="flex items-center gap-1" aria-hidden="true">
                    <span class="size-2 rounded-full bg-[var(--accent)]" />
                    <span class="size-2 rounded-full bg-[var(--accent-2)]" />
                    <span class="size-2 rounded-full bg-[var(--success)]" />
                    <span class="size-2 rounded-full bg-[var(--warning)]" />
                  </span>
                  Four palettes · light &amp; dark
                </span>
                <span class="hidden h-3 w-px bg-[var(--border-strong)] sm:block" aria-hidden="true" />
                <span class={cx(cap, "text-[var(--text-tertiary)]")}>Live Qwik embeds</span>
              </div>
            </div>

            {/* Table of contents */}
            <aside
              aria-label="Gallery contents"
              class="relative rounded-[var(--radius-lg)] border border-[var(--border-strong)] bg-[color-mix(in_srgb,var(--surface-0)_78%,transparent)] p-3.5 shadow-[var(--shadow-1)] sm:p-5"
            >
              <div class="flex items-center justify-between gap-3 pb-3">
                <span class={cx(cap, "text-[var(--text-tertiary)]")}>Contents</span>
                <span class="rounded-full bg-[var(--accent)] px-2 py-0.5 font-mono text-[9px] font-bold tabular-nums text-[var(--text-on-accent)]">
                  06
                </span>
              </div>
              <ol class="m-0 list-none p-0">
                {TEMPLATES.map((tpl) => {
                  const current = active.value === tpl.id;
                  return (
                    <li key={tpl.id} class="border-t border-[var(--border-subtle)]">
                      <a
                        href={`#${tpl.id}`}
                        onClick$={() => (active.value = tpl.id)}
                        aria-current={current ? "location" : undefined}
                        class={cx(
                          "group flex items-center gap-3 rounded-[var(--radius-sm)] px-2 py-2.5 transition-colors duration-150 hover:bg-[var(--surface-2)] max-md:min-h-11",
                          focusRing,
                        )}
                      >
                        <span
                          class={cx(
                            cap,
                            "w-5 shrink-0 tabular-nums transition-colors duration-150",
                            current
                              ? "text-[var(--accent-text)]"
                              : "text-[var(--text-tertiary)]",
                          )}
                        >
                          {tpl.index}
                        </span>
                        <span
                          class={cx(
                            "min-w-0 flex-1 truncate font-display text-[15px] font-semibold leading-tight tracking-[-0.015em] transition-colors duration-150 group-hover:text-[var(--accent-text)]",
                            current ? "text-[var(--accent-text)]" : "text-[var(--text-primary)]",
                          )}
                        >
                          {tpl.name}
                        </span>
                        <Icon
                          name="chevron-right"
                          size={13}
                          class="shrink-0 -translate-x-1 text-[var(--text-tertiary)] opacity-0 transition-all duration-150 group-hover:translate-x-0 group-hover:opacity-100"
                        />
                      </a>
                    </li>
                  );
                })}
              </ol>
              <p class="mt-2 border-t border-[var(--border-subtle)] pt-3 text-[12px] leading-relaxed text-[var(--text-tertiary)]">
                Change palette or light with the control above —{" "}
                <span class="font-medium text-[var(--accent-text)]">all six follow.</span>
              </p>
            </aside>
          </div>
        </section>

        {/* Anchor tabs */}
        <nav
          aria-label="Template index"
          class="sticky top-[98px] z-30 -mx-4 border-b border-[var(--border-subtle)] bg-[color-mix(in_srgb,var(--surface-0)_94%,transparent)] px-3 backdrop-blur-md sm:top-[106px] sm:-mx-8 sm:px-8 md:top-16 lg:-mx-10 lg:px-10"
        >
          <div class="flex items-center gap-1 overflow-x-auto overscroll-x-contain py-0 [-webkit-overflow-scrolling:touch] [scrollbar-width:none] sm:gap-2 [&::-webkit-scrollbar]:hidden">
            {TEMPLATES.map((tpl) => {
              const current = active.value === tpl.id;
              return (
                <a
                  key={tpl.id}
                  href={`#${tpl.id}`}
                  aria-current={current ? "location" : undefined}
                  onClick$={() => (active.value = tpl.id)}
                  class={cx(
                    "relative inline-flex h-12 shrink-0 items-center gap-2 rounded-t-[var(--radius-sm)] px-3 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]",
                    cap,
                    current
                      ? "bg-[var(--accent-soft)] text-[var(--text-primary)] after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:bg-[linear-gradient(90deg,var(--accent),var(--accent-2))] after:content-['']"
                      : "text-[var(--text-tertiary)] hover:bg-[var(--surface-1)] hover:text-[var(--text-secondary)]",
                  )}
                >
                  <span
                    class={cx(
                      "tabular-nums",
                      current ? "text-[var(--accent-text)]" : "opacity-70",
                    )}
                  >
                    {tpl.index}
                  </span>
                  {tpl.name}
                </a>
              );
            })}
          </div>
        </nav>

        {/* Plates */}
        <div class="space-y-20 pt-9 sm:space-y-24 sm:pt-12 lg:space-y-28 lg:pt-16">
          {TEMPLATES.map((tpl) => (
            <section key={tpl.id} id={tpl.id} class="scroll-mt-[163px] sm:scroll-mt-[171px] md:scroll-mt-[136px]">
              <div class="flex flex-col gap-4 pb-5 sm:gap-6 sm:pb-6 lg:flex-row lg:items-end lg:justify-between lg:gap-10">
                <div class="flex min-w-0 items-start gap-3.5 sm:gap-6">
                  <div class="flex shrink-0 flex-col items-start gap-1 rounded-[var(--radius-md)] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-2 shadow-[var(--shadow-1)] sm:px-4 sm:py-3">
                    <span class={cx(cap, "text-[8px] text-[var(--accent-text)] opacity-80")}>
                      Plate
                    </span>
                    <span class="font-display text-[28px] font-extrabold tabular-nums leading-none tracking-[-0.05em] text-[var(--accent-text)] sm:text-[34px]">
                      {tpl.index}
                    </span>
                  </div>
                  <div class="min-w-0">
                    <h2 class="m-0 font-display text-[30px] font-extrabold leading-[0.95] tracking-[-0.04em] text-[var(--text-primary)] sm:text-[46px]">
                      {tpl.name}
                    </h2>
                    <p class="mt-2.5 max-w-[64ch] text-[13.5px] leading-relaxed text-[var(--text-secondary)] sm:mt-3 sm:text-[14px]">
                      {tpl.description}
                    </p>
                  </div>
                </div>
                <div class="flex shrink-0 flex-wrap items-center gap-2 lg:max-w-[420px] lg:justify-end">
                  {tpl.tags.map((tag) => (
                    <span
                      key={tag}
                      class={cx(
                        cap,
                        "inline-flex items-center gap-2 rounded-full border border-[var(--border-strong)] bg-[var(--surface-1)] px-3 py-1.5 text-[var(--text-secondary)]",
                      )}
                    >
                      <span
                        class="size-1.5 rounded-full bg-[linear-gradient(135deg,var(--accent),var(--accent-2))]"
                        aria-hidden="true"
                      />
                      {tag}
                    </span>
                  ))}
                </div>
              </div>

              <WindowFrame tpl={tpl}>
                <Workspace
                  template={tpl.template}
                  initialToast={tpl.template === "settings" ? "Settings saved" : undefined}
                />
              </WindowFrame>
            </section>
          ))}
        </div>
      </main>

      <footer class="border-t border-[var(--border-strong)] bg-[var(--surface-1)]">
        <div class="flex w-full flex-col gap-3 px-4 py-6 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-8 sm:py-8 lg:px-10 xl:px-14">
          <div class="flex items-center gap-3">
            <span class={cx(brandMark, "size-7 text-[15px]")} aria-hidden="true">
              C
            </span>
            <span class="font-display text-[17px] font-bold tracking-[-0.025em] text-[var(--text-primary)]">
              Built for calm, fast conversation.
            </span>
          </div>
          <span class="flex items-center gap-6">
            <a
              href="/"
              class={cx(
                cap,
                "rounded-[var(--radius-sm)] text-[var(--text-tertiary)] transition-colors duration-150 hover:text-[var(--text-primary)] max-md:inline-flex max-md:min-h-10 max-md:items-center",
                focusRing,
              )}
            >
              Workspace
            </a>
            <a
              href="/design"
              class={cx(
                cap,
                "rounded-[var(--radius-sm)] text-[var(--text-tertiary)] transition-colors duration-150 hover:text-[var(--text-primary)] max-md:inline-flex max-md:min-h-10 max-md:items-center",
                focusRing,
              )}
            >
              Design lab
            </a>
          </span>
        </div>
      </footer>
    </div>
  );
});
