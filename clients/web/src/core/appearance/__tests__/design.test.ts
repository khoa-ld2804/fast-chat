import assert from "node:assert/strict";
import test from "node:test";
import {
  BUBBLE_STYLE_IDS,
  BUBBLE_TARGET_OPTIONS,
  DEFAULT_DESIGN_SETTINGS,
  FONT_SIZE_MESSAGE,
  FONT_SIZE_UI,
  TEXT_DENSITY,
  densityIdFor,
  densityScale,
  normalizeDesignSettings,
  normalizeTextDensity,
  parseDesignSettings,
  resolveBubbleStyles,
  uiFontScale,
} from "../design.ts";

test("defaults include independent bubble styles and font sizes", () => {
  assert.equal(DEFAULT_DESIGN_SETTINGS.bubbleStyleMine, "solid");
  assert.equal(DEFAULT_DESIGN_SETTINGS.bubbleStyleOther, "solid");
  assert.equal(DEFAULT_DESIGN_SETTINGS.bubbleStyle, "solid");
  assert.equal(DEFAULT_DESIGN_SETTINGS.bubbleMine, true);
  assert.equal(DEFAULT_DESIGN_SETTINGS.textDensity, 100);
  assert.equal(DEFAULT_DESIGN_SETTINGS.density, "comfortable");
  assert.equal(DEFAULT_DESIGN_SETTINGS.fontSizeMessage, 13.5);
  assert.equal(DEFAULT_DESIGN_SETTINGS.fontSizeUi, 13.5);
  assert.deepEqual(
    DEFAULT_DESIGN_SETTINGS,
    normalizeDesignSettings({}),
  );
  assert.deepEqual(
    DEFAULT_DESIGN_SETTINGS,
    parseDesignSettings("{bad json"),
  );
  assert.deepEqual(DEFAULT_DESIGN_SETTINGS, normalizeDesignSettings(null));
});

test("legacy {bubbleStyle, bubbleMine} migrates into per-side styles", () => {
  const outline = normalizeDesignSettings({ bubbleStyle: "outline", bubbleMine: true });
  assert.equal(outline.bubbleStyleOther, "outline");
  assert.equal(outline.bubbleStyleMine, "outline");
  assert.equal(outline.bubbleStyle, "outline");
  assert.equal(outline.bubbleMine, true);

  const mineHidden = normalizeDesignSettings({ bubbleStyle: "transparent", bubbleMine: false });
  assert.equal(mineHidden.bubbleStyleOther, "transparent");
  assert.equal(mineHidden.bubbleStyleMine, "none");
  assert.equal(mineHidden.bubbleStyle, "transparent");
  assert.equal(mineHidden.bubbleMine, false);

  const noBubbles = normalizeDesignSettings({ bubbleStyle: "none", bubbleMine: true });
  assert.equal(noBubbles.bubbleStyleOther, "none");
  assert.equal(noBubbles.bubbleStyleMine, "none");
  assert.equal(noBubbles.bubbleMine, false);

  // Old persisted payload without the new keys parses the same way.
  const parsed = parseDesignSettings(JSON.stringify({ bubbleStyle: "outline", bubbleMine: false }));
  assert.equal(parsed.bubbleStyleMine, "none");
  assert.equal(parsed.bubbleStyleOther, "outline");
});

test("independent bubble styles validate separately and legacy mirrors derive", () => {
  const mixed = normalizeDesignSettings({ bubbleStyleMine: "solid", bubbleStyleOther: "outline" });
  assert.equal(mixed.bubbleStyleMine, "solid");
  assert.equal(mixed.bubbleStyleOther, "outline");
  assert.equal(mixed.bubbleStyle, "outline");
  assert.equal(mixed.bubbleMine, true);
  assert.deepEqual(resolveBubbleStyles(mixed), { mine: "solid", other: "outline" });

  const noneMine = normalizeDesignSettings({ bubbleStyleMine: "none", bubbleStyleOther: "transparent" });
  assert.equal(noneMine.bubbleStyleMine, "none");
  assert.equal(noneMine.bubbleStyleOther, "transparent");
  assert.equal(noneMine.bubbleStyle, "transparent");
  assert.equal(noneMine.bubbleMine, false);
  assert.deepEqual(resolveBubbleStyles(noneMine), { mine: "none", other: "transparent" });

  // Per-side values win over stale legacy fields.
  const overrides = normalizeDesignSettings({
    bubbleStyle: "solid",
    bubbleMine: true,
    bubbleStyleMine: "none",
    bubbleStyleOther: "outline",
  });
  assert.equal(overrides.bubbleStyleMine, "none");
  assert.equal(overrides.bubbleStyleOther, "outline");
  assert.equal(overrides.bubbleStyle, "outline");
  assert.equal(overrides.bubbleMine, false);
});

