import { component$, type QRL } from "@qwik.dev/core";
import {
  FONT_SIZE_MESSAGE,
  FONT_SIZE_UI,
  uiFontScale,
} from "~/core/appearance/design";
import { RangeField } from "./RangeField";

export interface TypographySectionProps {
  fontSizeMessage: number;
  fontSizeUi: number;
  onChangeMessage$: QRL<(size: number) => void>;
  onChangeUi$: QRL<(size: number) => void>;
}

/** Continuous message text and interface text sizes with exact entry. */
export const TypographySection = component$<TypographySectionProps>((props) => (
  <div class="flex flex-col gap-2.5">
    <RangeField
      label="Message text"
      hint={`${FONT_SIZE_MESSAGE.min}–${FONT_SIZE_MESSAGE.max} px`}
      value={props.fontSizeMessage}
      min={FONT_SIZE_MESSAGE.min}
      max={FONT_SIZE_MESSAGE.max}
      step={FONT_SIZE_MESSAGE.step}
      sliderStep={FONT_SIZE_MESSAGE.sliderStep}
      unit="px"
      onChange$={props.onChangeMessage$}
    />
    <RangeField
      label="Interface text"
      hint={`${FONT_SIZE_UI.min}–${FONT_SIZE_UI.max} px`}
      value={props.fontSizeUi}
      min={FONT_SIZE_UI.min}
      max={FONT_SIZE_UI.max}
      step={FONT_SIZE_UI.step}
      sliderStep={FONT_SIZE_UI.sliderStep}
      unit="px"
      readout={`${Math.round(uiFontScale(props.fontSizeUi) * 100)}%`}
      onChange$={props.onChangeUi$}
    />
  </div>
));
