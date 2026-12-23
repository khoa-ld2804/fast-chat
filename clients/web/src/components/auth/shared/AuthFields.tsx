/** Labeled auth inputs, password reveal control and inline field actions. */
import {
  Slot,
  component$,
  useId,
  useSignal,
  type JSXChildren,
  type QRL,
} from "@qwik.dev/core";
import { Icon, type IconName } from "~/components/Icon";
import { cx, focusRing } from "~/components/ui/cx";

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