test("invalid bubble values fall back safely", () => {
  const invalid = normalizeDesignSettings({
    bubbleStyleMine: "glow",
    bubbleStyleOther: 42,
    bubbleStyle: "neon",
  });
  assert.equal(invalid.bubbleStyleMine, "solid");
  assert.equal(invalid.bubbleStyleOther, "solid");
  assert.equal(invalid.bubbleStyle, "solid");
  assert.equal(invalid.bubbleMine, true);

  // Partial validity: valid per-side value is kept while invalid falls back to legacy.
  const partial = normalizeDesignSettings({
    bubbleStyle: "outline",
    bubbleStyleMine: "transparent",
    bubbleStyleOther: "bogus",
  });
  assert.equal(partial.bubbleStyleMine, "transparent");
  assert.equal(partial.bubbleStyleOther, "outline");

  for (const id of BUBBLE_STYLE_IDS) {
    const normalized = normalizeDesignSettings({ bubbleStyleMine: id, bubbleStyleOther: id });
    assert.equal(normalized.bubbleStyleMine, id);
    assert.equal(normalized.bubbleStyleOther, id);
  }
  assert.deepEqual(
    BUBBLE_TARGET_OPTIONS.map((option) => option.id),
    ["mine", "other"],
  );
  assert.deepEqual(
    BUBBLE_TARGET_OPTIONS.map((option) => option.label),
    ["Your messages", "Others' messages"],
  );
});

test("text density is continuous 50-200 with legacy density migration", () => {
  assert.deepEqual(TEXT_DENSITY, { min: 50, max: 200, step: 1, default: 100 });
  assert.equal(normalizeTextDensity(137), 137);
  assert.equal(normalizeTextDensity(50), 50);
  assert.equal(normalizeTextDensity(200), 200);
  assert.equal(normalizeTextDensity(49), 50);
  assert.equal(normalizeTextDensity(500), 200);
  assert.equal(normalizeTextDensity(137.4), 137);
  assert.equal(normalizeTextDensity("137"), 100);
  assert.equal(normalizeTextDensity(Number.NaN), 100);
  // Legacy presets map onto the new scale when textDensity is absent.
  assert.equal(normalizeDesignSettings({ density: "compact" }).textDensity, 90);
  assert.equal(normalizeDesignSettings({ density: "comfortable" }).textDensity, 100);
  assert.equal(normalizeDesignSettings({ density: "roomy" }).textDensity, 112);
  // textDensity wins over a stale legacy mirror.
  const continuous = normalizeDesignSettings({ textDensity: 137, density: "compact" });
  assert.equal(continuous.textDensity, 137);
  assert.equal(continuous.density, "roomy");
  assert.equal(densityIdFor(90), "compact");
  assert.equal(densityIdFor(100), "comfortable");
  assert.equal(densityIdFor(112), "roomy");
  assert.equal(densityScale(50), 0.5);
  assert.equal(densityScale(100), 1);
  assert.equal(densityScale(137), 1.37);
  assert.equal(densityScale(200), 2);
  assert.deepEqual(
    parseDesignSettings(JSON.stringify({ density: "roomy" })),
    { ...DEFAULT_DESIGN_SETTINGS, textDensity: 112, density: "roomy" },
  );
});

