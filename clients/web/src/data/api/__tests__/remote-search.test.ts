/* Remote SearchService response mapping — Node test runner with TS stripping. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { create } from "@bufbuild/protobuf";
import { timestampFromDate } from "@bufbuild/protobuf/wkt";
import ts from "typescript";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      context.parentURL &&
      !path.extname(specifier)
    ) {
      const base = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier);
      for (const candidate of [base + ".ts", base + ".tsx", path.join(base, "index.ts")]) {
        if (fs.existsSync(candidate)) {
          return { url: pathToFileURL(candidate).href, shortCircuit: true };
        }
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.includes("/src/gen/") && url.endsWith(".ts")) {
      const source = fs.readFileSync(fileURLToPath(url), "utf8");
      return {
        format: "module",
        source: ts.transpileModule(source, {
          compilerOptions: {
            module: ts.ModuleKind.ESNext,
            target: ts.ScriptTarget.ES2022,
          },
        }).outputText,
        shortCircuit: true,
      };
    }
    return nextLoad(url, context);
  },
});

const { MessageSchema, MessageSearchHitSchema, SearchMessagesResponseSchema } = await import(
  "../../../gen/chat/v1/chat_pb.ts"
);
const { mapSearchHit, mapSearchMessagesResponse } = await import("../remote.ts");

const createdAt = timestampFromDate(new Date("2026-12-19T11:55:00.000Z"));
const message = create(MessageSchema, {
  id: "m-1",
  roomId: "design",
  roomSeq: 7n,
  senderId: "maya",
  clientMessageId: "c-1",
  text: "蒼穹 デザイン tokens",
  createdAt,
});

test("mapSearchHit maps proto message, score, roomName and snippet", () => {
  const hit = create(MessageSearchHitSchema, {
    message,
    score: 4.25,
    roomName: "design",
    snippet: "蒼穹 デザイン tokens",
  });
  const mapped = mapSearchHit(hit);
  assert.ok(mapped);
  assert.equal(mapped.message.id, "m-1");
  assert.equal(mapped.message.roomId, "design");
  assert.equal(mapped.message.roomSeq, 7);
  assert.equal(mapped.message.senderId, "maya");
  assert.equal(mapped.message.text, "蒼穹 デザイン tokens");
  assert.equal(mapped.message.createdAt, "2026-12-19T11:55:00.000Z");
  assert.equal(mapped.score, 4.25);
  assert.equal(mapped.roomName, "design");
  assert.equal(mapped.snippet, "蒼穹 デザイン tokens");
});

test("mapSearchMessagesResponse preserves hits, next cursor and tookMs", () => {
  const res = create(SearchMessagesResponseSchema, {
    hits: [
      create(MessageSearchHitSchema, {
        message,
        score: 2.5,
        roomName: "design",
        snippet: "蒼穹",
      }),
      create(MessageSearchHitSchema, {
        message: undefined,
        score: 1,
        roomName: "ignored",
        snippet: "no message",
      }),
    ],
    nextCursor: "o:25",
    tookMs: 13,
  });
  const mapped = mapSearchMessagesResponse(res);
  assert.equal(mapped.hits.length, 1);
  assert.equal(mapped.hits[0]?.message.id, "m-1");
  assert.equal(mapped.hits[0]?.score, 2.5);
  assert.equal(mapped.nextCursor, "o:25");
  assert.equal(mapped.tookMs, 13);
});
