import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_DESIGN_SETTINGS,
  normalizeDesignSettings,
} from "../design.ts";
import {
  appearancePreferencesEqual,
  designFromAppearancePreferences,
  normalizeAppearancePreferences,
  themeFromAppearancePreferences,
  toAppearancePreferences,
} from "../preferences.ts";

test("toAppearancePreferences emits a flat, derived DTO", () => {
  const design = normalizeDesignSettings({
    radius: "round",
    textDensity: 137,
    messageLayout: "stream",
    bubbleStyleMine: "outline",
    bubbleStyleOther: "transparent",
    fontSizeMessage: 13.7,
    fontSizeUi: 9,
    language: "vi",
    sendMode: "editor",
    reduceMotion: true,
    showTimestamps: false,
  });
  const dto = toAppearancePreferences(design, { mode: "light", palette: "notebook" });
  assert.deepEqual(dto, {
    palette: "notebook",
    themeMode: "light",
    radius: "round",
    textDensity: 137,
    messageLayout: "stream",
    bubbleStyleMine: "outline",
    bubbleStyleOther: "transparent",
    fontSizeMessage: 13.7,
    fontSizeUi: 9,
    language: "vi",
    sendMode: "editor",
    reduceMotion: true,
    showTimestamps: false,
  });
  assert.equal("density" in dto, false);
  assert.equal("bubbleStyle" in dto, false);
  assert.equal(toAppearancePreferences(design, { mode: "bogus" as never, palette: "bogus" as never }).themeMode, "dark");
});

test("from/normalize validates clamps and migrates remote DTOs", () => {
  const defaults = normalizeAppearancePreferences(null);
  assert.deepEqual(defaults, toAppearancePreferences(DEFAULT_DESIGN_SETTINGS, { mode: "dark", palette: "discord" }));
  assert.deepEqual(normalizeAppearancePreferences("junk"), defaults);
  assert.deepEqual(normalizeAppearancePreferences([]), defaults);

  const clamped = normalizeAppearancePreferences({
    palette: "nope",
    themeMode: "neon",
    textDensity: 999,
    fontSizeMessage: 100,
    fontSizeUi: 2,
    radius: "round",
  });
  assert.equal(clamped.palette, "discord");
  assert.equal(clamped.themeMode, "dark");
  assert.equal(clamped.textDensity, 200);
  assert.equal(clamped.fontSizeMessage, 36);
  assert.equal(clamped.fontSizeUi, 6);
  assert.equal(clamped.radius, "round");

  // Legacy remote payload with only a density preset migrates.
  const legacy = normalizeAppearancePreferences({ density: "compact", fontSizeUi: 13.7 });
  assert.equal(legacy.textDensity, 90);
  assert.equal(legacy.fontSizeUi, 13.7);
});

test("designFrom/themeFrom round-trip through the DTO", () => {
  const design = normalizeDesignSettings({ textDensity: 137, fontSizeMessage: 13.7, fontSizeUi: 24 });
  const dto = toAppearancePreferences(design, { mode: "system", palette: "linear" });
  const roundTripped = designFromAppearancePreferences(dto);
  assert.deepEqual(roundTripped, normalizeDesignSettings(design));
  assert.equal(roundTripped.density, "roomy");
  assert.deepEqual(themeFromAppearancePreferences(dto), { mode: "system", palette: "linear" });
});

test("appearancePreferencesEqual compares every field", () => {
  const a = toAppearancePreferences(DEFAULT_DESIGN_SETTINGS, { mode: "dark", palette: "discord" });
  const b = { ...a };
  assert.equal(appearancePreferencesEqual(a, b), true);
  b.textDensity = 101;
  assert.equal(appearancePreferencesEqual(a, b), false);
  assert.equal(appearancePreferencesEqual(null, null), true);
  assert.equal(appearancePreferencesEqual(a, null), false);
});
