/* Pure shallow memoizer tests (Node --test, direct .ts imports). */
import assert from "node:assert/strict";
import test from "node:test";
import { memoize } from "../../memo.ts";

test("memoize reuses the previous result for shallow-Object.is-equal args", () => {
  let calls = 0;
  const fn = memoize((a: object, b: number) => {
    calls++;
    return { value: b };
  });
  const a = { x: 1 };
  const first = fn(a, Number.NaN);
  assert.equal(fn(a, Number.NaN), first);
  assert.equal(calls, 1);

  fn(a, 2);
  assert.equal(calls, 2);

  // Different object identity or -0 vs 0 recomputes.
  fn({ x: 1 }, 2);
  assert.equal(calls, 3);
  fn(a, -0);
  fn(a, 0);
  assert.equal(calls, 5);
});

test("memoize handles arity changes and single-arg deps", () => {
  let calls = 0;
  const fn = memoize((...args: unknown[]) => {
    calls++;
    return args.length;
  });
  assert.equal(fn(), 0);
  assert.equal(fn(), 0);
  assert.equal(calls, 1);
  assert.equal(fn(1), 1);
  assert.equal(fn(), 0);
  assert.equal(calls, 3);
});
