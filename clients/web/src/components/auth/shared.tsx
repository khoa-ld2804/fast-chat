import {
  $,
  Slot,
  component$,
  useId,
  useSignal,
  type JSXChildren,
  type QRL,
} from "@qwik.dev/core";
import { Link } from "@qwik.dev/router";
import { Icon, type IconName } from "~/components/Icon";
import { Button } from "~/components/ui/Button";
import { GradientMark } from "~/components/ui/GradientMark";
import { cx, focusRing } from "~/components/ui/cx";

/** Inline text-link classes matching auth surface focus treatment. */
export const authLinkClass = cx(
  "rounded-[var(--radius-sm)] font-medium text-[var(--accent-text)] underline decoration-[var(--accent-border)] underline-offset-2 transition-colors duration-150 hover:decoration-[var(--accent)]",
  focusRing,
);

/** Keyboard-friendly legal/explanatory footnote link inside auth forms. */
export function authTextButtonClass(): string {
  return cx(
    "rounded-[2px] font-medium text-[var(--accent-text)] underline decoration-[var(--accent-border)] underline-offset-2 hover:decoration-[var(--accent)] disabled:cursor-not-allowed disabled:text-[var(--text-tertiary)] disabled:no-underline",
    focusRing,
  );
}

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

export interface AuthCardProps {
  title: string;
  description?: string;
  eyebrow?: string;
  /** Back affordance shown above the heading (e.g. “Sign in instead”). */
  back?: JSXChildren;
  children?: JSXChildren;
  footer?: JSXChildren;
  class?: string;
}

/** Surface card framing every auth step. */
export const AuthCard = component$<AuthCardProps>((props) => (
  <section
    aria-label={props.title}
    class={cx(
      "w-full rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-5 shadow-[var(--shadow-2)] sm:p-7",
      props.class,
    )}
  >
    {props.back ? (
      <div class="mb-3 text-[12.5px] leading-none">{props.back}</div>
    ) : null}
    {props.eyebrow ? (
      <p class="m-0 mb-1.5 font-mono text-[10.5px] font-semibold tracking-[0.12em] text-[var(--text-tertiary)] uppercase">
        {props.eyebrow}
      </p>
    ) : null}
    <h2 class="m-0 font-display text-[24px] leading-[1.15] font-bold tracking-[-0.025em] text-[var(--text-primary)] sm:text-[27px]">
      {props.title}
    </h2>
    {props.description ? (
      <p class="mt-2 mb-0 text-[13px] leading-relaxed text-[var(--text-secondary)]">
        {props.description}
      </p>
    ) : null}
    <div class="mt-5 flex flex-col gap-4">
      <Slot />
    </div>
    {props.footer ? (
      <div class="mt-5 border-t border-[var(--border-subtle)] pt-4 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
        {props.footer}
      </div>
    ) : null}
  </section>
));

/* ------------------------------- fields --------------------------------- */

export interface AuthFieldProps {
  id?: string;
  name: string;
  label: string;
  value: string;
  onValue$: QRL<(value: string) => void>;
  type?: "text" | "email" | "password" | "tel";
  error?: string;
  hint?: string;
  placeholder?: string;
  autoComplete?: string;
  inputMode?: "text" | "email" | "numeric" | "tel" | "search";
  autoCapitalize?: "none" | "off" | "characters" | "words" | "sentences";
  maxLength?: number;
  leading?: IconName;
  trailing?: JSXChildren;
  disabled?: boolean;
  required?: boolean;
  spellCheck?: boolean;
  class?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
  onKeyDown$?: QRL<(event: KeyboardEvent) => void>;
}

