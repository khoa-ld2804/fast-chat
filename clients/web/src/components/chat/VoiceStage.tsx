import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { focusRing } from "~/components/ui/cx";
import { cx, type ChatAttachment, type ChatMessage, type ChatUser, type ChatVoiceParticipant } from "./primitives";
import { VoiceChatRail } from "./workspace/voice/VoiceChatRail";
import { VoiceParticipantTile } from "./workspace/voice/VoiceParticipantTile";

export interface VoiceStageProps {
  roomName: string;
  participants: ChatVoiceParticipant[];
  currentUserId: string;
  messages: ChatMessage[];
  users: Record<string, ChatUser>;
  micMuted: boolean;
  deafened: boolean;
  onToggleMic$: QRL<() => void>;
  onToggleDeafen$: QRL<() => void>;
  onLeave$: QRL<() => void>;
  onInvite$: QRL<() => void>;
  onSendChat$: QRL<(text: string, attachment?: ChatAttachment) => void>;
}

export const VoiceStage = component$<VoiceStageProps>((props) => {
  const { onToggleMic$, onToggleDeafen$, onLeave$, onInvite$, onSendChat$ } = props;
  // Deterministic speaking highlight: first live remote participant, else self when unmuted.
  const liveParticipants = props.participants.filter(
    (p) => !(p.user.id === props.currentUserId ? props.micMuted : p.muted),
  );
  const speakerId =
    (liveParticipants.find((p) => p.user.id !== props.currentUserId) ?? liveParticipants[0])?.user.id ?? null;

  const count = props.participants.length;
  const gridClass =
    count <= 1
      ? "grid-cols-1 max-w-[520px]"
      : count <= 4
        ? "grid-cols-2 max-w-[900px] max-md:grid-cols-1"
        : "grid-cols-2 lg:grid-cols-3 max-w-[1080px]";

  const dockButton = `inline-flex size-10 shrink-0 items-center justify-center rounded-full transition-colors duration-150 ${focusRing}`;

  return (
    <div class="flex min-h-0 min-w-0 flex-1 bg-[var(--surface-0)] max-md:flex-col max-md:overflow-y-auto max-md:[scrollbar-width:thin]">
      {/* Stage */}
      <section aria-label={`Voice call in ${props.roomName}`} class="flex min-h-0 min-w-0 flex-1 flex-col max-md:flex-none">
        <header class="flex h-[var(--header-h)] shrink-0 items-center gap-4 border-b border-[var(--border-subtle)] px-8 max-md:gap-3 max-md:px-4">
          <div class="flex min-w-0 flex-1 items-baseline gap-3 max-md:gap-2">
            <div class="min-w-0 shrink">
              <span class="block text-[11px] leading-none font-medium text-[var(--text-secondary)]">
                Voice room
              </span>
              <h1 class="m-0 mt-1.5 flex items-baseline gap-2 font-display text-[27px] font-bold leading-none tracking-[-0.04em] text-[var(--text-primary)] max-md:mt-1 max-md:text-[21px]">
                <span class="truncate">{props.roomName}</span>
              </h1>
            </div>
            <span class="hidden h-4 w-px shrink-0 translate-y-px bg-[var(--border-strong)] lg:block" aria-hidden="true" />
            <span class="hidden min-w-0 items-center gap-1.5 text-[12px] text-[var(--text-secondary)] lg:flex">
              <span class="size-1.5 rounded-full bg-[var(--success)]" aria-hidden="true" />
              Live, {count} {count === 1 ? "person" : "people"}
            </span>
          </div>

          <span class="hidden items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-secondary)] lg:inline-flex">
            <Icon name="lock" size={11} />
            Encrypted
          </span>
          <button
            type="button"
            title="Invite people"
            onClick$={() => onInvite$()}
            class={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-[12px] font-semibold text-[var(--text-on-accent)] transition-colors duration-150 hover:bg-[var(--accent-hover)] max-md:h-10 max-md:px-4 ${focusRing}`}
          >
            <Icon name="user-plus" size={13} />
            Invite
          </button>
        </header>

        <div class="relative flex min-h-0 flex-1 flex-col max-md:flex-none">
          <div class="flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-6 pb-28 pt-7 [scrollbar-width:thin] max-md:flex-none max-md:overflow-visible max-md:px-4 max-md:pb-24 max-md:pt-5">
            <div class={cx("grid w-full gap-4", gridClass)}>
              {props.participants.map((p) => {
                const isSelf = p.user.id === props.currentUserId;
                const muted = isSelf ? props.micMuted : !!p.muted;
                const speaking = !muted && speakerId === p.user.id;
                return (
                  <VoiceParticipantTile
                    key={p.user.id}
                    participant={p}
                    isSelf={isSelf}
                    muted={muted}
                    speaking={speaking}
                  />
                );
              })}
            </div>
          </div>

          {/* Control dock */}
          <div class="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center pb-6 max-md:px-3 max-md:pb-4">
            <div class="pointer-events-auto flex items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface-1)] p-2 shadow-[var(--shadow-2)] max-md:gap-1 max-md:p-1.5">
              <button
                type="button"
                title={props.micMuted ? "Unmute microphone" : "Mute microphone"}
                aria-label={props.micMuted ? "Unmute microphone" : "Mute microphone"}
                aria-pressed={props.micMuted}
                onClick$={() => onToggleMic$()}
                class={cx(
                  dockButton,
                  props.micMuted
                    ? "bg-[var(--accent-soft)] text-[var(--accent-text)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
                )}
              >
                <Icon name={props.micMuted ? "mic-off" : "mic"} size={16} />
              </button>

              <button
                type="button"
                title={props.deafened ? "Undeafen" : "Deafen"}
                aria-label={props.deafened ? "Undeafen" : "Deafen"}
                aria-pressed={props.deafened}
                onClick$={() => onToggleDeafen$()}
                class={cx(
                  dockButton,
                  "relative",
                  props.deafened
                    ? "bg-[var(--accent-soft)] text-[var(--accent-text)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
                )}
              >
                <Icon name="headphones" size={16} />
                {props.deafened && (
                  <span
                    class="pointer-events-none absolute left-1/2 top-1/2 h-[1.5px] w-[17px] -translate-x-1/2 -translate-y-1/2 rotate-[-45deg] rounded-full bg-[var(--accent)]"
                    aria-hidden="true"
                  />
                )}
              </button>

              <button
                type="button"
                title="Share screen"
                aria-label="Share screen"
                class={cx(
                  dockButton,
                  "text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
                )}
              >
                <Icon name="monitor" size={16} />
              </button>

              <span class="mx-1 h-6 w-px bg-[var(--border-subtle)]" aria-hidden="true" />

              <button
                type="button"
                title="Leave call"
                onClick$={() => onLeave$()}
                class={`inline-flex h-10 shrink-0 items-center gap-2 rounded-full border border-[var(--danger)] bg-[var(--surface-0)] pl-3.5 pr-4 text-[12px] font-semibold text-[var(--danger)] transition-colors duration-150 hover:bg-[var(--danger-soft)] ${focusRing}`}
              >
                <Icon name="phone" size={15} class="rotate-[135deg]" />
                Leave
              </button>
            </div>
          </div>
        </div>
      </section>

      <VoiceChatRail
        roomName={props.roomName}
        messages={props.messages}
        users={props.users}
        onSendChat$={onSendChat$}
      />
    </div>
  );
});
