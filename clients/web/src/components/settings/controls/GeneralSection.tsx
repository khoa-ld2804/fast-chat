import { component$, type QRL } from "@qwik.dev/core";
import { cx } from "~/components/ui/cx";
import { LANGUAGE_OPTIONS, type LanguageId } from "~/core/appearance/design";
import { useT } from "~/data/i18n/qwik";
import { SwitchPill, sectionLabel } from "./shared";

export interface GeneralSectionProps {
  language: LanguageId;
  showTimestamps: boolean;
  reduceMotion: boolean;
  /** Render the language picker + the display switches independently. */
  showLanguage: boolean;
  showTimestampsControl: boolean;
  showMotion: boolean;
  onChangeLanguage$: QRL<(language: LanguageId) => void>;
  onToggleTimestamps$: QRL<() => void>;
  onToggleMotion$: QRL<() => void>;
}

const displaySwitch =
  "flex min-h-9 items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-2.5 py-1.5 text-left transition-colors duration-150 hover:border-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]";

/** Language picker plus timestamps / reduce-motion switches. */
export const GeneralSection = component$<GeneralSectionProps>((props) => {
  const t = useT();
  return (
  <>
    {props.showLanguage && (
      <div>
        <h4 class={sectionLabel}>{t("settings.language")}</h4>
        <label class="mt-2 flex min-h-9 items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-2.5 py-1.5">
          <span class="min-w-0">
            <span class="block text-[11.5px] font-semibold leading-tight text-[var(--text-primary)]">
              {t("settings.language")}
            </span>
            <span class="mt-0.5 block text-[9.5px] leading-tight text-[var(--text-tertiary)]">
              {t("settings.languageHint")}
            </span>
          </span>
          <select
            aria-label={t("settings.language")}
            value={props.language}
            onChange$={(_, el) => props.onChangeLanguage$(el.value as LanguageId)}
            class={cx(
              "h-7 max-w-[120px] rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-1)] px-2 text-[11.5px] font-medium text-[var(--text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
            )}
          >
            {LANGUAGE_OPTIONS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>
    )}

    {(props.showTimestampsControl || props.showMotion) && (
      <div>
        <h4 class={sectionLabel}>Display</h4>
        <div class="mt-2 flex flex-col gap-1.5">
          {props.showTimestampsControl && (
            <button
              type="button"
              role="switch"
              aria-checked={props.showTimestamps}
              onClick$={() => props.onToggleTimestamps$()}
              class={displaySwitch}
            >
              <span class="min-w-0">
                <span class="block text-[11.5px] font-semibold leading-tight text-[var(--text-primary)]">
                  Show timestamps
                </span>
                <span class="mt-0.5 block text-[9.5px] leading-tight text-[var(--text-tertiary)]">
                  Show message times in chat
                </span>
              </span>
              <SwitchPill on={props.showTimestamps} />
            </button>
          )}

          {props.showMotion && (
            <button
              type="button"
              role="switch"
              aria-checked={props.reduceMotion}
              onClick$={() => props.onToggleMotion$()}
              class={displaySwitch}
            >
              <span class="min-w-0">
                <span class="block text-[11.5px] font-semibold leading-tight text-[var(--text-primary)]">
                  {t("settings.reduceMotion")}
                </span>
                <span class="mt-0.5 block text-[9.5px] leading-snug text-[var(--text-tertiary)]">
                  {t("settings.reduceMotionHint")}
                </span>
              </span>
              <SwitchPill on={props.reduceMotion} />
            </button>
          )}
        </div>
      </div>
    )}
  </>
  );
});