/** Large auth input with label, hint/error and optional icon/trailing slot. */
export const AuthField = component$<AuthFieldProps>((props) => {
  const { onValue$, onKeyDown$ } = props;
  const generatedId = useId();
  const inputId = props.id ?? generatedId;
  const hasError = Boolean(props.error);
  const messageId = `${inputId}-message`;
  const describedBy = cx(messageId, props["aria-describedby"]) || undefined;
  const message = props.error || props.hint;

  return (
    <div class={cx("flex w-full min-w-0 flex-col gap-1.5", props.class)}>
      <label
        for={inputId}
        class="flex items-baseline justify-between gap-2 text-[12.5px] leading-none font-medium text-[var(--text-primary)]"
      >
        <span>
          {props.label}
          {props.required ? (
            <span class="ml-0.5 text-[var(--text-tertiary)]" aria-hidden="true">
              *
            </span>
          ) : null}
        </span>
      </label>
      <div
        class={cx(
          "flex h-11 w-full items-center rounded-[var(--radius-sm)] border transition-[border-color,box-shadow,background-color] duration-150 focus-within:ring-2",
          props.disabled
            ? "border-[var(--border-subtle)] bg-[var(--surface-2)] opacity-70"
            : hasError
              ? "border-[var(--danger)] bg-[var(--surface-inset)] focus-within:ring-[color:var(--danger)]"
              : "border-[var(--border-subtle)] bg-[var(--surface-inset)] hover:border-[var(--border-strong)] focus-within:border-[var(--accent-border)] focus-within:ring-[color:var(--focus-ring)]",
        )}
      >
        {props.leading ? (
          <span class="flex shrink-0 items-center pr-1 pl-3 text-[var(--text-tertiary)]">
            <Icon name={props.leading} size={16} />
          </span>
        ) : null}
        <input
          id={inputId}
          name={props.name}
          type={props.type ?? "text"}
          value={props.value}
          placeholder={props.placeholder}
          autoComplete={props.autoComplete}
          inputMode={props.inputMode}
          autoCapitalize={props.autoCapitalize}
          spellcheck={props.spellCheck ?? false}
          maxLength={props.maxLength}
          disabled={props.disabled}
          required={props.required}
          aria-label={props["aria-label"]}
          aria-invalid={hasError ? "true" : undefined}
          aria-describedby={message ? describedBy : props["aria-describedby"]}
          onInput$={(event) =>
            onValue$((event.target as HTMLInputElement).value)
          }
          onKeyDown$={(event) => onKeyDown$?.(event)}
          class={cx(
            "h-full w-full min-w-0 flex-1 bg-transparent text-[14px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)] disabled:cursor-not-allowed",
            props.leading ? "pl-1.5" : "pl-3",
            props.trailing ? "pr-1.5" : "pr-3",
          )}
        />
        {props.trailing ? (
          <span class="flex shrink-0 items-center gap-1 pr-1.5">
            {props.trailing}
          </span>
        ) : null}
      </div>
      {message ? (
        <p
          id={messageId}
          class={cx(
            "m-0 text-[12px] leading-snug",
            hasError ? "text-[var(--danger)]" : "text-[var(--text-tertiary)]",
          )}
        >
          {message}
        </p>
      ) : null}
    </div>
  );
});

const inlineActionClass = cx(
  "inline-flex h-8 shrink-0 items-center rounded-[var(--radius-sm)] px-2 text-[12px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-50",
  focusRing,
);

/** Password input with an accessible show/hide control. */
export const PasswordField = component$<
  Omit<AuthFieldProps, "type" | "trailing"> & { revealLabel?: string }
>((props) => {
  const visible = useSignal(false);
  const { revealLabel, ...field } = props;
  return (
    <AuthField
      {...field}
      type={visible.value ? "text" : "password"}
      trailing={
        <button
          type="button"
          class={inlineActionClass}
          aria-pressed={visible.value}
          aria-label={visible.value ? "Hide password" : "Show password"}
          onClick$={() => {
            visible.value = !visible.value;
          }}
        >
          {visible.value ? "Hide" : (revealLabel ?? "Show")}
        </button>
      }
    />
  );
});

/** Compact trailing text action used inside fields (e.g. recovery code modes). */
export const FieldInlineButton = component$<{
  children?: JSXChildren;
  onClick$: QRL<() => void>;
  disabled?: boolean;
  label: string;
}>((props) => {
  const onClick$ = props.onClick$;
  return (
    <button
      type="button"
      disabled={props.disabled}
      aria-label={props.label}
      class={inlineActionClass}
      onClick$={() => onClick$()}
    >
      <Slot />
    </button>
  );
});

/* ------------------------------- alerts --------------------------------- */

export type AuthAlertTone = "info" | "error" | "success" | "warning";

const alertTones: Record<AuthAlertTone, string> = {
  info: "border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]",
  success:
    "border-[var(--success)] bg-[var(--success-soft)] text-[var(--success)]",
  warning:
    "border-[var(--warning)] bg-[var(--warning-soft)] text-[var(--warning)]",
  error: "border-[var(--danger)] bg-[var(--danger-soft)] text-[var(--danger)]",
};

