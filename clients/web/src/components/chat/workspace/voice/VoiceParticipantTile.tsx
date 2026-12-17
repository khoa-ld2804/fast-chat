import { component$ } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Avatar, cx, type ChatVoiceParticipant } from "../../primitives";

export interface VoiceParticipantTileProps {
  participant: ChatVoiceParticipant;
  isSelf: boolean;
  muted: boolean;
  speaking: boolean;
}

export const VoiceParticipantTile = component$<VoiceParticipantTileProps>((props) => {
  const p = props.participant;
  const { isSelf, muted, speaking } = props;

  return (
    <div
      class={cx(
        "relative flex aspect-video min-h-[176px] w-full flex-col items-center justify-center overflow-hidden rounded-[var(--radius-2xl)] border p-5 text-center transition-colors duration-150",
        speaking
          ? "border-[var(--accent)] bg-[var(--accent-soft)]"
          : "border-[var(--border-subtle)] bg-[var(--surface-1)]",
      )}
    >
      <Avatar name={p.user.name} tone={p.user.tone} size={60} presenceRing="ring-[var(--surface-1)]" />
      <div class="mt-3 flex max-w-full items-baseline gap-2">
        <span class="truncate font-display text-[21px] font-semibold leading-none tracking-[-0.03em] text-[var(--text-primary)]">
          {p.user.name}
        </span>
        {isSelf && (
          <span class="shrink-0 rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] leading-none font-medium text-[var(--accent-text)]">
            you
          </span>
        )}
      </div>
      {p.user.role && (
        <div class="mt-1.5 max-w-full truncate text-[11.5px] text-[var(--text-secondary)]">
          {p.user.role}
        </div>
      )}

      {speaking && (
        <span class="absolute left-4 top-4 inline-flex items-center gap-1.5 rounded-full border border-[var(--accent-border)] bg-[var(--surface-1)] px-2 py-1 text-[11px] leading-none font-medium text-[var(--accent-text)]">
          <span class="flex items-end gap-[2px]" aria-hidden="true">
            <span class="h-1.5 w-[2px] animate-pulse rounded-full bg-[var(--accent)]" />
            <span class="h-2.5 w-[2px] animate-pulse rounded-full bg-[var(--accent)] [animation-delay:150ms]" />
            <span class="h-2 w-[2px] animate-pulse rounded-full bg-[var(--accent)] [animation-delay:300ms]" />
          </span>
          Speaking
        </span>
      )}

      <span
        class={cx(
          "absolute bottom-4 left-4 inline-flex items-center gap-1.5 text-[11px] font-medium",
          muted ? "text-[var(--text-secondary)]" : "text-[var(--accent-text)]",
        )}
        title={muted ? "Microphone muted" : "Microphone live"}
      >
        <Icon name={muted ? "mic-off" : "mic"} size={12} />
        {muted ? "Muted" : "Live"}
      </span>
    </div>
  );
});
