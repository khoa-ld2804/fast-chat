import {
  $,
  component$,
  createContextId,
  useOnDocument,
  useSignal,
  useTask$,
  useContext,
  useVisibleTask$,
  type QRL,
} from "@qwik.dev/core";
import type { SendModeId } from "~/lib/send-strategy";
import { isRemoteMode } from "~/data/api/remote-config";
import { uploadAttachment } from "~/data/uploads/upload";
import type { CustomEmojiDef } from "~/core/markdown";
import {
  ComposerAttachmentChip,
  ComposerEditContext,
  ComposerReplyContext,
} from "./workspace/composer/ComposerContext";
import { ComposerToolbar } from "./workspace/composer/ComposerToolbar";
import { EmojiPicker } from "./workspace/composer/EmojiPicker";
import { MarkdownEditor } from "./workspace/composer/MarkdownEditor";
import {
  MAX_ATTACHMENT_BYTES,
  attachmentFromFile,
  cx,
  isAttachmentAllowed,
  type ChatAttachment,
  type ChatReplyRef,
  type ChatRoomKind,
} from "./primitives";

export interface SendModeValue {
  readonly value: SendModeId;
}

export const DEFAULT_SEND_MODE: SendModeValue = { value: "enter" };

/** Reactive send-key preference provided by the workspace container. */
export const SendModeContext = createContextId<SendModeValue>("chat.sendMode");

const MAX_LENGTH = 2000;
const DRAFT_PREFIX = "chat.draft.v1:";

interface FileLike {
  name: string;
  type?: string;
  size: number;
}

export interface ComposerProps {
  roomName: string;
  roomKind?: ChatRoomKind;
  roomId?: string;
  replyTo?: ChatReplyRef | null;
  compact?: boolean;
  sendMode?: SendModeId;
  onCancelReply$?: QRL<() => void>;
  onSend$: QRL<(text: string, attachment?: ChatAttachment) => void>;
  /* Additive product features (safe to omit). */
  /** Inline edit mode: shows edit banner and calls onSaveEdit$ instead of onSend$. */
  editing?: boolean;
  /** Original message text shown in the edit banner / initial edit value. */
  editText?: string;
  onCancelEdit$?: QRL<() => void>;
  onSaveEdit$?: QRL<(text: string) => void>;
  /** Controlled draft from the store; falls back to local storage when omitted. */
  draft?: string;
  onDraftChange$?: QRL<(text: string) => void>;
  /** Typing signal: called true on first keystroke and false after idle/submit. */
  onTypingChange$?: QRL<(typing: boolean) => void>;
  customEmojis?: readonly CustomEmojiDef[];
  /** Override the default "Message #room" placeholder (e.g. thread replies). */
  placeholder?: string;
}