const alertIcons: Record<AuthAlertTone, IconName> = {
  info: "info",
  success: "check",
  warning: "alert-circle",
  error: "alert-circle",
};

/** Calm inline alert. Dynamic errors announce themselves via role="alert". */
export const AuthAlert = component$<{
  tone?: AuthAlertTone;
  title?: string;
  children?: JSXChildren;
  class?: string;
}>((props) => {
  const tone = props.tone ?? "info";
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      aria-live={tone === "error" ? "assertive" : "polite"}
      class={cx(
        "flex items-start gap-2.5 rounded-[var(--radius-md)] border px-3 py-2.5",
        alertTones[tone],
        props.class,
      )}
    >
      <Icon name={alertIcons[tone]} size={15} class="mt-0.5 shrink-0" />
      <div class="min-w-0 text-[12.5px] leading-relaxed">
        {props.title ? <p class="m-0 font-semibold">{props.title}</p> : null}
        <div class={cx("m-0", props.title && "mt-0.5 opacity-90")}>
          <Slot />
        </div>
      </div>
    </div>
  );
});

/** Small inline feedback line for non-blocking form status. */
export const AuthFeedback = component$<{
  message: string;
  tone?: "ok" | "error" | "muted";
  class?: string;
}>((props) => (
  <p
    role={props.tone === "error" ? "alert" : "status"}
    aria-live={props.tone === "error" ? "assertive" : "polite"}
    class={cx(
      "m-0 min-h-[18px] text-[12px] leading-snug",
      props.tone === "error"
        ? "text-[var(--danger)]"
        : props.tone === "muted"
          ? "text-[var(--text-tertiary)]"
          : "text-[var(--success)]",
      props.class,
    )}
  >
    {props.message}
  </p>
));

/* ---------------------- full-surface result states --------------------- */

export const AuthResultPanel = component$<{
  tone?: "success" | "info" | "warning";
  icon: IconName;
  title: string;
  description?: JSXChildren;
  children?: JSXChildren;
  actions?: JSXChildren;
}>((props) => {
  const tone = props.tone ?? "success";
  const iconTone =
    tone === "success"
      ? "bg-[var(--success-soft)] text-[var(--success)]"
      : tone === "warning"
        ? "bg-[var(--warning-soft)] text-[var(--warning)]"
        : "bg-[var(--accent-soft)] text-[var(--accent-text)]";
  return (
    <div class="flex flex-col items-start gap-3">
      <span
        class={cx(
          "flex size-11 items-center justify-center rounded-full",
          iconTone,
        )}
      >
        <Icon name={props.icon} size={20} />
      </span>
      <div class="min-w-0">
        <h3 class="m-0 font-display text-[18px] leading-snug font-bold tracking-[-0.015em] text-[var(--text-primary)]">
          {props.title}
        </h3>
        {props.description ? (
          <div class="mt-1.5 text-[13px] leading-relaxed text-[var(--text-secondary)]">
            {props.description}
          </div>
        ) : null}
      </div>
      <div class="flex w-full flex-col gap-3 empty:hidden">
        <Slot />
      </div>
      {props.actions ? (
        <div class="mt-1 flex w-full flex-wrap gap-2">{props.actions}</div>
      ) : null}
    </div>
  );
});

/** Already-authenticated notice shown on sign-in/registration screens. */
export const SignedInCard = component$<{
  displayName: string;
  email: string;
  authMethod: string;
  onSignOut$: QRL<() => void>;
}>((props) => (
  <AuthCard eyebrow="Accounts" title="You’re already signed in">
    <AuthResultPanel
      tone="success"
      icon="check"
      title={props.displayName || "Signed in"}
      description={
        <>
          Signed in as{" "}
          <span class="font-medium text-[var(--text-primary)]">
            {props.email}
          </span>{" "}
          with {props.authMethod} on this browser.
        </>
      }
      actions={
        <>
          <AuthLinkButton href="/" variant="primary" class="flex-1">
            Continue to chat
          </AuthLinkButton>
          <Button
            type="button"
            variant="secondary"
            size="lg"
            onClick$={() => props.onSignOut$()}
          >
            Sign out
          </Button>
        </>
      }
    />
  </AuthCard>
));

