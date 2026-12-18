import { $, component$, type QRL } from "@qwik.dev/core";
import type { CustomEmojiDef } from "~/core/markdown";
import { EmojiPicker, type StickerDef } from "../composer/EmojiPicker";

export interface ReactionPickerProps {
  messageId: string;
  top: number;
  left: number;
  mineEmojis: string[];
  onReact$: QRL<(messageId: string, emoji: string) => void>;
  onClose$?: QRL<() => void>;
  customEmojis?: readonly CustomEmojiDef[];
}

/** Reaction picker: keyboard-searchable shared emoji/sticker/custom picker. */
const ReactionPicker = component$<ReactionPickerProps>((props) => {
  const { onReact$, messageId } = props;
  const handlePick = $((insert: string) => {
    onReact$(messageId, insert);
  });
  const handleSticker = $((sticker: StickerDef) => {
    onReact$(messageId, sticker.glyph);
  });
  return (
    <div
      data-reaction-picker
      role="dialog"
      aria-label="Add a reaction"
      class="fixed z-[70] w-[304px] max-w-[calc(100vw-1rem)]"
      style={{
        top: `${Math.max(8, props.top)}px`,
        left: `${props.left}px`,
      }}
    >
      <EmojiPicker
        compact
        autoFocus
        initialTab="emoji"
        customEmojis={props.customEmojis}
        class="ui-pop-in shadow-[var(--shadow-2)]"
        onPick$={handlePick}
        onPickSticker$={handleSticker}
        onClose$={props.onClose$}
      />
      {props.mineEmojis.length > 0 && (
        <div class="mt-1 flex flex-wrap items-center gap-1 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-1)] px-2 py-1 text-[10px] text-[var(--text-tertiary)]">
          <span>Your reactions:</span>
          {props.mineEmojis.map((emoji) => (
            <span key={emoji} class="text-[12px] leading-none" aria-hidden="true">
              {emoji}
            </span>
          ))}
        </div>
      )}
    </div>
  );
});

export { ReactionPicker };
