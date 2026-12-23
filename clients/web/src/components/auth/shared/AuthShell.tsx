/** Split-screen auth shell layout, trust points and preview footnote. */
import { Slot, component$ } from "@qwik.dev/core";
import { Link } from "@qwik.dev/router";
import { Icon, type IconName } from "~/components/Icon";
import { GradientMark } from "~/components/ui/GradientMark";
import { cx, focusRing } from "~/components/ui/cx";

const TRUST_POINTS: readonly { icon: IconName; title: string; body: string }[] =
  [
    {
      icon: "lock",
      title: "Every way in, one calm place",
      body: "Passkeys first, authenticator codes when you want them, single sign-on when work requires it.",
    },
    {
      icon: "sliders",
      title: "Devices you can actually see",
      body: "Review active sessions, revoke what you don’t recognize, and keep a backup method ready.",
    },
    {
      icon: "sparkles",
      title: "Quiet by default",
      body: "No tracking, no pestering. Security notes only when something about your account changes.",
    },
  ];

/**
 * Split auth layout: brand story on the left at ≥lg, a compact surface on
 * mobile. Uses semantic tokens only so all palettes (Discord, Slack, Linear,
 * Mono, Notebook; light/dark) carry their own character. Never causes page
 * overflow: decorative washes are clipped, trust copy hides below lg.
 */
export const AuthShell = component$(() => (
  <div class="relative isolate flex min-h-dvh flex-col overflow-x-clip bg-[var(--surface-0)] text-[var(--text-primary)]">
    <div
      aria-hidden="true"
      class="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
    >
      <div class="absolute -top-56 left-1/2 h-[560px] w-[760px] max-w-[130vw] -translate-x-1/2 rounded-full bg-[var(--accent-soft)] opacity-60 blur-[120px]" />
      <div class="absolute -bottom-52 -left-40 h-[420px] w-[460px] max-w-[110vw] rounded-full bg-[var(--accent-soft)] opacity-35 blur-[110px]" />
      <div class="absolute inset-x-0 top-0 h-px bg-[linear-gradient(90deg,transparent,var(--border-strong),transparent)]" />
    </div>

    <header class="relative z-10 flex items-center justify-between gap-3 px-4 pt-4 sm:px-8 sm:pt-6">
      <Link
        href="/"
        class={cx(
          "inline-flex min-w-0 items-center gap-2 rounded-[var(--radius-sm)] px-1 py-1 no-underline",
          focusRing,
        )}
        aria-label="Fast Chat home"
      >
        <GradientMark />
        <span class="truncate font-display text-[15px] leading-none font-bold tracking-[-0.01em] text-[var(--text-primary)]">
          Fast Chat
        </span>
        <span
          class="hidden h-4 w-px bg-[var(--border-strong)] sm:block"
          aria-hidden="true"
        />
        <span class="hidden text-[12px] font-medium tracking-[0.02em] text-[var(--text-tertiary)] sm:block">
          Accounts
        </span>
      </Link>
      <Link
        href="/"
        class={cx(
          "inline-flex h-8 shrink-0 items-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-1)] px-3 text-[12px] font-medium text-[var(--text-secondary)] no-underline transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
          focusRing,
        )}
      >
        Back to chat
      </Link>
    </header>

    <main class="relative z-10 mx-auto grid w-full max-w-[1140px] flex-1 items-center gap-10 px-4 py-8 sm:px-8 sm:py-10 lg:grid-cols-[minmax(0,1fr)_minmax(380px,440px)] lg:gap-16 lg:py-14">
      <section class="hidden max-w-[520px] lg:flex lg:flex-col">
        <p class="m-0 inline-flex items-center gap-2 font-mono text-[11px] font-semibold tracking-[0.14em] text-[var(--accent-text)] uppercase">
          <span
            class="size-1.5 rounded-full bg-[var(--accent)]"
            aria-hidden="true"
          />
          Accounts &amp; security
        </p>
        <h1 class="mt-4 mb-0 font-display text-[clamp(34px,4.4vw,52px)] leading-[1.04] font-bold tracking-[-0.035em] text-[var(--text-primary)]">
          Conversations,
          <br />
          kept in your hands.
        </h1>
        <p class="mt-4 mb-0 max-w-[44ch] text-[14.5px] leading-relaxed text-[var(--text-secondary)]">
          A fast, quiet place for your team’s messages. Sign in the way that
          suits you, and keep an eye on every device that can.
        </p>

        <ul class="mt-8 mb-0 flex list-none flex-col gap-5 p-0">
          {TRUST_POINTS.map((point) => (
            <li key={point.title} class="flex items-start gap-3">
              <span class="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-1)] text-[var(--accent-text)] shadow-[var(--shadow-1)]">
                <Icon name={point.icon} size={17} />
              </span>
              <span class="min-w-0">
                <span class="block text-[13.5px] leading-snug font-semibold text-[var(--text-primary)]">
                  {point.title}
                </span>
                <span class="mt-0.5 block max-w-[42ch] text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                  {point.body}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </section>

      <div class="mx-auto flex w-full min-w-0 max-w-[440px] flex-col gap-4 lg:mx-0">
        <Slot />
        <PreviewFootnote />
      </div>
    </main>
  </div>
));

/** Honest preview note shown under every auth screen. */
export const PreviewFootnote = component$(() => (
  <p class="m-0 flex items-start justify-center gap-1.5 px-2 text-center text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
    <Icon name="lock" size={12} class="mt-[3px] shrink-0" />
    <span>
      Preview build — accounts, sessions and codes stay in this browser. No
      network requests are made.
    </span>
  </p>
));
