/* Qwik mock controller for Document rooms.
 * Optimistic explicit save + localStorage "server" truth for revision
 * conflicts across tabs/reloads; drafts are kept locally per room. */

import {
  $,
  isBrowser,
  useConstant,
  useStore,
  useVisibleTask$,
  type QRL,
} from "@qwik.dev/core";
import {
  applyDocumentSaved,
  applyExternalDocument,
  beginDocumentSave,
  cancelDocumentEdit,
  createDocState,
  dismissDocumentError,
  docStateFromRecord,
  editDocumentBody,
  editDocumentTitle,
  enterDocumentEdit,
  failDocumentSave,
  reloadLatestDocument,
  setDocumentMode,
  type DocState,
  type DocumentError,
  type DocumentMode,
  type DocumentRecord,
} from "~/core/documents";
import { buildDocumentSeed, type DocumentRoomOptions } from "./seed";
import {
  clearDocumentDraft,
  documentStorageKey,
  loadDocumentDraft,
  loadDocumentRecord,
  restoreDocumentRecord,
  saveDocumentDraft,
  saveDocumentRecord,
} from "./storage";

export interface DocumentRoomActions {
  onEdit$: QRL<() => void>;
  onCancel$: QRL<() => void>;
  onSetMode$: QRL<(mode: DocumentMode) => void>;
  onTitleInput$: QRL<(title: string) => void>;
  onBodyInput$: QRL<(bodyMarkdown: string) => void>;
  onSave$: QRL<() => void>;
  onReloadLatest$: QRL<() => void>;
  onDismissError$: QRL<() => void>;
  onReset$: QRL<() => void>;
}

export interface DocumentRoomController {
  /** Reactive DocState store (use with selectDocumentView). */
  view: DocState;
  actions: DocumentRoomActions;
  /** Seed options used for this controller (serializable). */
  roomId: string;
}

function cloneDoc(state: DocState): DocState {
  return JSON.parse(JSON.stringify(state)) as DocState;
}

function commitDoc(
  store: DocState,
  next: DocState,
  options: { persistDraft?: boolean } = {},
): void {
  Object.assign(store, next);
  if (options.persistDraft === false) return;
  if (next.dirty && next.canEdit) {
    saveDocumentDraft(next.roomId, {
      baseRevision: next.revision,
      title: next.draftTitle,
      bodyMarkdown: next.draftBodyMarkdown,
    });
  } else {
    clearDocumentDraft(next.roomId);
  }
}

function draftForState(state: DocState): {
  baseRevision: number;
  title: string;
  bodyMarkdown: string;
} {
  return {
    baseRevision: state.revision,
    title: state.draftTitle,
    bodyMarkdown: state.draftBodyMarkdown,
  };
}

