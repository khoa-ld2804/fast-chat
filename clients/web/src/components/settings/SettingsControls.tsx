import { component$ } from "@qwik.dev/core";
import { cx } from "~/components/ui/cx";
import { useAppearanceControls } from "~/data/appearance/controls";
import { BubbleSection } from "./controls/BubbleSection";
import { ComposerSection } from "./controls/ComposerSection";
import { GeneralSection } from "./controls/GeneralSection";
import { LayoutSection } from "./controls/LayoutSection";
import { ShapeSection } from "./controls/ShapeSection";
import { ThemeSection } from "./controls/ThemeSection";
import { TypographySection } from "./controls/TypographySection";

export type SettingsControlGroup =
  | "theme"
  | "layout"
  | "composer"
  | "bubbles"
  | "typography"
  | "shape"
  | "language"
  | "timestamps"
  | "motion";

export const ALL_CONTROL_GROUPS: readonly SettingsControlGroup[] = [
  "theme",
  "layout",
  "composer",
  "bubbles",
  "typography",
  "shape",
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
  const controls = useAppearanceControls();
  const {
    mode,
    palette,
    effectiveMode,
    setMode,
    setPalette,
    radius,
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
  } = controls;

  const groups = props.groups ?? ALL_CONTROL_GROUPS;
  const has = (group: SettingsControlGroup) => groups.includes(group);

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
        <LayoutSection messageLayout={messageLayout.value} onChange$={chooseMessageLayout$} />
      )}

      {has("composer") && (
        <ComposerSection sendMode={sendMode.value} onChange$={chooseSendMode$} />
      )}

      {has("bubbles") && messageLayout.value === "bubbles" && (
        <BubbleSection
          bubbleStyleMine={bubbleStyleMine.value}
          bubbleStyleOther={bubbleStyleOther.value}
          onChangeMine$={chooseBubbleStyleMine$}
          onChangeOther$={chooseBubbleStyleOther$}
        />
      )}

      {has("typography") && (
        <TypographySection
          fontSizeMessage={fontSizeMessage.value}
          fontSizeUi={fontSizeUi.value}
          onChangeMessage$={chooseFontSizeMessage$}
          onChangeUi$={chooseFontSizeUi$}
        />
      )}

      {has("shape") && (
        <ShapeSection
          radius={radius.value}
          textDensity={textDensity.value}
          onChangeRadius$={chooseRadius$}
          onChangeDensity$={chooseTextDensity$}
        />
      )}

      {(has("language") || has("timestamps") || has("motion")) && (
        <GeneralSection
          language={language.value}
          showTimestamps={showTimestamps.value}
          reduceMotion={reduceMotion.value}
          showLanguage={has("language")}
          showTimestampsControl={has("timestamps")}
          showMotion={has("motion")}
          onChangeLanguage$={chooseLanguage$}
          onToggleTimestamps$={toggleTimestamps$}
          onToggleMotion$={toggleMotion$}
        />
      )}
    </div>
  );
});
