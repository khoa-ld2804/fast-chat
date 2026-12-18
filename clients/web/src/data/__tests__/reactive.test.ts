/* Pure reactive helper tests (Node --test, direct .ts imports). */
import assert from "node:assert/strict";
import test from "node:test";
import { changedKeys, createBatcher } from "../reactive.ts";

test("changedKeys compares Object.is over own keys, including add/remove", () => {
  const a: Record<string, unknown> = {
    same: 1,
    changed: "a",
    nan: Number.NaN,
    zero: 0,
  };
  const b: Record<string, unknown> = {
    same: 1,
    changed: "b",
    nan: Number.NaN,
    zero: -0,
  };
  assert.deepEqual(changedKeys(a, b), ["changed", "zero"]);
  assert.deepEqual(changedKeys(a, a), []);

  const prev: Record<string, unknown> = { keep: 1, removed: 2 };
  const next: Record<string, unknown> = { keep: 1, added: undefined };
  assert.deepEqual(changedKeys(prev, next), ["removed", "added"]);
});

test("createBatcher coalesces bursts into one run", () => {
  const tasks: Array<() => void> = [];
  let calls = 0;
  const batcher = createBatcher(() => calls++, {
    schedule: (task) => tasks.push(task),
  });

  batcher.schedule();
  batcher.schedule();
  batcher.schedule();
  batcher.schedule();
  batcher.schedule();
  assert.equal(batcher.pending, true);
  assert.equal(tasks.length, 1);
  assert.equal(calls, 0);

  tasks.shift()!();
  assert.equal(calls, 1);
  assert.equal(batcher.pending, false);
});

test("createBatcher cancel prevents flush and stale tasks; reschedule works", () => {
  const tasks: Array<() => void> = [];
  let calls = 0;
  const batcher = createBatcher(() => calls++, {
    schedule: (task) => tasks.push(task),
  });

  batcher.schedule();
  batcher.cancel();
  assert.equal(batcher.pending, false);
  tasks.shift()!();
  assert.equal(calls, 0);

  batcher.schedule();
  const stale = tasks.shift()!;
  batcher.cancel();
  batcher.schedule();
  const fresh = tasks.shift()!;
  stale();
  assert.equal(calls, 0);
  fresh();
  assert.equal(calls, 1);

  batcher.schedule();
  tasks.shift()!();
  assert.equal(calls, 2);
});

test("createBatcher schedules on a microtask by default", async () => {
  let calls = 0;
  const batcher = createBatcher(() => calls++);
  batcher.schedule();
  batcher.schedule();
  batcher.schedule();
  assert.equal(calls, 0);
  await Promise.resolve();
  assert.equal(calls, 1);
  assert.equal(batcher.pending, false);

  batcher.schedule();
  await Promise.resolve();
  assert.equal(calls, 2);
});
