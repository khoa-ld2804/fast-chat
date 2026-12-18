import { component$ } from "@qwik.dev/core";
import { LOCALE_OPTIONS } from "~/core/i18n";
import { cx, focusRing } from "~/components/ui/cx";
import { useLocaleSignal, useSetLocale, useT } from "./qwik";

export interface LanguageSwitcherProps {
  /** Accessible label; defaults to the localized "Language" copy. */
  "aria-label"?: string;
  class?: string;
}

/** Compact native language picker bound to I18nProvider + chat.design. */
export const LanguageSwitcher = component$<LanguageSwitcherProps>((props) => {
  const t = useT();
  const locale = useLocaleSignal();
  const setLocale$ = useSetLocale();
  const label = props["aria-label"] ?? t("settings.language");
  return (
    <label class={cx("relative inline-flex min-w-0 items-center", props.class)}>
      <span class="sr-only">{label}</span>
      <select
        aria-label={label}
        value={locale.value}
        onChange$={(_, el) => {
          setLocale$(el.value);
        }}
        class={cx(
          "h-9 w-full min-w-[126px] appearance-none rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-1)] py-0 pr-8 pl-3 text-[12.5px] font-medium text-[var(--text-primary)] transition-colors duration-150 hover:border-[var(--border-strong)]",
          focusRing,
        )}
      >
        {LOCALE_OPTIONS.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        fill="none"
        class="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[var(--text-tertiary)]"
      >
        <path
          d="m4 6 4 4 4-4"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </label>
  );
});