/** Per-document-room Qwik mock controller. */
export function useDocumentRoom(
  roomId: string,
  options: DocumentRoomOptions = {},
): DocumentRoomController {
  const seed = useConstant(() => buildDocumentSeed(roomId, options));
  const initial = useConstant(() =>
    docStateFromRecord(seed, { canEdit: options.canEdit ?? true }),
  );
  const store = useStore<DocState>(initial);

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    if (!isBrowser) return;
    const currentSeed = buildDocumentSeed(roomId, options);
    const storedRecord = loadDocumentRecord(roomId);
    const record = storedRecord ?? currentSeed;
    let restored = docStateFromRecord(record, {
      canEdit: options.canEdit ?? true,
    });
    const draft = loadDocumentDraft(roomId);
    if (
      draft &&
      (draft.title !== record.title || draft.bodyMarkdown !== record.bodyMarkdown)
    ) {
      restored = {
        ...restored,
        draftTitle: draft.title,
        draftBodyMarkdown: draft.bodyMarkdown,
        dirty: true,
        mode: restored.canEdit ? "edit" : "read",
        // A newer server revision turns the restored draft into a conflict.
        ...(draft.baseRevision !== record.revision
          ? {
              status: "conflict" as const,
              error: {
                code: "failed_precondition" as const,
                reason: "conflict",
                field: "base_revision" as const,
                currentRevision: record.revision,
                retryable: false,
              },
            }
          : {}),
      };
    }
    commitDoc(store, restored, { persistDraft: false });

    const onStorage = (event: StorageEvent) => {
      // Drafts stay local to the tab's editing session; only the persisted
      // server snapshot live-syncs (and never over a dirty local draft).
      if (event.key !== documentStorageKey(roomId)) return;
      const incoming = restoreDocumentRecord(event.newValue, roomId);
      if (!incoming) return;
      const current = cloneDoc(store);
      const next = applyExternalDocument(current, incoming);
      if (next !== current) {
        commitDoc(store, next, { persistDraft: false });
      }
    };
    window.addEventListener("storage", onStorage);
    cleanup(() => window.removeEventListener("storage", onStorage));
  });

  const onEdit$ = $(() => {
    const next = enterDocumentEdit(cloneDoc(store));
    commitDoc(store, next);
  });

  const onCancel$ = $(() => {
    const current = cloneDoc(store);
    if (current.saving) return;
    commitDoc(store, cancelDocumentEdit(current));
  });

  const onSetMode$ = $((mode: DocumentMode) => {
    const current = cloneDoc(store);
    if (mode === "edit") {
      commitDoc(store, enterDocumentEdit(current));
      return;
    }
    if (mode === "preview") {
      commitDoc(store, setDocumentMode(current, "preview"));
      return;
    }
    if (mode === "read") {
      if (current.dirty || current.saving) return;
      commitDoc(store, setDocumentMode(current, "read"));
    }
  });

  const onTitleInput$ = $((title: string) => {
    const next = editDocumentTitle(cloneDoc(store), title);
    commitDoc(store, next);
  });

  const onBodyInput$ = $((bodyMarkdown: string) => {
    const next = editDocumentBody(cloneDoc(store), bodyMarkdown);
    commitDoc(store, next);
  });

  const onSave$ = $(() => {
    const current = cloneDoc(store);
    const begun = beginDocumentSave(current);
    commitDoc(store, begun.state);
    if (!begun.input) return;
    const input = begun.input;
    const viewerName = options.viewerName ?? options.updatedBy ?? "Alex Kim";

    window.setTimeout(() => {
      const live = cloneDoc(store);
      if (!live.pending || live.pending.baseRevision !== input.baseRevision) {
        return;
      }
      const serverRecord = loadDocumentRecord(roomId) ?? buildDocumentSeed(roomId, options);
      if (serverRecord.revision === input.baseRevision) {
        const saved: DocumentRecord = {
          roomId,
          title: input.title,
          bodyMarkdown: input.bodyMarkdown,
          revision: serverRecord.revision + 1,
          updatedBy: viewerName,
          updatedAt: new Date().toISOString(),
          updatedAtLabel: "just now",
        };
        saveDocumentRecord(saved);
        const next = applyDocumentSaved(live, saved);
        commitDoc(store, next);
        if (next.dirty) {
          saveDocumentDraft(roomId, draftForState(next));
        } else {
          clearDocumentDraft(roomId);
        }
        return;
      }
      // Idempotent retry of an already-applied save returns the current document.
      if (
        serverRecord.revision === input.baseRevision + 1 &&
        serverRecord.title === input.title &&
        serverRecord.bodyMarkdown === input.bodyMarkdown
      ) {
        const next = applyDocumentSaved(live, serverRecord);
        commitDoc(store, next);
        clearDocumentDraft(roomId);
        return;
      }
      const error: DocumentError = {
        code: "failed_precondition",
        reason: "conflict",
        field: "base_revision",
        currentRevision: serverRecord.revision,
        retryable: false,
      };
      commitDoc(store, failDocumentSave(live, error));
      saveDocumentDraft(roomId, draftForState(live));
    }, 300);
  });

  const onReloadLatest$ = $(() => {
    const latest = loadDocumentRecord(roomId) ?? buildDocumentSeed(roomId, options);
    const next = reloadLatestDocument(cloneDoc(store), latest);
    commitDoc(store, next);
  });

  const onDismissError$ = $(() => {
    commitDoc(store, dismissDocumentError(cloneDoc(store)));
  });

  const onReset$ = $(() => {
    clearDocumentDraft(roomId);
    const fresh = buildDocumentSeed(roomId, options);
    const next = createDocState(roomId, fresh, { canEdit: options.canEdit ?? true });
    commitDoc(store, next, { persistDraft: false });
  });

  return {
    roomId,
    view: store,
    actions: {
      onEdit$,
      onCancel$,
      onSetMode$,
      onTitleInput$,
      onBodyInput$,
      onSave$,
      onReloadLatest$,
      onDismissError$,
      onReset$,
    },
  };
}

export { buildDocumentSeed } from "./seed";
export type { DocumentRoomOptions } from "./seed";
export {
  clearDocumentDraft,
  documentDraftKey,
  documentStorageKey,
  loadDocumentDraft,
  loadDocumentRecord,
  restoreDocumentDraft,
  restoreDocumentRecord,
  saveDocumentDraft,
  saveDocumentRecord,
  validateDocumentRecord,
  DOCUMENT_STORAGE_VERSION,
} from "./storage";
export type { DocumentDraft } from "./storage";
