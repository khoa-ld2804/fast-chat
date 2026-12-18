/* Qwik i18n adapter: reactive locale signal hydrated from persisted design
 * settings, plus context provider and bound translator hooks. SSR renders the
 * default "en" locale; the browser syncs storage / DESIGN_SETTINGS_EVENT. */
import {
  $,
  Slot,
  component$,
  createContextId,
  isBrowser,
  useContext,
  useContextProvider,
  useSignal,
  useVisibleTask$,
  type QRL,
  type Signal,
} from "@qwik.dev/core";
import {
  DESIGN_SETTINGS_EVENT,
  DESIGN_SETTINGS_KEY,
  readLocalePreference,
  persistLocale,
} from "./locale";
import {
  DEFAULT_LOCALE,
  normalizeLocale,
  translate,
  type LocaleId,
  type MessageKey,
  type Translate,
  type TranslationParams,
} from "~/core/i18n";
import {
  normalizeDesignSettings,
  parseDesignSettings,
} from "~/core/appearance/design";

export interface I18nContextValue {
  locale: Signal<LocaleId>;
  setLocale$: QRL<(next: string) => void>;
}

export interface I18n {
  /** Reactive locale signal; read `.value` in render. */
  readonly locale: Signal<LocaleId>;
  setLocale$: QRL<(next: string) => void>;
  /** Bound translator supporting interpolation and fallback. */
  t: Translate;
}

/** Context id holding the locale signal + setter provided by I18nProvider. */
export const I18nContext = createContextId<I18nContextValue>("chat.i18n");

export interface I18nProviderProps {
  /** Optional SSR/first-render locale; browser hydration still follows storage. */
  locale?: LocaleId;
}

/** Wraps a subtree so `useT` / `useI18n` re-render when the language changes. */
export const I18nProvider = component$<I18nProviderProps>((props) => {
  const locale = useSignal<LocaleId>(
    normalizeLocale(props.locale ?? DEFAULT_LOCALE),
  );

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    if (!isBrowser) return;
    const sync = (next?: unknown) => {
      const resolved =
        next === undefined ? readLocalePreference() : normalizeLocale(next);
      locale.value = resolved;
      document.documentElement.lang = resolved;
    };
    sync();

    const onSettings = (event: Event) => {
      sync(
        normalizeDesignSettings((event as CustomEvent<unknown>).detail)
          .language,
      );
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key !== DESIGN_SETTINGS_KEY) return;
      sync(parseDesignSettings(event.newValue).language);
    };
    window.addEventListener(DESIGN_SETTINGS_EVENT, onSettings);
    window.addEventListener("storage", onStorage);
    cleanup(() => {
      window.removeEventListener(DESIGN_SETTINGS_EVENT, onSettings);
      window.removeEventListener("storage", onStorage);
    });
  });

  const setLocale$ = $((next: string) => {
    const resolved = persistLocale(next);
    locale.value = resolved;
  });

  useContextProvider(I18nContext, { locale, setLocale$ });

  return <Slot />;
});

function createTranslator(locale: Signal<LocaleId>): Translate {
  return (key: MessageKey, params?: TranslationParams): string =>
    translate(locale.value, key, params);
}

const noopSetLocale$ = $(() => {});

/**
 * Reactive locale setter bound to the provider. Writes through to the shared
 * `chat.design` store and updates all subscribers.
 */
export function useSetLocale(): QRL<(next: string) => void> {
  const provided = useContext(I18nContext, null);
  return provided?.setLocale$ ?? noopSetLocale$;
}

/** Signal form of the current locale; read `.value` in JSX to stay reactive. */
export function useLocaleSignal(): Signal<LocaleId> {
  const provided = useContext(I18nContext, null);
  const fallbackLocale = useSignal<LocaleId>(DEFAULT_LOCALE);
  return provided?.locale ?? fallbackLocale;
}

/**
 * Full i18n handle: locale signal, setter QRL and translator. Read
 * `locale.value` (or call `t`) during render so Qwik tracks the signal.
 */
export function useI18n(): I18n {
  return {
    locale: useLocaleSignal(),
    t: useT(),
    setLocale$: useSetLocale(),
  };
}

/**
 * Bound translator hook. Reads the locale signal during render so components
 * automatically re-render with new copy when `setLocale$` runs.
 */
export function useT(): Translate {
  const provided = useContext(I18nContext, null);
  const fallbackLocale = useSignal<LocaleId>(DEFAULT_LOCALE);
  return createTranslator(provided?.locale ?? fallbackLocale);
}

/** Current locale id snapshot; use `useLocaleSignal` for reactive attributes. */
export function useLocale(): LocaleId {
  return useLocaleSignal().value;
}
