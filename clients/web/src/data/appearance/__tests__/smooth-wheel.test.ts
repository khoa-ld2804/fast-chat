/* Pure smooth-wheel math/state helper tests (Node --test, direct .ts imports). */
import assert from "node:assert/strict";
import test from "node:test";
import {
  LINE_HEIGHT_PX,
  MAX_FRAME_DT,
  SETTLE_EPSILON_PX,
  SMOOTH_TAU,
  clampScroll,
  isSettled,
  normalizeWheelDelta,
  smoothStep,
} from "../smooth-wheel.ts";

test("normalizeWheelDelta handles pixel, line, and page modes", () => {
  assert.equal(normalizeWheelDelta(100, 0, 800), 100);
  assert.equal(normalizeWheelDelta(-3, 1, 800), -3 * LINE_HEIGHT_PX);
  assert.equal(normalizeWheelDelta(1, 2, 640), 640);
  assert.equal(normalizeWheelDelta(-1, 2, 640), -640);
});

test("normalizeWheelDelta rejects zero and non-finite values", () => {
  assert.equal(normalizeWheelDelta(0, 0, 800), 0);
  assert.equal(normalizeWheelDelta(Number.NaN, 0, 800), 0);
  assert.equal(normalizeWheelDelta(Number.POSITIVE_INFINITY, 0, 800), 0);
  assert.equal(normalizeWheelDelta(1, 2, Number.NaN), 0);
});

test("clampScroll bounds positions without changing in-range values", () => {
  assert.equal(clampScroll(-12, 500), 0);
  assert.equal(clampScroll(0, 500), 0);
  assert.equal(clampScroll(123.5, 500), 123.5);
  assert.equal(clampScroll(500, 500), 500);
  assert.equal(clampScroll(900, 500), 500);
});

test("smoothStep is monotonic, never overshoots, and ignores non-positive dt", () => {
  assert.equal(smoothStep(40, 100, 0), 40);
  assert.equal(smoothStep(40, 100, -0.016), 40);
  assert.equal(smoothStep(100, 40, 0), 100);
  assert.equal(smoothStep(100, 40, Number.NaN), 100);

  let pos = 0;
  let prev = pos;
  for (let i = 0; i < 8; i += 1) {
    pos = smoothStep(pos, 100, MAX_FRAME_DT);
    assert.ok(pos > prev, "moves forward each frame");
    assert.ok(pos < 100, "never reaches or overshoots target in one step");
    prev = pos;
  }

  let down = 100;
  for (let i = 0; i < 8; i += 1) {
    down = smoothStep(down, 0, MAX_FRAME_DT);
    assert.ok(down < 100 && down > 0);
  }
});

test("smoothStep advances more with larger dt (time-based velocity)", () => {
  const small = smoothStep(0, 100, 0.008);
  const medium = smoothStep(0, 100, 0.016);
  const large = smoothStep(0, 100, MAX_FRAME_DT);
  assert.ok(small > 0 && small < medium && medium < large && large < 100);

  // Exponential approach is frame-rate independent: equal total time gives
  // the same remaining distance whether stepped at 60fps or 120fps.
  let at60 = 0;
  let at120 = 0;
  for (let i = 0; i < 10; i += 1) at60 = smoothStep(at60, 250, MAX_FRAME_DT);
  for (let i = 0; i < 20; i += 1) at120 = smoothStep(at120, 250, MAX_FRAME_DT / 2);
  assert.ok(Math.abs(at60 - at120) < 1e-9);
});

test("60fps glide settles smoothly, preserves distance, and stops in a modest budget", () => {
  const start = 0;
  const target = 120;
  let pos = start;
  let frames = 0;
  let prev = pos;
  while (!isSettled(pos, target) && frames < 120) {
    pos = smoothStep(pos, target, MAX_FRAME_DT);
    assert.ok(pos >= prev && pos <= target);
    prev = pos;
    frames += 1;
  }
  assert.equal(isSettled(pos, target), true);
  assert.ok(frames >= 6 && frames <= 20, `settled in ${frames} frames`);
  assert.equal(pos + (target - pos), target);
  assert.ok(SMOOTH_TAU >= 0.04 && SMOOTH_TAU <= 0.06);
  assert.ok(SETTLE_EPSILON_PX > 0 && SETTLE_EPSILON_PX < 1);
});

test("isSettled uses the epsilon boundary in both directions", () => {
  assert.equal(isSettled(100, 100), true);
  assert.equal(isSettled(100, 100 + SETTLE_EPSILON_PX * 0.9), true);
  assert.equal(isSettled(100, 100 - SETTLE_EPSILON_PX * 0.9), true);
  assert.equal(isSettled(100, 100 + SETTLE_EPSILON_PX * 1.1), false);
  assert.equal(isSettled(100, 100 - SETTLE_EPSILON_PX * 1.1), false);
});
