import { component$, useComputed$ } from "@qwik.dev/core";
import { cx } from "~/components/ui/cx";
import { passwordStrength } from "~/core/auth/validation";

const SEGMENT_TONES: Record<number, string> = {
  1: "bg-[var(--danger)]",
  2: "bg-[var(--warning)]",
  3: "bg-[var(--success)]",
  4: "bg-[var(--success)]",
};

/**
 * Local password-strength guidance (never blocks submission). Four segments
 * plus one short hint; the server only enforces 12–128 UTF-8 bytes.
 */
export const PasswordStrengthMeter = component$<{
  password: string;
  class?: string;
}>((props) => {
  const strength = useComputed$(() => passwordStrength(props.password));
  const empty = props.password.length === 0;
  const tone = SEGMENT_TONES[strength.value.score] ?? "";

  return (
    <div class={cx("flex flex-col gap-1.5", props.class)}>
      <div class="flex items-baseline justify-between gap-3">
        <span class="text-[11.5px] leading-snug text-[var(--text-tertiary)]">
          {empty
            ? "Use 12 or more characters. Length helps more than symbols."
            : strength.value.hint}
        </span>
        {!empty ? (
          <span
            class={cx(
              "shrink-0 text-[11.5px] font-medium",
              strength.value.score <= 1
                ? "text-[var(--danger)]"
                : strength.value.score === 2
                  ? "text-[var(--warning)]"
                  : "text-[var(--success)]",
            )}
          >
            {strength.value.label}
          </span>
        ) : null}
      </div>
      <div
        role="meter"
        aria-label="Password strength"
        aria-valuemin={0}
        aria-valuemax={4}
        aria-valuenow={strength.value.score}
        aria-valuetext={empty ? "Empty" : strength.value.label}
        class="grid grid-cols-4 gap-1"
      >
        {[1, 2, 3, 4].map((step) => (
          <span
            key={step}
            aria-hidden="true"
            class={cx(
              "h-1 rounded-full transition-colors duration-200",
              strength.value.score >= step ? tone : "bg-[var(--surface-3)]",
            )}
          />
        ))}
      </div>
    </div>
  );
});
