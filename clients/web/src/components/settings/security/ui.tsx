import {
  Slot,
  component$,
  useId,
  type JSXChildren,
  type QRL,
} from "@qwik.dev/core";
import { Icon, type IconName } from "~/components/Icon";
import { Badge, type BadgeTone } from "~/components/ui/Badge";
import { Button } from "~/components/ui/Button";
import { cx } from "~/components/ui/cx";
import type { SecurityFeedback } from "./types";

export const controlRing = cx(
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
);

const buttonBase =
  "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full font-medium transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50";

/** Compact button label classes shared by links and native buttons. */
export const miniButton = cx(
  buttonBase,
  "h-7 border border-[var(--border-strong)] bg-[var(--surface-1)] px-2.5 text-[11.5px] text-[var(--text-primary)] hover:bg-[var(--surface-2)] active:bg-[var(--surface-3)]",
  controlRing,
);

export const miniButtonDanger = cx(
  buttonBase,
  "h-7 border border-[var(--danger)] bg-transparent px-2.5 text-[11.5px] text-[var(--danger)] hover:bg-[var(--danger-soft)]",
  controlRing,
);

export const miniButtonQuiet = cx(
  buttonBase,
  "h-7 px-2 text-[11.5px] text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
  controlRing,
);

/** Settings card mirroring the existing Personal/Workspace panels. */
export const SecurityCard = component$<{
  title: string;
  description?: string;
  icon?: IconName;
  tone?: "default" | "danger";
  status?: JSXChildren;
  children?: JSXChildren;
  class?: string;
}>((props) => (
  <section
    class={cx(
      "rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-1)]",
      props.class,
    )}
  >
    <header class="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 border-b border-[var(--border-subtle)] px-4 py-3">
      <div class="flex min-w-0 items-start gap-2.5">
        {props.icon ? (
          <span
            class={cx(
              "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)]",
              props.tone === "danger"
                ? "bg-[var(--danger-soft)] text-[var(--danger)]"
                : "bg-[var(--surface-2)] text-[var(--text-secondary)]",
            )}
          >
            <Icon name={props.icon} size={14} />
          </span>
        ) : null}
        <div class="min-w-0">
          <h3 class="m-0 font-display text-[14px] leading-snug font-bold tracking-[-0.01em] text-[var(--text-primary)]">
            {props.title}
          </h3>
          {props.description ? (
            <p class="mt-0.5 mb-0 max-w-[62ch] text-[12px] leading-relaxed text-[var(--text-secondary)]">
              {props.description}
            </p>
          ) : null}
        </div>
      </div>
      {props.status ? (
        <div class="flex shrink-0 items-center gap-1.5">{props.status}</div>
      ) : null}
    </header>
    <div class="px-4 py-1.5">
      <Slot />
    </div>
  </section>
));

/** Key/value row inside a SecurityCard, matching SettingRow rhythm. */
export const SecurityRow = component$<{
  label: string;
  description?: JSXChildren;
  /** Stack the control under the copy instead of right-aligning it. */
  stacked?: boolean;
  children?: JSXChildren;
  class?: string;
}>((props) => (
  <div
    class={cx(
      "flex gap-3 border-b border-[var(--border-subtle)] py-3.5 last:border-b-0",
      props.stacked ? "flex-col" : "flex-wrap items-start justify-between",
      props.class,
    )}
  >
    <div class="min-w-0 flex-1">
      <div class="text-[13px] leading-snug font-medium text-[var(--text-primary)]">
        {props.label}
      </div>
      {props.description ? (
        <p class="mt-0.5 mb-0 max-w-[58ch] text-[12px] leading-relaxed text-[var(--text-secondary)]">
          {props.description}
        </p>
      ) : null}
    </div>
    <div class="flex shrink-0 items-center gap-2 empty:hidden">
      <div
        class={cx(
          "flex shrink-0 items-center gap-2",
          props.stacked && "w-full shrink",
        )}
      >
        <Slot />
      </div>
    </div>
  </div>
));

