/* Document mock persistence tests (Node test runner). */

import assert from "node:assert/strict";
import test from "node:test";
import {
  DOCUMENT_STORAGE_VERSION,
  clearDocumentDraft,
  clearDocumentRecord,
  documentDraftKey,
  documentStorageKey,
  loadDocumentDraft,
  loadDocumentRecord,
  restoreDocumentDraft,
  restoreDocumentRecord,
  saveDocumentDraft,
  saveDocumentRecord,
  validateDocumentRecord,
} from "../storage.ts";
import type { DocumentRecord } from "~/core/documents";

function memoryStorage(): Storage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => Array.from(data.keys())[index] ?? null,
    removeItem: (key) => {
      data.delete(key);
    },
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

const record: DocumentRecord = {
  roomId: "launch-brief",
  title: "Launch brief",
  bodyMarkdown: "# Hello",
  revision: 3,
  updatedBy: "Maya Chen",
  updatedAt: "2026-12-18T09:30:00.000Z",
  updatedAtLabel: "12m ago",
};

test("record validation rejects wrong rooms, non-positive revisions and junk", () => {
  assert.deepEqual(validateDocumentRecord(record, "launch-brief"), record);
  assert.equal(validateDocumentRecord(record, "other-room"), null);
  assert.equal(validateDocumentRecord({ ...record, revision: 0 }, "launch-brief"), null);
  assert.equal(validateDocumentRecord({ ...record, revision: 1.5 }, "launch-brief"), null);
  assert.equal(validateDocumentRecord({ ...record, title: 4 }, "launch-brief"), null);
  assert.equal(validateDocumentRecord({ ...record, bodyMarkdown: null }, "launch-brief"), null);
  assert.equal(validateDocumentRecord(null, "launch-brief"), null);
  assert.equal(validateDocumentRecord([], "launch-brief"), null);
  assert.deepEqual(
    validateDocumentRecord({ ...record, updatedAtLabel: undefined }, "launch-brief"),
    {
      roomId: "launch-brief",
      title: "Launch brief",
      bodyMarkdown: "# Hello",
      revision: 3,
      updatedBy: "Maya Chen",
      updatedAt: "2026-12-18T09:30:00.000Z",
    },
  );
});

test("document snapshots round-trip with version envelope and rejected corrupt values", () => {
  const storage = memoryStorage();
  saveDocumentRecord(record, storage);
  assert.equal(storage.data.size, 1);
  assert.ok(storage.data.has(documentStorageKey("launch-brief")));
  const parsed = JSON.parse(storage.data.get(documentStorageKey("launch-brief"))!);
  assert.equal(parsed.version, DOCUMENT_STORAGE_VERSION);
  assert.deepEqual(loadDocumentRecord("launch-brief", storage), record);
  assert.equal(loadDocumentRecord("other", storage), null);

  storage.setItem(
    documentStorageKey("launch-brief"),
    JSON.stringify({ version: 99, document: record }),
  );
  assert.equal(loadDocumentRecord("launch-brief", storage), null);
  storage.setItem(documentStorageKey("launch-brief"), "{not json");
  assert.equal(loadDocumentRecord("launch-brief", storage), null);
  assert.equal(restoreDocumentRecord(null, "launch-brief"), null);

  clearDocumentRecord("launch-brief", storage);
  assert.equal(loadDocumentRecord("launch-brief", storage), null);
  assert.equal(loadDocumentRecord("launch-brief", null), null);
  // Quota failures are swallowed: mock state remains in memory.
  const failing = memoryStorage();
  failing.setItem = () => {
    throw new Error("quota");
  };
  assert.doesNotThrow(() => saveDocumentRecord(record, failing));
});

test("local drafts persist per room and reject stale versions/shapes", () => {
  const storage = memoryStorage();
  const draft = { baseRevision: 3, title: "Draft title", bodyMarkdown: "Draft body" };
  saveDocumentDraft("launch-brief", draft, storage);
  assert.deepEqual(loadDocumentDraft("launch-brief", storage), draft);
  assert.equal(loadDocumentDraft("other", storage), null);

  const raw = storage.data.get(documentDraftKey("launch-brief"))!;
  const parsed = JSON.parse(raw);
  parsed.version = DOCUMENT_STORAGE_VERSION + 1;
  storage.setItem(documentDraftKey("launch-brief"), JSON.stringify(parsed));
  assert.equal(loadDocumentDraft("launch-brief", storage), null);

  storage.setItem(
    documentDraftKey("launch-brief"),
    JSON.stringify({
      version: DOCUMENT_STORAGE_VERSION,
      roomId: "launch-brief",
      draft: { ...draft, baseRevision: 0 },
    }),
  );
  assert.equal(loadDocumentDraft("launch-brief", storage), null);

  storage.setItem(
    documentDraftKey("launch-brief"),
    JSON.stringify({
      version: DOCUMENT_STORAGE_VERSION,
      roomId: "other",
      draft,
    }),
  );
  assert.equal(restoreDocumentDraft(storage.getItem(documentDraftKey("launch-brief")), "launch-brief"), null);

  clearDocumentDraft("launch-brief", storage);
  assert.equal(loadDocumentDraft("launch-brief", storage), null);
  assert.equal(loadDocumentDraft("launch-brief", null), null);
});
