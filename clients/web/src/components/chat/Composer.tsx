import { $, component$, createContextId, useContext, useSignal, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { createSendStrategy, type SendModeId } from "~/lib/send-strategy";
import { ComposerAttachmentChip, ComposerReplyContext } from "./workspace/composer/ComposerContext";
import { EmojiPicker } from "./workspace/composer/EmojiPicker";
import { ComposerToolbar } from "./workspace/composer/ComposerToolbar";
import {
  cx,
  formatBytes,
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

export interface ComposerProps {
  roomName: string;
  roomKind?: ChatRoomKind;
  replyTo?: ChatReplyRef | null;
  compact?: boolean;
  sendMode?: SendModeId;
  onCancelReply$?: QRL<() => void>;
  onSend$: QRL<(text: string, attachment?: ChatAttachment) => void>;
}

const MAX_LENGTH = 2000;
const DEMO_ATTACHMENT: ChatAttachment = {
  id: "att-demo-tokens",
  kind: "image",
  name: "design-tokens-v2.png",
  meta: "PNG · 1.4 MB · 1600×900",
};


export const Composer = component$<ComposerProps>((props) => {
  const { onSend$, onCancelReply$ } = props;
  const text = useSignal("");
  const dragging = useSignal(false);
  const emojiOpen = useSignal(false);
  const attached = useSignal<ChatAttachment | null>(null);
  const inputRef = useSignal<HTMLTextAreaElement>();
  const contextSendMode = useContext(SendModeContext, DEFAULT_SEND_MODE);
  const sendMode = props.sendMode ?? contextSendMode.value;

  const placeholder = props.roomKind === "dm" ? `Message ${props.roomName}` : `Message #${props.roomName}`;

  const submit = $(() => {
    const value = text.value.trim();
    const attachment = attached.value ?? undefined;
    if (!value && !attachment) return;
    onSend$(value, attachment);
    text.value = "";
    attached.value = null;
    emojiOpen.value = false;
    const el = inputRef.value;
    if (el) {
      el.value = "";
      el.style.height = "auto";
      el.focus();
    }
  });

  const insertEmoji = $((emoji: string) => {
    text.value = text.value + emoji;
    inputRef.value?.focus();
  });

  const attachDemo = $(() => {
    attached.value = DEMO_ATTACHMENT;
    emojiOpen.value = false;
    inputRef.value?.focus();
  });

  const toggleEmoji = $(() => {
    emojiOpen.value = !emojiOpen.value;
  });

  const removeAttachment = $(() => {
    attached.value = null;
  });

  const hint = createSendStrategy(sendMode).hint;

  const canSend = text.value.trim().length > 0 || !!attached.value;
  const count = text.value.length;
  const nearLimit = count > 1600;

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
            if (file) {
              const isImage = file.type.startsWith("image/");
              attached.value = {
                id: `att-${file.name}`,
                kind: isImage ? "image" : "file",
                name: file.name,
                meta: `${isImage ? "Image" : "File"} · ${formatBytes(file.size)}`,
              };
            } else {
              attached.value = DEMO_ATTACHMENT;
            }
          }}
        >
          {dragging.value && (
            <div class="pointer-events-none absolute inset-0 z-20 flex items-center justify-center gap-2 rounded-[16px] border border-dashed border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent-soft)_82%,var(--surface-1))]">
              <Icon name="paperclip" size={15} class="text-[var(--accent-text)]" />
              <span class="text-[12px] font-medium text-[var(--accent-text)]">Drop to attach</span>
            </div>
          )}

          {/* Reply context */}
          {props.replyTo && <ComposerReplyContext replyTo={props.replyTo} onCancelReply$={onCancelReply$} />}

          {/* Pending attachment chip */}
          {attached.value && <ComposerAttachmentChip attachment={attached.value} onRemove$={removeAttachment} />}

          <textarea
            ref={inputRef}
            rows={1}
            maxLength={MAX_LENGTH}
            value={text.value}
            placeholder={placeholder}
            aria-label={placeholder}
            onInput$={(_, el) => {
              text.value = el.value;
              el.style.height = "auto";
              el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
            }}
            onKeyDown$={(e) => {
              if (
                createSendStrategy(sendMode).shouldSend({
                  key: e.key,
                  shiftKey: e.shiftKey,
                  ctrlKey: e.ctrlKey,
                  metaKey: e.metaKey,
                  altKey: e.altKey,
                  isComposing: e.isComposing,
                })
              ) {
                e.preventDefault();
                submit();
              }
              if (e.key === "Escape" && props.replyTo) {
                onCancelReply$?.();
              }
            }}
            class="block max-h-[150px] min-h-[38px] w-full resize-none bg-transparent px-3.5 pb-0.5 pt-2.5 text-[13.5px] leading-[1.55] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none"
          />

          {/* Footer toolbar */}
          <ComposerToolbar
            compact={props.compact}
            emojiOpen={emojiOpen.value}
            hint={hint}
            nearLimit={nearLimit}
            count={count}
            maxLength={MAX_LENGTH}
            canSend={canSend}
            onAttach$={attachDemo}
            onToggleEmoji$={toggleEmoji}
            onSubmit$={submit}
          />
        </div>

        {/* Emoji popover */}
        {emojiOpen.value && <EmojiPicker onPick$={insertEmoji} />}
      </div>
    </div>
  );
});
