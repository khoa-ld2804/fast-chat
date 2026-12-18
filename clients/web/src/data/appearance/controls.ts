/* Reactive design + theme controls adapter (SSR defaults first, syncs events/storage). */
import { $, isBrowser, useSignal, useTask$, type QRL, type Signal } from "@qwik.dev/core";
import {
  DEFAULT_DESIGN_SETTINGS,
  FONT_SIZE_MESSAGE,
  FONT_SIZE_UI,
  TEXT_DENSITY,
  densityIdFor,
  normalizeDesignSettings,
  normalizeTextDensity,
  type BubbleStyleId,
  type DensityId,
  type DesignSettings,
  type LanguageId,
  type MessageLayoutId,
  type RadiusId,
  type SendModeId,
} from "~/core/appearance/design";
import type { PaletteId, ThemeMode } from "~/core/appearance/theme";
import { DESIGN_SETTINGS_EVENT, loadDesignSettings, saveDesignSettings } from "./design";
import { applyThemeAndSync, enqueueCurrentAppearance } from "./preferences";
import { useThemeController, type ThemeController } from "./theme";

export interface AppearanceControls extends ThemeController {
  radius: Signal<RadiusId>;
  /** Legacy label mirror derived from textDensity. */
  density: Signal<DensityId>;
  textDensity: Signal<number>;
  messageLayout: Signal<MessageLayoutId>;
  bubbleStyleMine: Signal<BubbleStyleId>;
  bubbleStyleOther: Signal<BubbleStyleId>;
  fontSizeMessage: Signal<number>;
  fontSizeUi: Signal<number>;
  language: Signal<LanguageId>;
  sendMode: Signal<SendModeId>;
  reduceMotion: Signal<boolean>;
  showTimestamps: Signal<boolean>;
  chooseRadius$: QRL<(next: RadiusId) => void>;
  /** Legacy preset setter, mapped onto the continuous textDensity scale. */
  chooseDensity$: QRL<(next: DensityId) => void>;
  chooseTextDensity$: QRL<(next: number) => void>;
  chooseMessageLayout$: QRL<(next: MessageLayoutId) => void>;
  chooseBubbleStyleMine$: QRL<(next: BubbleStyleId) => void>;
  chooseBubbleStyleOther$: QRL<(next: BubbleStyleId) => void>;
  chooseFontSizeMessage$: QRL<(next: number) => void>;
  chooseFontSizeUi$: QRL<(next: number) => void>;
  chooseLanguage$: QRL<(next: LanguageId) => void>;
  chooseSendMode$: QRL<(next: SendModeId) => void>;
  toggleTimestamps$: QRL<() => void>;
  toggleMotion$: QRL<() => void>;
}

function clampFontSize(
  value: number,
  spec: { min: number; max: number; step: number },
): number {
  if (!Number.isFinite(value)) return spec.min;
  const stepped = Math.round(value / spec.step) * spec.step;
  const clamped = Math.min(spec.max, Math.max(spec.min, stepped));
  return Math.round(clamped * 100) / 100;
}