export const Composer = component$<ComposerProps>((props) => {
  const {
    onSend$,
    onCancelReply$,
    onCancelEdit$,
    onSaveEdit$,
    onDraftChange$,
    onTypingChange$,
  } = props;
  const text = useSignal(props.editing ? (props.editText ?? "") : (props.draft ?? ""));
  const dragging = useSignal(false);
  const emojiOpen = useSignal(false);
  const attached = useSignal<ChatAttachment | null>(null);
  const uploadPct = useSignal(0);
  const uploadTimer = useSignal<number | null>(null);
  const uploadError = useSignal<string | undefined>(undefined);
  const lastFile = useSignal<FileLike | null>(null);
  const typingSent = useSignal(false);
  const typingTimer = useSignal<number | null>(null);
  const inputRef = useSignal<HTMLTextAreaElement>();
  const fileRef = useSignal<HTMLInputElement>();
  const contextSendMode = useContext(SendModeContext, DEFAULT_SEND_MODE);
  const sendMode = props.sendMode ?? contextSendMode.value;

  const editing = Boolean(props.editing);

  const placeholder = props.placeholder
    ? props.placeholder
    : editing
      ? "Edit message…"
      : props.roomKind === "dm"
        ? `Message ${props.roomName}`
        : `Message #${props.roomName}`;

  // Reset local composer state when switching rooms or entering/leaving edit mode.
  useTask$(({ track }) => {
    track(() => props.editing);
    track(() => props.editText);
    track(() => props.roomName);
    track(() => props.roomId);
    if (props.editing) {
      text.value = props.editText ?? "";
    } else if (props.draft !== undefined) {
      text.value = props.draft;
    } else {
      text.value = "";
    }
    attached.value = null;
    uploadPct.value = 0;
    uploadError.value = undefined;
    emojiOpen.value = false;
    typingSent.value = false;
  });

  // Mirror controlled draft updates from the store without clobbering composer UI.
  useTask$(({ track }) => {
    track(() => props.draft);
    if (props.editing || props.draft === undefined) return;
    if (props.draft !== text.value) text.value = props.draft;
  });

  // Restore local draft (when the store does not own drafts) on the client.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    track(() => props.roomName);
    track(() => props.roomId);
    if (props.editing || props.draft !== undefined || props.onDraftChange$) return;
    if (!text.value) {
      try {
        const saved = window.localStorage.getItem(`${DRAFT_PREFIX}${props.roomId ?? props.roomName}`);
        if (saved) text.value = saved;
      } catch {
        /* storage unavailable */
      }
    }
  });

  useOnDocument(
    "click",
    $((event) => {
      if (!emojiOpen.value) return;
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (target.closest("[data-emoji-popover]") || target.closest("[data-emoji-toggle]")) return;
      emojiOpen.value = false;
    }),
  );

  const persistDraft = $((value: string) => {
    onDraftChange$?.(value);
    if (onDraftChange$) return;
    try {
      const key = `${DRAFT_PREFIX}${props.roomId ?? props.roomName}`;
      if (value) window.localStorage.setItem(key, value);
      else window.localStorage.removeItem(key);
    } catch {
      /* storage unavailable */
    }
  });

  const notifyTyping = $((value: string) => {
    if (!onTypingChange$) return;
    if (!value.trim()) {
      if (typingTimer.value !== null) {
        window.clearTimeout(typingTimer.value);
        typingTimer.value = null;
      }
      if (typingSent.value) {
        typingSent.value = false;
        onTypingChange$(false);
      }
      return;
    }
    if (!typingSent.value) {
      typingSent.value = true;
      onTypingChange$(true);
    }
    if (typingTimer.value !== null) window.clearTimeout(typingTimer.value);
    typingTimer.value = window.setTimeout(() => {
      typingTimer.value = null;
      if (typingSent.value) {
        typingSent.value = false;
        onTypingChange$(false);
      }
    }, 2800);
  });

  const onEditorInput = $((value: string) => {
    text.value = value;
    persistDraft(value);
    notifyTyping(value);
  });

  const uploadSeq = useSignal(0);

  const startUpload = $((file: FileLike) => {
    if (uploadTimer.value !== null) {
      window.clearInterval(uploadTimer.value);
      uploadTimer.value = null;
    }
    const seq = ++uploadSeq.value;
    lastFile.value = file;
    const base = attachmentFromFile(file);
    if (!isAttachmentAllowed(file)) {
      attached.value = { ...base, status: "failed", meta: `${Math.round(file.size / (1024 * 1024))} MB` };
      uploadPct.value = 0;
      uploadError.value = `Larger than ${Math.round(MAX_ATTACHMENT_BYTES / (1024 * 1024))} MB`;
      return;
    }
    attached.value = { ...base, status: "pending", progress: 0 };
    uploadPct.value = 0;
    uploadError.value = undefined;
    if (isRemoteMode() && typeof File !== "undefined" && file instanceof File) {
      const roomId = props.roomId;
      void uploadAttachment(file, roomId)
        .then((done) => {
          if (uploadSeq.value !== seq) return;
          attached.value = done;
          uploadPct.value = 100;
        })
        .catch((error: unknown) => {
          if (uploadSeq.value !== seq) return;
          attached.value = { ...base, status: "failed" };
          uploadPct.value = 0;
          uploadError.value =
            error instanceof Error && error.message ? error.message : "Upload failed";
        });
      return;
    }
    uploadTimer.value = window.setInterval(() => {
      const current = attached.value;
      if (!current) {
        if (uploadTimer.value !== null) {
          window.clearInterval(uploadTimer.value);
          uploadTimer.value = null;
        }
        return;
      }
      const step = 11 + Math.round(Math.random() * 13);
      const next = Math.min(100, uploadPct.value + step);
      uploadPct.value = next;
      if (next >= 100) {
        if (uploadTimer.value !== null) {
          window.clearInterval(uploadTimer.value);
          uploadTimer.value = null;
        }
        attached.value = { ...current, status: "ready", progress: 100 };
      } else {
        attached.value = { ...current, progress: next };
      }
    }, 140);
  });

  const pickFile = $((file: FileLike | undefined | null) => {
    if (!file) return;
    emojiOpen.value = false;
    startUpload(file);
  });

  const retryUpload = $(() => {
    const file = lastFile.value;
    if (file) startUpload(file);
  });

  const removeAttachment = $(() => {
    uploadSeq.value += 1;
    if (uploadTimer.value !== null) {
      window.clearInterval(uploadTimer.value);
      uploadTimer.value = null;
    }
    attached.value = null;
    uploadPct.value = 0;
    uploadError.value = undefined;
    lastFile.value = null;
  });

  const submit = $(() => {
    const value = text.value.trim();
    const current = attached.value;
    const uploading = current?.status === "pending";
    const failed = current?.status === "failed";
    if (uploading || failed) return;
    if (editing) {
      if (!value) return;
      if (typingTimer.value !== null) {
        window.clearTimeout(typingTimer.value);
        typingTimer.value = null;
      }
      if (typingSent.value) {
        typingSent.value = false;
        onTypingChange$?.(false);
      }
      emojiOpen.value = false;
      onSaveEdit$?.(value);
      text.value = "";
      return;
    }
    if (!value && !current) return;
    const attachment = current ? { ...current, status: "ready" as const, progress: 100 } : undefined;
    if (typingTimer.value !== null) {
      window.clearTimeout(typingTimer.value);
      typingTimer.value = null;
    }
    if (typingSent.value) {
      typingSent.value = false;
      onTypingChange$?.(false);
    }
    onSend$(value, attachment);
    text.value = "";
    attached.value = null;
    uploadPct.value = 0;
    uploadError.value = undefined;
    lastFile.value = null;
    emojiOpen.value = false;
    if (!onDraftChange$) {
      try {
        window.localStorage.removeItem(`${DRAFT_PREFIX}${props.roomId ?? props.roomName}`);
      } catch {
        /* storage unavailable */
      }
    }
    requestAnimationFrame(() => inputRef.value?.focus());
  });

  const insertText = $((insert: string) => {
    const el = inputRef.value;
    const start = el?.selectionStart ?? text.value.length;
    const end = el?.selectionEnd ?? text.value.length;
    const next = text.value.slice(0, start) + insert + text.value.slice(end);
    if (next.length > MAX_LENGTH) return;
    text.value = next;
    if (el) {
      el.value = next;
      requestAnimationFrame(() => {
        el.focus();
        const pos = Math.min(start + insert.length, next.length);
        el.setSelectionRange(pos, pos);
      });
    }
    persistDraft(next);
  });

  const toggleEmoji = $(() => {
    emojiOpen.value = !emojiOpen.value;
  });

  const openFilePicker = $(() => {
    emojiOpen.value = false;
    fileRef.value?.click();
  });

  const onEditorEscape = $(() => {
    if (emojiOpen.value) {
      emojiOpen.value = false;
      return;
    }
    if (editing) onCancelEdit$?.();
    else if (props.replyTo) onCancelReply$?.();
  });

  const onPickSticker = $((sticker: { glyph: string }) => {
    insertText(sticker.glyph);
  });

  const closeEmoji = $(() => {
    emojiOpen.value = false;
    inputRef.value?.focus();
  });

  const count = text.value.trim().length;
  const uploading = attached.value?.status === "pending";
  const failed = attached.value?.status === "failed";
  const readyAttachment = Boolean(attached.value && attached.value.status === "ready");
  const canSend =
    !uploading &&
    !failed &&
    count <= MAX_LENGTH &&
    (editing
      ? text.value.trim().length > 0 && text.value.trim() !== (props.editText ?? "").trim()
      : text.value.trim().length > 0 || readyAttachment);
  const nearLimit = count > MAX_LENGTH * 0.9;
  const hint = editing
    ? "Enter to save · Shift + Enter newline"
    : props.roomKind === "dm"
      ? "Enter to send · Shift + Enter newline"
      : "Enter to send · Shift + Enter newline";

  return (
    <div
      class={cx(
        "shrink-0 bg-transparent",
        props.compact
          ? "px-3 pb-2.5 pt-1"
          : "px-2.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1 sm:px-4 sm:pb-3 sm:pt-1.5",
      )}
    >
      <div class="relative w-full">
        <div
          data-composer-root
          class={cx(
            "relative rounded-[14px] border bg-[var(--surface-1)] shadow-[var(--shadow-1)] transition-all duration-150",
            dragging.value
              ? "border-[var(--accent)] ring-4 ring-[color-mix(in_srgb,var(--accent)_22%,transparent)]"
              : "border-[var(--border-strong)] focus-within:border-[var(--accent)] focus-within:ring-4 focus-within:ring-[color-mix(in_srgb,var(--accent)_20%,transparent)]",
          )}
          preventdefault:dragover
          preventdefault:drop
          onDragOver$={() => {
            if (!dragging.value) dragging.value = true;
          }}
          onDragLeave$={(e, el) => {
            if (!el.contains(e.relatedTarget as Node | null)) {
              dragging.value = false;
            }
          }}
          onDrop$={(e) => {
            dragging.value = false;
            const file = e.dataTransfer?.files?.[0];
            if (file) startUpload(file);
          }}
          onPaste$={(e) => {
            const files = e.clipboardData?.files;
            if (files && files.length > 0) {
              e.preventDefault();
              startUpload(files[0]!);
            }
          }}
        >
          {dragging.value && (
            <div class="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-[13px] bg-[color-mix(in_srgb,var(--surface-1)_82%,transparent)] text-[11.5px] font-semibold text-[var(--accent-text)]">
              Drop to attach a file
            </div>
          )}

          {editing ? (
            <ComposerEditContext original={props.editText ?? ""} onCancelEdit$={onCancelEdit$} />
          ) : (
            props.replyTo && (
              <ComposerReplyContext replyTo={props.replyTo} onCancelReply$={onCancelReply$} />
            )
          )}

          {attached.value && (
            <ComposerAttachmentChip
              attached={attached.value}
              progress={uploadPct.value}
              uploading={uploading}
              failed={failed}
              error={uploadError.value}
              onRemove$={removeAttachment}
              onRetry$={retryUpload}
            />
          )}

          <MarkdownEditor
            value={text.value}
            placeholder={placeholder}
            ariaLabel={editing ? "Edit message" : placeholder}
            maxLength={MAX_LENGTH}
            compact={props.compact}
            sendMode={sendMode}
            textareaRef={inputRef}
            customEmojis={props.customEmojis}
            onInput$={onEditorInput}
            onSubmit$={submit}
            onEscape$={onEditorEscape}
          />

          {/* Footer toolbar */}
          <ComposerToolbar
            compact={props.compact}
            emojiOpen={emojiOpen.value}
            hint={editing ? "Enter to save · Esc to cancel" : hint}
            nearLimit={nearLimit}
            count={count}
            maxLength={MAX_LENGTH}
            canSend={canSend}
            uploading={uploading}
            submitLabel={editing ? "Save changes" : "Send"}
            onAttach$={openFilePicker}
            onToggleEmoji$={toggleEmoji}
            onSubmit$={submit}
          />

          <input
            ref={fileRef}
            type="file"
            data-composer-file
            class="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange$={(_, el) => {
              const file = el.files?.[0];
              el.value = "";
              pickFile(file);
            }}
          />
        </div>

        {/* Emoji popover */}
        {emojiOpen.value && (
          <EmojiPicker
            autoFocus
            class="ui-pop-in absolute bottom-[calc(100%+8px)] left-0 z-40"
            customEmojis={props.customEmojis}
            onPick$={insertText}
            onPickSticker$={onPickSticker}
            onClose$={closeEmoji}
          />
        )}
      </div>
    </div>
  );
});