/** Inline status icon + copy panel; used for explanations and preview hints. */
export const SecurityNote = component$<{
  tone?: "info" | "warning" | "danger" | "muted";
  icon?: IconName;
  children?: JSXChildren;
  class?: string;
}>((props) => {
  const tone = props.tone ?? "info";
  const tones: Record<NonNullable<typeof props.tone>, string> = {
    info: "border-[var(--border-subtle)] bg-[var(--surface-inset)] text-[var(--text-secondary)]",
    warning:
      "border-[var(--warning)] bg-[var(--warning-soft)] text-[var(--warning)]",
    danger:
      "border-[var(--danger)] bg-[var(--danger-soft)] text-[var(--danger)]",
    muted:
      "border-[var(--border-subtle)] bg-[var(--surface-inset)] text-[var(--text-tertiary)]",
  };
  const icons: Record<NonNullable<typeof props.tone>, IconName> = {
    info: "info",
    warning: "alert-circle",
    danger: "alert-circle",
    muted: "info",
  };
  return (
    <div
      class={cx(
        "flex items-start gap-2 rounded-[var(--radius-md)] border px-3 py-2.5 text-[12px] leading-relaxed",
        tones[tone],
        props.class,
      )}
    >
      <Icon
        name={props.icon ?? icons[tone]}
        size={14}
        class="mt-0.5 shrink-0"
      />
      <div class="min-w-0">
        <Slot />
      </div>
    </div>
  );
});

