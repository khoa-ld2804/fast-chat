import { $, component$, useSignal, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { useSendMode } from "~/preview-settings";
import { createSendStrategy } from "~/lib/send-strategy";
import {
  EMOJI,
  cx,
  formatBytes,
  type ChatAttachment,
  type ChatReplyRef,
  type ChatRoomKind,
} from "./primitives";

export interface ComposerProps {
  roomName: string;
  roomKind?: ChatRoomKind;
  replyTo?: ChatReplyRef | null;
  compact?: boolean;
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
  const sendMode = useSendMode();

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
          {props.replyTo && (
            <div class="flex items-center gap-2 border-b border-[var(--border-subtle)] px-3 py-1.5 text-[11.5px] text-[var(--text-tertiary)] sm:px-4 sm:py-2">
              <Icon name="reply" size={12} class="shrink-0" />
              <span class="shrink-0">
                Replying to <span class="font-medium text-[var(--text-secondary)]">{props.replyTo.author}</span>
              </span>
              <span class="min-w-0 flex-1 truncate">{props.replyTo.text}</span>
              <button
                type="button"
                title="Cancel reply"
                aria-label="Cancel reply"
                onClick$={() => onCancelReply$?.()}
                class="inline-flex size-8 shrink-0 items-center justify-center rounded-[6px] text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] sm:size-5 sm:rounded-[4px]"
              >
                <Icon name="x" size={12} />
              </button>
            </div>
          )}

          {/* Pending attachment chip */}
          {attached.value && (
            <div class="flex items-center gap-2 px-3 pt-2 sm:px-4 sm:pt-2.5">
              <span class="inline-flex h-9 max-w-full items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-2)] pl-2 pr-0.5 text-[11.5px] text-[var(--text-secondary)] sm:h-7 sm:max-w-[300px] sm:pr-1">
                <Icon
                  name={attached.value.kind === "image" ? "image" : "file-text"}
                  size={13}
                  class="shrink-0 text-[var(--text-tertiary)]"
                />
                <span class="truncate font-medium text-[var(--text-primary)]">{attached.value.name}</span>
                <span class="hidden shrink-0 font-mono text-[10px] text-[var(--text-tertiary)] sm:inline">
                  {attached.value.meta}
                </span>
                <button
                  type="button"
                  title="Remove attachment"
                  aria-label="Remove attachment"
                  onClick$={() => (attached.value = null)}
                  class="inline-flex size-8 shrink-0 items-center justify-center rounded-[4px] text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-1)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] sm:size-5"
                >
                  <Icon name="x" size={11} />
                </button>
              </span>
            </div>
          )}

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
                createSendStrategy(sendMode.value).shouldSend({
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
          <div class="flex items-center gap-0.5 px-2 pb-1.5 pt-0">
            <button
              type="button"
              title="Attach a file"
              aria-label="Attach a file"
              onClick$={() => {
                attached.value = DEMO_ATTACHMENT;
                emojiOpen.value = false;
                inputRef.value?.focus();
              }}
              class="inline-flex size-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] sm:size-7"
            >
              <Icon name="paperclip" size={15} />
            </button>
            <button
              type="button"
              title="Add emoji"
              aria-label="Add emoji"
              aria-expanded={emojiOpen.value}
              onClick$={() => (emojiOpen.value = !emojiOpen.value)}
              class={cx(
                "inline-flex size-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] sm:size-7",
                emojiOpen.value
                  ? "bg-[var(--surface-2)] text-[var(--accent-text)]"
                  : "text-[var(--text-tertiary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
              )}
            >
              <Icon name="smile" size={15} />
            </button>
            {!props.compact && (
              <span class="ml-2 hidden font-mono text-[9.5px] uppercase tracking-[0.1em] text-[var(--text-tertiary)] md:block">
                {createSendStrategy(sendMode.value).hint}
              </span>
            )}

            <span class="flex-1" />

            {nearLimit && (
              <span
                class={cx(
                  "mr-1.5 font-mono text-[10px] tabular-nums",
                  count > MAX_LENGTH - 100 ? "text-[var(--danger)]" : "text-[var(--text-tertiary)]",
                )}
              >
                {count}/{MAX_LENGTH}
              </span>
            )}

            <button
              type="button"
              title="Send message"
              aria-label="Send message"
              disabled={!canSend}
              onClick$={() => submit()}
              class={cx(
                "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-[10px] px-3 text-[12px] font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] sm:h-7 sm:rounded-[8px] sm:px-2.5 sm:text-[11.5px]",
                canSend
                  ? "bg-[var(--accent)] text-[var(--text-on-accent)] hover:bg-[var(--accent-hover)]"
                  : "cursor-not-allowed bg-[var(--surface-2)] text-[var(--text-tertiary)]",
              )}
            >
              <span>Send</span>
              <Icon name="send" size={12} />
            </button>
          </div>
        </div>

        {/* Emoji popover */}
        {emojiOpen.value && (
          <div role="dialog" aria-label="Insert emoji" class="ui-pop-in absolute bottom-[calc(100%+8px)] left-0 z-40 w-[272px] max-w-full rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface-1)] p-2 shadow-[var(--shadow-2)]">
            <div class="flex items-center justify-between gap-2 px-1.5 pb-1.5">
              <span class="font-mono text-[9px] uppercase tracking-[0.16em] text-[var(--text-tertiary)]">
                Frequently used
              </span>
              <span class="font-mono text-[9px] text-[var(--text-tertiary)]">click multiple</span>
            </div>
            <div class="grid grid-cols-8 gap-1">
              {EMOJI.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  aria-label={`Insert ${emoji}`}
                  onClick$={() => {
                    text.value = text.value + emoji;
                    inputRef.value?.focus();
                  }}
                  class="inline-flex size-7 items-center justify-center rounded-[var(--radius-sm)] text-[15px] leading-none transition-colors duration-150 hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                >
                  {emoji}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
});
