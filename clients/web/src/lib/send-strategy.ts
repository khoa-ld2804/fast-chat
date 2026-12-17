/* Product-safe composer send strategy factory.
 * No preview/persistence imports: preview builds swap `useSendMode` through
 * `~/preview-settings`, production defaults to the Enter strategy.
 */

export type SendModeId = "enter" | "editor";

export interface SendKeyInput {
  key: string;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  isComposing?: boolean;
}

export interface SendStrategy {
  readonly mode: SendModeId;
  /** Helper copy shown under/inside the composer. */
  readonly hint: string;
  /** Short key label, e.g. for tooltips and keycaps. */
  readonly shortcutLabel: string;
  /** True when this keydown should submit the composer instead of adding a line. */
  shouldSend(input: SendKeyInput): boolean;
  /** True when the shortcut's modifier keys must be held (used for hints). */
  readonly usesModifier: boolean;
}

const ENTER_STRATEGY: SendStrategy = {
  mode: "enter",
  hint: "Enter to send · Shift+Enter new line",
  shortcutLabel: "Enter",
  usesModifier: false,
  shouldSend(input) {
    return input.key === "Enter" && input.shiftKey !== true && input.isComposing !== true;
  },
};

const EDITOR_STRATEGY: SendStrategy = {
  mode: "editor",
  hint: "Ctrl/⌘+Enter to send · Enter new line",
  shortcutLabel: "Ctrl/⌘+Enter",
  usesModifier: true,
  shouldSend(input) {
    return (
      input.key === "Enter" &&
      (input.ctrlKey === true || input.metaKey === true) &&
      input.isComposing !== true
    );
  },
};

export const SEND_STRATEGIES: Record<SendModeId, SendStrategy> = {
  enter: ENTER_STRATEGY,
  editor: EDITOR_STRATEGY,
};

/** Pick the send-key strategy for a stored send mode (`enter` default). */
export function createSendStrategy(mode: SendModeId): SendStrategy {
  return SEND_STRATEGIES[mode] ?? ENTER_STRATEGY;
}