test("message font size clamps 8-36 with 0.1 precision and falls back", () => {
  assert.equal(FONT_SIZE_MESSAGE.min, 8);
  assert.equal(FONT_SIZE_MESSAGE.max, 36);
  assert.equal(FONT_SIZE_MESSAGE.step, 0.1);
  assert.equal(FONT_SIZE_MESSAGE.sliderStep, 0.5);
  assert.equal(normalizeDesignSettings({ fontSizeMessage: 99 }).fontSizeMessage, 36);
  assert.equal(normalizeDesignSettings({ fontSizeMessage: -3 }).fontSizeMessage, 8);
  assert.equal(normalizeDesignSettings({ fontSizeMessage: 8 }).fontSizeMessage, 8);
  assert.equal(normalizeDesignSettings({ fontSizeMessage: 13.7 }).fontSizeMessage, 13.7);
  assert.equal(normalizeDesignSettings({ fontSizeMessage: 36 }).fontSizeMessage, 36);
  assert.equal(normalizeDesignSettings({ fontSizeMessage: 13.74 }).fontSizeMessage, 13.7);
  assert.equal(normalizeDesignSettings({ fontSizeMessage: 13.75 }).fontSizeMessage, 13.8);
  assert.equal(normalizeDesignSettings({ fontSizeMessage: "14" }).fontSizeMessage, 13.5);
  assert.equal(normalizeDesignSettings({ fontSizeMessage: Number.NaN }).fontSizeMessage, 13.5);
  assert.equal(normalizeDesignSettings({ fontSizeMessage: Number.POSITIVE_INFINITY }).fontSizeMessage, 13.5);
  assert.equal(normalizeDesignSettings({ fontSizeMessage: 35.96 }).fontSizeMessage, 36);
});

test("UI font size clamps 6-40 with 0.1 precision and falls back", () => {
  assert.equal(FONT_SIZE_UI.min, 6);
  assert.equal(FONT_SIZE_UI.max, 40);
  assert.equal(FONT_SIZE_UI.step, 0.1);
  assert.equal(FONT_SIZE_UI.sliderStep, 0.5);
  assert.equal(normalizeDesignSettings({ fontSizeUi: 99 }).fontSizeUi, 40);
  assert.equal(normalizeDesignSettings({ fontSizeUi: 0 }).fontSizeUi, 6);
  assert.equal(normalizeDesignSettings({ fontSizeUi: 6 }).fontSizeUi, 6);
  assert.equal(normalizeDesignSettings({ fontSizeUi: 40 }).fontSizeUi, 40);
  assert.equal(normalizeDesignSettings({ fontSizeUi: 13.7 }).fontSizeUi, 13.7);
  assert.equal(normalizeDesignSettings({ fontSizeUi: 14.26 }).fontSizeUi, 14.3);
  assert.equal(normalizeDesignSettings({ fontSizeUi: "15" }).fontSizeUi, 13.5);
  assert.equal(normalizeDesignSettings({ fontSizeUi: Number.NaN }).fontSizeUi, 13.5);
  assert.equal(normalizeDesignSettings({ fontSizeUi: -Infinity }).fontSizeUi, 13.5);
});

test("UI scale factor is 1 at default and linear across expanded range", () => {
  assert.equal(uiFontScale(13.5), 1);
  assert.equal(uiFontScale(6), 0.444444);
  assert.equal(uiFontScale(40), 2.962963);
  assert.equal(uiFontScale(13.5), 1);
});

test("other settings normalize unchanged", () => {
  const custom = normalizeDesignSettings({
    radius: "round",
    textDensity: 112,
    messageLayout: "stream",
    language: "vi",
    sendMode: "editor",
    reduceMotion: true,
    showTimestamps: false,
    fontSizeMessage: 13.7,
    fontSizeUi: 13.7,
  });
  assert.equal(custom.radius, "round");
  assert.equal(custom.textDensity, 112);
  assert.equal(custom.density, "roomy");
  assert.equal(custom.messageLayout, "stream");
  assert.equal(custom.language, "vi");
  assert.equal(custom.sendMode, "editor");
  assert.equal(custom.reduceMotion, true);
  assert.equal(custom.showTimestamps, false);
  assert.equal(custom.bubbleStyleMine, "solid");
  assert.equal(custom.bubbleStyleOther, "solid");
  assert.equal(custom.fontSizeMessage, 13.7);
  assert.equal(custom.fontSizeUi, 13.7);
});
