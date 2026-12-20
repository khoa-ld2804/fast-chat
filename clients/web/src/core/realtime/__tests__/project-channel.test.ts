/* Project channel naming + realtime project event validation tests. */
import assert from "node:assert/strict";
import test from "node:test";
import {
  createPublication,
  eventChannel,
  eventSeq,
  isRealtimeEvent,
  isValidPublication,
  parseChannel,
  projectChannel,
  projectChannels,
  MAX_SUBSCRIBED_PROJECTS,
} from "../index.ts";

test("realtime: project channel naming/parsing", () => {
  assert.equal(projectChannel("prj_1"), "project:prj_1");
  assert.deepEqual(parseChannel("project:prj_1"), { scope: "project", id: "prj_1" });
  assert.deepEqual(projectChannels(["prj_1", "prj_1", "prj_2"]), ["project:prj_1", "project:prj_2"]);
  assert.throws(() => projectChannels(["bad id"]), TypeError);
  assert.throws(
    () => projectChannels(Array.from({ length: MAX_SUBSCRIBED_PROJECTS + 1 }, (_, i) => `p${i}`)),
    RangeError,
  );
});

test("realtime: project.event publication is durable and channel-bound", () => {
  const event = {
    kind: "project.event" as const,
    projectId: "prj_1",
    seq: 3,
    atMs: 1766000000000,
    event: {
      projectId: "prj_1",
      seq: 3,
      type: "task_updated" as const,
    },
  };
  assert.equal(isRealtimeEvent(event), true);
  assert.equal(eventChannel(event), "project:prj_1");
  assert.equal(eventSeq(event), 3);
  const pub = createPublication(event);
  assert.equal(pub.channel, "project:prj_1");
  assert.equal(pub.seq, 3);
  assert.equal(isValidPublication(pub), true);
  assert.equal(
    isValidPublication({ ...pub, channel: "project:prj_2" }),
    false,
  );
});
