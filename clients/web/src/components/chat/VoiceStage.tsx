import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Composer } from "./Composer";
import { AttachmentCard } from "./MessageList";
import {
  Avatar,
  RichText,
  cx,
  type ChatAttachment,
  type ChatMessage,
  type ChatUser,
  type ChatVoiceParticipant,
} from "./primitives";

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

  const dockButton =
    "inline-flex size-10 shrink-0 items-center justify-center rounded-full transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]";

  return (
    <div class="flex min-h-0 min-w-0 flex-1 bg-[var(--surface-0)] max-md:flex-col max-md:overflow-y-auto max-md:[scrollbar-width:thin]">
      {/* Stage */}
      <section aria-label={`Voice call in ${props.roomName}`} class="flex min-h-0 min-w-0 flex-1 flex-col max-md:flex-none">
        <header
          class="flex h-[var(--header-h)] shrink-0 items-center gap-4 border-b border-[var(--border-subtle)] px-8 max-md:gap-3 max-md:px-4"
          style={{
            backgroundImage:
              "linear-gradient(140deg, color-mix(in oklab, var(--accent-soft) 58%, var(--surface-0)) 0%, var(--surface-0) 76%)",
          }}
        >
          <div class="flex min-w-0 flex-1 items-baseline gap-3 max-md:gap-2">
            <div class="min-w-0 shrink">
              <span class="block font-mono text-[9px] font-semibold uppercase leading-none tracking-[0.2em] text-[var(--accent-text)]">
                Voice room
              </span>
              <h1 class="m-0 mt-1.5 flex items-baseline gap-2 font-display text-[27px] font-bold leading-none tracking-[-0.04em] text-[var(--text-primary)] max-md:mt-1 max-md:text-[21px]">
                <span class="truncate">{props.roomName}</span>
              </h1>
            </div>
            <span class="hidden h-4 w-px shrink-0 translate-y-px bg-[var(--border-strong)] lg:block" aria-hidden="true" />
            <span class="hidden min-w-0 items-center gap-2 text-[12px] text-[var(--text-secondary)] lg:flex">
              <span class="size-1.5 rounded-full bg-[var(--success)]" aria-hidden="true" />
              Live · {count} {count === 1 ? "person" : "people"}
            </span>
          </div>

          <span class="hidden items-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.14em] text-[var(--text-secondary)] lg:inline-flex">
            <Icon name="lock" size={11} />
            Encrypted
          </span>
          <button
            type="button"
            title="Invite people"
            onClick$={() => onInvite$()}
            class="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 text-[12px] font-semibold text-[var(--text-on-accent)] shadow-[0_4px_14px_-4px_color-mix(in_srgb,var(--accent)_70%,transparent)] transition-colors duration-150 hover:bg-[var(--accent-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] max-md:h-10 max-md:px-3.5"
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
                  <div
                    key={p.user.id}
                    class={cx(
                      "relative flex aspect-video min-h-[176px] w-full flex-col items-center justify-center overflow-hidden rounded-[var(--radius-lg)] border p-5 text-center shadow-[var(--shadow-1)] transition-all duration-200",
                      speaking
                        ? "border-[var(--accent-border)] shadow-[0_0_0_3px_var(--accent-soft),var(--shadow-2)]"
                        : "border-[var(--border-subtle)]",
                    )}
                    style={{
                      background: speaking
                        ? "linear-gradient(160deg, color-mix(in oklab, var(--accent-soft) 68%, var(--surface-1)) 0%, var(--surface-1) 72%)"
                        : "linear-gradient(160deg, var(--surface-1) 0%, color-mix(in oklab, var(--surface-0) 64%, var(--surface-1)) 100%)",
                    }}
                  >
                    <Avatar name={p.user.name} tone={p.user.tone} size={60} presenceRing="ring-[var(--surface-1)]" />
                    <div class="mt-3 flex max-w-full items-baseline gap-2">
                      <span class="truncate font-display text-[21px] font-semibold leading-none tracking-[-0.03em] text-[var(--text-primary)]">
                        {p.user.name}
                      </span>
                      {isSelf && (
                        <span class="shrink-0 rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[8.5px] font-semibold uppercase leading-none tracking-[0.12em] text-[var(--accent-text)]">
                          you
                        </span>
                      )}
                    </div>
                    {p.user.role && (
                      <div class="mt-1.5 max-w-full truncate font-mono text-[9px] uppercase tracking-[0.14em] text-[var(--text-secondary)]">
                        {p.user.role}
                      </div>
                    )}

                    {speaking && (
                      <span class="absolute left-4 top-4 inline-flex items-center gap-1.5 rounded-full border border-[var(--accent-border)] bg-[var(--surface-1)] px-2 py-1 font-mono text-[8px] font-semibold uppercase tracking-[0.14em] text-[var(--accent-text)] shadow-[var(--shadow-1)]">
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
                        "absolute bottom-4 left-4 inline-flex items-center gap-1.5 font-mono text-[8.5px] font-medium uppercase tracking-[0.14em]",
                        muted ? "text-[var(--text-secondary)]" : "text-[var(--accent-text)]",
                      )}
                      title={muted ? "Microphone muted" : "Microphone live"}
                    >
                      <Icon name={muted ? "mic-off" : "mic"} size={12} />
                      {muted ? "Muted" : "Live"}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Control dock */}
          <div class="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center pb-6 max-md:px-3 max-md:pb-4">
            <div class="pointer-events-auto flex items-center gap-1.5 rounded-full border border-[var(--border-strong)] bg-[var(--surface-1)] p-2 shadow-[var(--shadow-2)] max-md:gap-1 max-md:p-1.5">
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
                class="inline-flex h-10 shrink-0 items-center gap-2 rounded-full border border-[var(--danger)] bg-[var(--surface-0)] pl-3.5 pr-4 text-[12px] font-semibold text-[var(--danger)] transition-colors duration-150 hover:bg-[var(--danger-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
              >
                <Icon name="phone" size={15} class="rotate-[135deg]" />
                Leave
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* In-call chat rail */}
      <aside
        aria-label="In-call chat"
        class="hidden w-[324px] shrink-0 flex-col border-l border-[var(--border-subtle)] bg-[var(--surface-1)] xl:flex max-md:flex max-md:w-full max-md:shrink-0 max-md:border-l-0 max-md:border-t max-md:border-[var(--border-subtle)] max-md:pb-[env(safe-area-inset-bottom)]"
      >
        <header
          class="flex h-[var(--header-h)] shrink-0 items-center border-b border-[var(--border-subtle)] px-5 max-md:px-4"
          style={{
            backgroundImage:
              "linear-gradient(140deg, color-mix(in oklab, var(--accent-soft) 62%, var(--surface-1)) 0%, var(--surface-1) 78%)",
          }}
        >
          <div class="min-w-0 flex-1">
            <span class="block font-mono text-[9px] font-semibold uppercase tracking-[0.18em] text-[var(--accent-text)]">
              Side conversation
            </span>
            <h2 class="m-0 mt-0.5 flex min-w-0 items-baseline gap-2 font-display text-[22px] font-bold leading-none tracking-[-0.035em] text-[var(--text-primary)] max-md:text-[19px]">
              <span class="shrink-0">In-call chat</span>
              <span class="min-w-0 truncate font-mono text-[9px] font-medium tracking-[0.1em] text-[var(--text-secondary)]">
                #{props.roomName}
              </span>
            </h2>
          </div>
        </header>

        <div class="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto px-4 py-4 [scrollbar-width:thin] max-md:block max-md:max-h-[46dvh] max-md:flex-none max-md:overflow-y-auto max-md:px-3.5 max-md:py-3.5">
          <div class="space-y-4">
            {props.messages.length === 0 && (
              <div class="flex flex-col items-center gap-2 rounded-[var(--radius-lg)] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-4 py-5 text-center">
                <Icon name="message-square" size={16} class="text-[var(--accent-text)]" />
                <p class="m-0 font-display text-[16px] font-semibold leading-snug tracking-[-0.02em] text-[var(--text-primary)]">
                  Notes shared here stay with the call. Say hello.
                </p>
              </div>
            )}
            {props.messages.map((m) => {
              const author = props.users[m.authorId];
              return (
                <div key={m.id} class="flex gap-2.5">
                  <Avatar name={author?.name ?? "Unknown"} tone={author?.tone} size={24} class="mt-0.5" />
                  <div class="min-w-0 flex-1">
                    <div class="flex flex-wrap items-baseline gap-x-2">
                      <span class="text-[12px] font-semibold leading-tight text-[var(--text-primary)]">
                        {author?.name ?? "Unknown member"}
                      </span>
                      <span class="font-mono text-[9px] tabular-nums text-[var(--text-secondary)]">{m.time}</span>
                    </div>
                    <p class="m-0 mt-1 whitespace-pre-wrap break-words text-[12.5px] leading-[1.6] text-[var(--text-primary)]">
                      <RichText text={m.text} />
                    </p>
                    {m.attachments && m.attachments.length > 0 && (
                      <div class="mt-2 flex flex-col items-start gap-1.5">
                        {m.attachments.map((a) => (
                          <AttachmentCard key={a.id} attachment={a} />
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <Composer compact roomName={props.roomName} roomKind="voice" onSend$={onSendChat$} />
      </aside>
    </div>
  );
});