/** Link styled as a secondary button (for full-width navigation actions). */
export const AuthLinkButton = component$<{
  href: string;
  variant?: "primary" | "secondary";
  /** Plain anchor: forces a fresh document, e.g. one-time email links with a hash token. */
  reload?: boolean;
  children?: JSXChildren;
  class?: string;
}>((props) => {
  const base =
    "inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-full px-4 text-[13px] font-medium no-underline transition-colors duration-150";
  const tone =
    props.variant === "primary"
      ? "bg-[var(--accent)] text-[var(--text-on-accent)] hover:bg-[var(--accent-hover)]"
      : "border border-[var(--border-strong)] bg-[var(--surface-1)] text-[var(--text-primary)] hover:bg-[var(--surface-2)]";
  const href = props.href;
  const reloadTo = $((href: string) => {
    const target = new URL(href, window.location.href);
    if (
      target.pathname === window.location.pathname &&
      target.search === window.location.search
    ) {
      window.location.hash = target.hash;
      window.location.reload();
      return;
    }
    window.location.assign(target.href);
  });
  if (props.reload) {
    return (
      <a
        href={href}
        class={cx(base, tone, focusRing, props.class)}
        preventdefault:click
        onClick$={() => reloadTo(href)}
      >
        <Slot />
      </a>
    );
  }
  return (
    <Link href={props.href} class={cx(base, tone, focusRing, props.class)}>
      <Slot />
    </Link>
  );
});

/** Primary full-width submit button for auth forms. */
export const AuthSubmit = component$<{
  type?: "submit" | "button";
  loading?: boolean;
  disabled?: boolean;
  fullWidth?: boolean;
  variant?: "primary" | "secondary" | "danger" | "subtle";
  size?: "sm" | "md" | "lg";
  children?: JSXChildren;
  onClick$?: QRL<() => void>;
  class?: string;
}>((props) => (
  <Button
    type={props.type ?? "submit"}
    loading={props.loading}
    disabled={props.disabled}
    fullWidth={props.fullWidth ?? true}
    variant={props.variant ?? "primary"}
    size={props.size ?? "lg"}
    class={props.class}
    onClick$={props.onClick$}
  >
    <Slot />
  </Button>
));

/** Horizontal divider with centered caption. */
export const AuthDivider = component$<{ label?: string }>((props) => (
  <div
    class="flex items-center gap-3"
    role="separator"
    aria-label={props.label}
  >
    <span class="h-px flex-1 bg-[var(--border-subtle)]" />
    {props.label ? (
      <span class="text-[11px] font-medium tracking-[0.04em] text-[var(--text-tertiary)] uppercase">
        {props.label}
      </span>
    ) : null}
    <span class="h-px flex-1 bg-[var(--border-subtle)]" />
  </div>
));

/** Full-viewport loading state shared by auth routes while hydration runs. */
export const AuthLoading = component$<{ label?: string }>((props) => (
  <div
    role="status"
    aria-live="polite"
    class="flex min-h-dvh flex-col items-center justify-center gap-3 bg-[var(--surface-0)] px-4 text-[var(--text-secondary)]"
  >
    <span
      aria-hidden="true"
      class="size-5 animate-spin rounded-full border-2 border-[var(--border-strong)] border-t-[var(--accent)]"
    />
    <span class="text-[13px]">{props.label ?? "Loading…"}</span>
  </div>
));

/** Tiny inline copy button for secrets/codes (preview-only, clipboard API). */
export const CopyButton = component$<{
  value: string;
  label: string;
  copiedLabel?: string;
  class?: string;
  "aria-label"?: string;
}>((props) => {
  const state = useSignal<"idle" | "copied" | "failed">("idle");
  const copy = $(async () => {
    try {
      await navigator.clipboard.writeText(props.value);
      state.value = "copied";
    } catch {
      state.value = "failed";
    }
    window.setTimeout(() => {
      state.value = "idle";
    }, 2000);
  });
  return (
    <button
      type="button"
      aria-label={props["aria-label"] ?? props.label}
      class={cx(
        "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-1)] px-2.5 text-[12px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
        focusRing,
        props.class,
      )}
      onClick$={copy}
    >
      <Icon name={state.value === "copied" ? "check" : "copy"} size={13} />
      <span aria-live="polite">
        {state.value === "copied"
          ? (props.copiedLabel ?? "Copied")
          : state.value === "failed"
            ? "Copy blocked"
            : props.label}
      </span>
    </button>
  );
});
