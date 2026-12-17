import { $, component$, isBrowser, useSignal, useTask$ } from "@qwik.dev/core";
import { cx } from "~/components/ui/cx";
import {
  CURSOR_SETTINGS_EVENT,
  loadCursorSettings,
  saveCursorSettings,
  type CursorSizeId,
} from "~/lib/cursor";
import {
  DESIGN_SETTINGS_EVENT,
  loadDesignSettings,
  normalizeDesignSettings,
  saveDesignSettings,
  type BubbleStyleId,
  type DesignSettings,
  type DensityId,
  type LanguageId,
  type MessageLayoutId,
  type RadiusId,
  type SendModeId,
} from "~/lib/design";
import { useThemeController } from "~/lib/theme";
import { BubbleSection } from "./controls/BubbleSection";
import { ComposerSection } from "./controls/ComposerSection";
import { CursorSection } from "./controls/CursorSection";
import { GeneralSection } from "./controls/GeneralSection";
import { LayoutSection } from "./controls/LayoutSection";
import { ShapeSection } from "./controls/ShapeSection";
import { ThemeSection } from "./controls/ThemeSection";

export type SettingsControlGroup =
  | "theme"
  | "layout"
  | "composer"
  | "bubbles"
  | "shape"
  | "cursor"
  | "language"
  | "timestamps"
  | "motion";

export const ALL_CONTROL_GROUPS: readonly SettingsControlGroup[] = [
  "theme",
  "layout",
  "composer",
  "bubbles",
  "shape",
  "cursor",
  "language",
  "timestamps",
  "motion",
];

export interface SettingsControlsProps {
  compact?: boolean;
  /** Render only a subset of control groups (defaults to everything). */
  groups?: readonly SettingsControlGroup[];
}

/** Inline theme + layout preference controls (shared by gear popover and dialog). */
export const SettingsControls = component$<SettingsControlsProps>((props) => {
  const { mode, palette, effectiveMode, setMode, setPalette } = useThemeController();
  const radius = useSignal<RadiusId>("soft");
  const density = useSignal<DensityId>("comfortable");
  const cursorSize = useSignal<CursorSizeId>("standard");
  const messageLayout = useSignal<MessageLayoutId>("bubbles");
  const bubbleStyle = useSignal<BubbleStyleId>("solid");
  const bubbleMine = useSignal(true);
  const language = useSignal<LanguageId>("en");
  const sendMode = useSignal<SendModeId>("enter");
  const reduceMotion = useSignal(false);
  const showTimestamps = useSignal(true);

  const groups = props.groups ?? ALL_CONTROL_GROUPS;
  const has = (group: SettingsControlGroup) => groups.includes(group);

  useTask$(({ cleanup }) => {
    if (!isBrowser) return;
    const sync = (next?: DesignSettings) => {
      const saved = next ?? loadDesignSettings();
      radius.value = saved.radius;
      density.value = saved.density;
      messageLayout.value = saved.messageLayout;
      bubbleStyle.value = saved.bubbleStyle;
      bubbleMine.value = saved.bubbleMine;
      language.value = saved.language;
      sendMode.value = saved.sendMode;
      reduceMotion.value = saved.reduceMotion;
      showTimestamps.value = saved.showTimestamps;
    };
    const syncCursor = () => {
      cursorSize.value = loadCursorSettings().size;
    };
    sync();
    syncCursor();
    const onSettings = (event: Event) => {
      sync(normalizeDesignSettings((event as CustomEvent<unknown>).detail));
    };
    const onCursor = () => syncCursor();
    const onStorage = () => {
      sync();
      syncCursor();
    };
    window.addEventListener(DESIGN_SETTINGS_EVENT, onSettings);
    window.addEventListener(CURSOR_SETTINGS_EVENT, onCursor);
    window.addEventListener("storage", onStorage);
    cleanup(() => {
      window.removeEventListener(DESIGN_SETTINGS_EVENT, onSettings);
      window.removeEventListener(CURSOR_SETTINGS_EVENT, onCursor);
      window.removeEventListener("storage", onStorage);
    });
  });

  const patchDesign = $((patch: Partial<DesignSettings>) => {
    saveDesignSettings({
      radius: radius.value,
      density: density.value,
      messageLayout: messageLayout.value,
      bubbleStyle: bubbleStyle.value,
      bubbleMine: bubbleMine.value,
      language: language.value,
      sendMode: sendMode.value,
      reduceMotion: reduceMotion.value,
      showTimestamps: showTimestamps.value,
      ...patch,
    });
  });

  const chooseRadius = $((next: RadiusId) => {
    radius.value = next;
    patchDesign({ radius: next });
  });

  const chooseDensity = $((next: DensityId) => {
    density.value = next;
    patchDesign({ density: next });
  });

  const chooseMessageLayout = $((next: MessageLayoutId) => {
    messageLayout.value = next;
    patchDesign({ messageLayout: next });
  });

  const chooseBubbleStyle = $((next: BubbleStyleId) => {
    bubbleStyle.value = next;
    patchDesign({ bubbleStyle: next });
  });

  const toggleBubbleMine = $(() => {
    const next = !bubbleMine.value;
    bubbleMine.value = next;
    patchDesign({ bubbleMine: next });
  });

  const chooseLanguage = $((next: LanguageId) => {
    language.value = next;
    patchDesign({ language: next });
  });

  const chooseSendMode = $((next: SendModeId) => {
    sendMode.value = next;
    patchDesign({ sendMode: next });
  });

  const toggleTimestamps = $(() => {
    const next = !showTimestamps.value;
    showTimestamps.value = next;
    patchDesign({ showTimestamps: next });
  });

  const toggleMotion = $(() => {
    const next = !reduceMotion.value;
    reduceMotion.value = next;
    patchDesign({ reduceMotion: next });
  });

  const chooseCursorSize = $((next: CursorSizeId) => {
    cursorSize.value = next;
    saveCursorSettings({ ...loadCursorSettings(), size: next });
  });

  return (
    <div class={cx("flex flex-col", props.compact ? "gap-3.5" : "gap-4")}>
      {has("theme") && (
        <ThemeSection
          mode={mode.value}
          palette={palette.value}
          effectiveMode={effectiveMode.value}
          onMode$={setMode}
          onPalette$={setPalette}
        />
      )}

      {has("layout") && (
        <LayoutSection messageLayout={messageLayout.value} onChange$={chooseMessageLayout} />
      )}

      {has("composer") && <ComposerSection sendMode={sendMode.value} onChange$={chooseSendMode} />}

      {has("bubbles") && messageLayout.value === "bubbles" && (
        <BubbleSection
          bubbleStyle={bubbleStyle.value}
          bubbleMine={bubbleMine.value}
          onChangeStyle$={chooseBubbleStyle}
          onToggleMine$={toggleBubbleMine}
        />
      )}

      {has("shape") && (
        <ShapeSection
          radius={radius.value}
          density={density.value}
          onChangeRadius$={chooseRadius}
          onChangeDensity$={chooseDensity}
        />
      )}

      {has("cursor") && <CursorSection cursorSize={cursorSize.value} onChange$={chooseCursorSize} />}

      {(has("language") || has("timestamps") || has("motion")) && (
        <GeneralSection
          language={language.value}
          showTimestamps={showTimestamps.value}
          reduceMotion={reduceMotion.value}
          showLanguage={has("language")}
          showTimestampsControl={has("timestamps")}
          showMotion={has("motion")}
          onChangeLanguage$={chooseLanguage}
          onToggleTimestamps$={toggleTimestamps}
          onToggleMotion$={toggleMotion}
        />
      )}
    </div>
  );
});