/** Compact form input for security panels (36 px, semantic tokens). */
export const SecurityField = component$<{
  id?: string;
  name: string;
  label: string;
  value: string;
  onValue$: QRL<(value: string) => void>;
  type?: "text" | "password" | "email";
  hint?: string;
  error?: string;
  placeholder?: string;
  autoComplete?: string;
  inputMode?: "text" | "numeric" | "email";
  maxLength?: number;
  leading?: IconName;
  trailing?: JSXChildren;
  disabled?: boolean;
  required?: boolean;
  class?: string;
  inputClass?: string;
  labelAside?: JSXChildren;
  onKeyDown$?: QRL<(event: KeyboardEvent) => void>;
}>((props) => {
  const { onValue$, onKeyDown$ } = props;
  const generatedId = useId();
  const inputId = props.id ?? generatedId;
  const hasError = Boolean(props.error);
  const message = props.error || props.hint;
  const messageId = `${inputId}-message`;

  return (
    <div class={cx("flex w-full min-w-0 flex-col gap-1.5", props.class)}>
      <label
        for={inputId}
        class="flex items-baseline justify-between gap-2 text-[12px] leading-none font-medium text-[var(--text-primary)]"
      >
        <span>{props.label}</span>
        {props.labelAside ? (
          <span class="font-normal">{props.labelAside}</span>
        ) : null}
      </label>
      <div
        class={cx(
          "flex h-9 w-full items-center rounded-[var(--radius-sm)] border transition-[border-color,box-shadow,background-color] duration-150 focus-within:ring-2",
          props.disabled
            ? "border-[var(--border-subtle)] bg-[var(--surface-2)] opacity-70"
            : hasError
              ? "border-[var(--danger)] bg-[var(--surface-inset)] focus-within:ring-[color:var(--danger)]"
              : "border-[var(--border-subtle)] bg-[var(--surface-0)] hover:border-[var(--border-strong)] focus-within:border-[var(--accent-border)] focus-within:ring-[color:var(--focus-ring)]",
        )}
      >
        {props.leading ? (
          <span class="flex shrink-0 items-center pr-1 pl-2.5 text-[var(--text-tertiary)]">
            <Icon name={props.leading} size={14} />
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
          maxLength={props.maxLength}
          spellcheck={false}
          disabled={props.disabled}
          required={props.required}
          aria-invalid={hasError ? "true" : undefined}
          aria-describedby={message ? messageId : undefined}
          onInput$={(event) =>
            onValue$((event.target as HTMLInputElement).value)
          }
          onKeyDown$={(event) => onKeyDown$?.(event)}
          class={cx(
            "h-full w-full min-w-0 flex-1 bg-transparent text-[13px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)] disabled:cursor-not-allowed",
            props.leading ? "pl-1.5" : "pl-2.5",
            props.trailing ? "pr-1.5" : "pr-2.5",
            props.inputClass,
          )}
        />
        {props.trailing ? (
          <span class="flex shrink-0 items-center gap-1 pr-1">
            {props.trailing}
          </span>
        ) : null}
      </div>
      {message ? (
        <p
          id={messageId}
          class={cx(
            "m-0 text-[11.5px] leading-snug",
            hasError ? "text-[var(--danger)]" : "text-[var(--text-tertiary)]",
          )}
        >
          {message}
        </p>
      ) : null}
    </div>
  );
});

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

/** Small two-or-more option switch on a recessed track (pure, controlled). */
export const SecuritySegmented = component$<{
  label: string;
  options: readonly SegmentedOption<any>[];
  value: string;
  onChange$: QRL<(value: any) => void>;
  disabled?: boolean;
  class?: string;
}>((props) => (
  <div
    role="group"
    aria-label={props.label}
    class={cx(
      "relative grid w-full auto-cols-fr grid-flow-col gap-0.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-2)] p-0.5",
      props.class,
    )}
  >
    {props.options.map((option) => {
      const active = props.value === option.value;
      return (
        <button
          key={option.value}
          type="button"
          disabled={props.disabled}
          aria-pressed={active}
          class={cx(
            "relative z-10 h-7 rounded-[calc(var(--radius-sm)-1px)] px-2 text-[12px] font-medium transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-60",
            active
              ? "border border-[var(--border-subtle)] bg-[var(--surface-1)] text-[var(--text-primary)] shadow-[var(--shadow-1)]"
              : "border border-transparent text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]",
            controlRing,
          )}
          onClick$={() => props.onChange$(option.value)}
        >
          {option.label}
        </button>
      );
    })}
  </div>
));

/** Inline destructive confirmation (non-modal, keyboard reachable). */
export const InlineConfirm = component$<{
  question: string;
  detail?: string;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm$: QRL<() => void>;
  onCancel$: QRL<() => void>;
}>((props) => (
  <div class="w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-3">
    <p class="m-0 text-[12.5px] leading-relaxed font-medium text-[var(--text-primary)]">
      {props.question}
    </p>
    {props.detail ? (
      <p class="mt-1 mb-0 text-[12px] leading-relaxed text-[var(--text-secondary)]">
        {props.detail}
      </p>
    ) : null}
    <div class="mt-2.5 flex flex-wrap justify-end gap-2">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={props.busy}
        onClick$={() => props.onCancel$()}
      >
        {props.cancelLabel ?? "Cancel"}
      </Button>
      <Button
        type="button"
        variant={props.danger ? "danger" : "primary"}
        size="sm"
        loading={props.busy}
        disabled={props.busy}
        onClick$={() => props.onConfirm$()}
      >
        {props.confirmLabel}
      </Button>
    </div>
  </div>
));

/** Tiny pill badge for statuses (wrapper over the primitive Badge). */
export const StatusBadge = component$<{
  tone?: BadgeTone;
  dot?: boolean;
  children?: JSXChildren;
}>((props) => (
  <Badge tone={props.tone ?? "neutral"} dot={props.dot} class="shrink-0">
    <Slot />
  </Badge>
));

/** Feedback line (role=status / alert) for panel-level action results. */
export const SecurityFeedbackLine = component$<{
  feedback: SecurityFeedback | null;
}>((props) => {
  if (!props.feedback) return null;
  const tone = props.feedback.tone;
  const icon: IconName =
    tone === "ok" ? "check" : tone === "error" ? "alert-circle" : "info";
  const textTone =
    tone === "ok"
      ? "text-[var(--success)]"
      : tone === "error"
        ? "text-[var(--danger)]"
        : "text-[var(--text-secondary)]";
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      aria-live={tone === "error" ? "assertive" : "polite"}
      class={cx(
        "m-0 flex items-start gap-2 text-[12.5px] leading-relaxed",
        textTone,
      )}
    >
      <Icon name={icon} size={14} class="mt-0.5 shrink-0" />
      <span class="min-w-0">{props.feedback.message}</span>
    </p>
  );
});
