/* Room title block inside the scroll header: eyebrow, name, topic, pinned jump. */
import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx, focusRing } from "~/components/ui/cx";
import type { ChatRoomKind } from "../../../primitives";
import type { MessageRowView } from "./types";

export interface RoomHeaderContentProps {
  eyebrow: string;
  roomName: string;
  roomKind: ChatRoomKind;
  icon: string;
  topic?: string;
  pinnedRow?: MessageRowView;
  onJumpToPinned$: QRL<() => void>;
}

export const RoomHeaderContent = component$<RoomHeaderContentProps>((props) => (
  <>
    <span class="text-[11px] leading-none font-medium text-[var(--text-secondary)]">
      {props.eyebrow}
    </span>
    <h2 class="mt-1.5 flex items-baseline gap-2 font-display text-[21px] font-bold leading-[1.05] tracking-[-0.035em] text-[var(--text-primary)] sm:text-[26px]">
      {props.roomKind !== "dm" && (
        <span
          class="font-semibold text-[var(--accent)]"
          aria-hidden="true"
        >
          {props.icon === "hash" ? "#" : ""}
        </span>
      )}
      <span class="min-w-0 truncate">{props.roomName}</span>
    </h2>
    <p class="mt-1 max-w-[72ch] text-[12.5px] leading-[1.5] text-[var(--text-secondary)]">
      {props.topic ??
        (props.roomKind === "dm"
          ? `The beginning of your correspondence with ${props.roomName}.`
          : `The beginning of ${props.roomName}.`)}
    </p>
    {props.pinnedRow && (
      <button
        type="button"
        data-pinned-banner
        onClick$={props.onJumpToPinned$}
        title="Jump to pinned message"
        class={cx(
          "mt-2 flex w-full max-w-[520px] items-center gap-2 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-1)] px-2.5 py-1.5 text-left text-[11px] text-[var(--text-secondary)] transition-colors duration-150 hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]",
          focusRing,
        )}
      >
        <Icon name="pin" size={12} class="shrink-0 text-[var(--accent-text)]" />
        <span class="shrink-0 font-semibold text-[var(--accent-text)]">Pinned</span>
        <span class="min-w-0 flex-1 truncate">
          {props.pinnedRow.message.text.replace(/[*_`~#>]/g, "").slice(0, 120) || "Pinned message"}
        </span>
      </button>
    )}
  </>
));
