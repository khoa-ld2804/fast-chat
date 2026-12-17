import { component$, useId, useSignal, type JSXChildren, type QRL } from "@qwik.dev/core";
import { cx } from "./cx";

export type InputSize = "sm" | "md" | "lg";

export interface InputProps {
  label?: string;
  hint?: string;
  error?: string;
  /** Leading adornment inside the field, e.g. a search icon. */
  leading?: JSXChildren;
  /** Trailing adornment inside the field, e.g. a key cap or action buttons. */
  trailing?: JSXChildren;
  size?: InputSize;
  variant?: "default" | "filled";
  /** Controlled value. Leave undefined to use the built-in uncontrolled state. */
  value?: string;
  defaultValue?: string;
  onValue$?: QRL<(value: string) => void>;
  onKeyDown$?: QRL<(event: KeyboardEvent) => void>;
  placeholder?: string;
  type?: "text" | "email" | "password" | "search" | "url";
  name?: string;
  id?: string;
  disabled?: boolean;
  invalid?: boolean;
  required?: boolean;
  maxLength?: number;
  class?: string;
  "aria-label"?: string;
}

const sizes: Record<InputSize, string> = {
  sm: "h-8 text-[13px]",
  md: "h-9 text-[13px]",
  lg: "h-10 text-[14px]",
};

/** Text field with label, hint/error messaging and optional adornments. */
export const Input = component$<InputProps>((props) => {
  const { value: valueProp, onValue$, onKeyDown$ } = props;
  const generatedId = useId();
  const inputId = props.id ?? generatedId;
  const messageId = `${inputId}-message`;
  const state = useSignal(props.defaultValue ?? "");
  const value = valueProp !== undefined ? valueProp : state.value;
  const isInvalid = props.invalid === true || (props.error !== undefined && props.error !== "");
  const message = props.error ? props.error : props.hint;
  const describedBy = message ? messageId : undefined;

  const containerTone = props.disabled
    ? "border-[var(--border-subtle)] bg-[var(--surface-2)]"
    : isInvalid
      ? "border-[var(--danger)] bg-[var(--surface-inset)] focus-within:ring-[color:var(--danger)]"
      : props.variant === "filled"
        ? "border-transparent bg-[var(--surface-2)] hover:border-[var(--border-subtle)] focus-within:border-[var(--accent-border)] focus-within:bg-[var(--surface-1)] focus-within:ring-[color:var(--focus-ring)]"
        : "border-[var(--border-subtle)] bg-[var(--surface-inset)] hover:border-[var(--border-strong)] focus-within:border-[var(--accent-border)] focus-within:ring-[color:var(--focus-ring)]";

  return (
    <div class={cx("flex w-full min-w-0 flex-col gap-1.5", props.class)}>
      {props.label ? (
        <label
          for={inputId}
          class="text-[12.5px] leading-none font-medium text-[var(--text-primary)]"
        >
          {props.label}
        </label>
      ) : null}
      <div
        class={cx(
          "flex w-full items-center rounded-[var(--radius-md)] border transition-[border-color,box-shadow,background-color] duration-150 focus-within:ring-2",
          sizes[props.size ?? "md"],
          containerTone,
          props.disabled && "opacity-60",
        )}
      >
        {props.leading ? (
          <span class="flex shrink-0 items-center pl-3 pr-1 text-[var(--text-tertiary)]">
            {props.leading}
          </span>
        ) : null}
        <input
          id={inputId}
          name={props.name}
          type={props.type ?? "text"}
          value={value}
          placeholder={props.placeholder}
          disabled={props.disabled}
          required={props.required}
          maxLength={props.maxLength}
          aria-label={props["aria-label"]}
          aria-invalid={isInvalid ? "true" : undefined}
          aria-describedby={describedBy}
          onInput$={(event) => {
            const next = (event.target as HTMLInputElement).value;
            if (valueProp === undefined) state.value = next;
            onValue$?.(next);
          }}
          onKeyDown$={(event) => onKeyDown$?.(event)}
          class={cx(
            "h-full w-full min-w-0 flex-1 bg-transparent text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)] disabled:cursor-not-allowed",
            props.leading ? "pl-1.5" : "pl-3",
            props.trailing ? "pr-1.5" : "pr-3",
          )}
        />
        {props.trailing ? (
          <span class="flex shrink-0 items-center gap-1 pr-1.5">{props.trailing}</span>
        ) : null}
      </div>
      {message ? (
        <p
          id={messageId}
          class={cx(
            "px-0.5 text-[12px] leading-snug",
            isInvalid ? "text-[var(--danger)]" : "text-[var(--text-tertiary)]",
          )}
        >
          {message}
        </p>
      ) : null}
    </div>
  );
});