/** Reactive appearance controls shared by settings sections (SSR defaults, live sync). */
export function useAppearanceControls(): AppearanceControls {
  const { mode, palette, effectiveMode } = useThemeController();
  const radius = useSignal<RadiusId>(DEFAULT_DESIGN_SETTINGS.radius);
  const density = useSignal<DensityId>(DEFAULT_DESIGN_SETTINGS.density);
  const textDensity = useSignal<number>(DEFAULT_DESIGN_SETTINGS.textDensity);
  const messageLayout = useSignal<MessageLayoutId>(DEFAULT_DESIGN_SETTINGS.messageLayout);
  const bubbleStyleMine = useSignal<BubbleStyleId>(DEFAULT_DESIGN_SETTINGS.bubbleStyleMine);
  const bubbleStyleOther = useSignal<BubbleStyleId>(DEFAULT_DESIGN_SETTINGS.bubbleStyleOther);
  const fontSizeMessage = useSignal<number>(DEFAULT_DESIGN_SETTINGS.fontSizeMessage);
  const fontSizeUi = useSignal<number>(DEFAULT_DESIGN_SETTINGS.fontSizeUi);
  const language = useSignal<LanguageId>(DEFAULT_DESIGN_SETTINGS.language);
  const sendMode = useSignal<SendModeId>(DEFAULT_DESIGN_SETTINGS.sendMode);
  const reduceMotion = useSignal<boolean>(DEFAULT_DESIGN_SETTINGS.reduceMotion);
  const showTimestamps = useSignal<boolean>(DEFAULT_DESIGN_SETTINGS.showTimestamps);

  useTask$(({ cleanup }) => {
    if (!isBrowser) return;
    const sync = (next?: DesignSettings) => {
      const saved = next ?? loadDesignSettings();
      radius.value = saved.radius;
      density.value = saved.density;
      textDensity.value = saved.textDensity;
      messageLayout.value = saved.messageLayout;
      bubbleStyleMine.value = saved.bubbleStyleMine;
      bubbleStyleOther.value = saved.bubbleStyleOther;
      fontSizeMessage.value = saved.fontSizeMessage;
      fontSizeUi.value = saved.fontSizeUi;
      language.value = saved.language;
      sendMode.value = saved.sendMode;
      reduceMotion.value = saved.reduceMotion;
      showTimestamps.value = saved.showTimestamps;
    };
    sync();
    const onSettings = (event: Event) => {
      sync(normalizeDesignSettings((event as CustomEvent<unknown>).detail));
    };
    const onStorage = () => {
      sync();
    };
    window.addEventListener(DESIGN_SETTINGS_EVENT, onSettings);
    window.addEventListener("storage", onStorage);
    cleanup(() => {
      window.removeEventListener(DESIGN_SETTINGS_EVENT, onSettings);
      window.removeEventListener("storage", onStorage);
    });
  });

  const setMode = $((next: ThemeMode) => {
    mode.value = next;
    applyThemeAndSync(next, palette.value);
  });

  const setPalette = $((next: PaletteId) => {
    palette.value = next;
    applyThemeAndSync(mode.value, next);
  });

  const cycleMode = $(() => {
    const next: ThemeMode = mode.value === "dark" ? "light" : "dark";
    mode.value = next;
    applyThemeAndSync(next, palette.value);
  });

  const patchDesign = $((patch: Partial<DesignSettings>) => {
    saveDesignSettings({
      radius: radius.value,
      density: density.value,
      textDensity: textDensity.value,
      messageLayout: messageLayout.value,
      bubbleStyleMine: bubbleStyleMine.value,
      bubbleStyleOther: bubbleStyleOther.value,
      fontSizeMessage: fontSizeMessage.value,
      fontSizeUi: fontSizeUi.value,
      language: language.value,
      sendMode: sendMode.value,
      reduceMotion: reduceMotion.value,
      showTimestamps: showTimestamps.value,
      ...patch,
    });
    enqueueCurrentAppearance();
  });

  const chooseRadius$ = $((next: RadiusId) => {
    radius.value = next;
    patchDesign({ radius: next });
  });

  const chooseDensity$ = $((next: DensityId) => {
    const value = normalizeDesignSettings({ density: next }).textDensity;
    textDensity.value = value;
    density.value = densityIdFor(value);
    patchDesign({ density: next, textDensity: value });
  });

  const chooseTextDensity$ = $((next: number) => {
    const value = normalizeTextDensity(
      Number.isFinite(next) ? next : TEXT_DENSITY.default,
    );
    textDensity.value = value;
    density.value = densityIdFor(value);
    patchDesign({ textDensity: value });
  });

  const chooseMessageLayout$ = $((next: MessageLayoutId) => {
    messageLayout.value = next;
    patchDesign({ messageLayout: next });
  });

  const chooseBubbleStyleMine$ = $((next: BubbleStyleId) => {
    bubbleStyleMine.value = next;
    patchDesign({ bubbleStyleMine: next });
  });

  const chooseBubbleStyleOther$ = $((next: BubbleStyleId) => {
    bubbleStyleOther.value = next;
    patchDesign({ bubbleStyleOther: next });
  });

  const chooseFontSizeMessage$ = $((next: number) => {
    const value = clampFontSize(next, FONT_SIZE_MESSAGE);
    fontSizeMessage.value = value;
    patchDesign({ fontSizeMessage: value });
  });

  const chooseFontSizeUi$ = $((next: number) => {
    const value = clampFontSize(next, FONT_SIZE_UI);
    fontSizeUi.value = value;
    patchDesign({ fontSizeUi: value });
  });

  const chooseLanguage$ = $((next: LanguageId) => {
    language.value = next;
    patchDesign({ language: next });
  });

  const chooseSendMode$ = $((next: SendModeId) => {
    sendMode.value = next;
    patchDesign({ sendMode: next });
  });

  const toggleTimestamps$ = $(() => {
    const next = !showTimestamps.value;
    showTimestamps.value = next;
    patchDesign({ showTimestamps: next });
  });

  const toggleMotion$ = $(() => {
    const next = !reduceMotion.value;
    reduceMotion.value = next;
    patchDesign({ reduceMotion: next });
  });

  return {
    mode,
    palette,
    effectiveMode,
    setMode,
    setPalette,
    cycleMode,
    radius,
    density,
    textDensity,
    messageLayout,
    bubbleStyleMine,
    bubbleStyleOther,
    fontSizeMessage,
    fontSizeUi,
    language,
    sendMode,
    reduceMotion,
    showTimestamps,
    chooseRadius$,
    chooseDensity$,
    chooseTextDensity$,
    chooseMessageLayout$,
    chooseBubbleStyleMine$,
    chooseBubbleStyleOther$,
    chooseFontSizeMessage$,
    chooseFontSizeUi$,
    chooseLanguage$,
    chooseSendMode$,
    toggleTimestamps$,
    toggleMotion$,
  };
}
