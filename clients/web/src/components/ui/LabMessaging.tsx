import { $, component$, useSignal } from "@qwik.dev/core";
import { Attachment } from "./Attachment";
import { Divider } from "./Divider";
import { MessageBubble, type BubbleReaction } from "./MessageBubble";
import { LabSection, Specimen } from "./LabShell";

interface Person {
  id?: string;
  name: string;
  color?: string;
  presence?: string;
}

const FALLBACK_PEOPLE: Person[] = [
  { name: "Mina Park", presence: "online" },
  { name: "Jonas Weber", presence: "online" },
  { name: "Priya Nair", presence: "away" },
  { name: "Tomás Silva", presence: "busy" },
];

function presenceOf(value: string | undefined): "online" | "away" | "busy" | "offline" | undefined {
  if (value === "online" || value === "away" || value === "busy" || value === "offline") return value;
  if (value === "idle") return "away";
  if (value === "dnd") return "busy";
  return undefined;
}

const CANVAS = "rounded-[var(--radius-2xl)] bg-[var(--surface-0)] p-3 sm:p-5";

export interface LabMessagingProps {
  currentUser: Person;
  users: Person[];
}

/** 05 — Message bubbles, attachments and send states, composed with fixture people. */
export const LabMessaging = component$<LabMessagingProps>((props) => {
  const others = props.users.filter((user) => user.id !== props.currentUser.id);
  const directory: Person[] = others.length > 0 ? others : props.users;
  const people: Person[] = directory.length > 0 ? directory : FALLBACK_PEOPLE;
  const author = (index: number): Person => people[index % people.length]!;
  const me: Person = props.currentUser;

  const reactions = useSignal<BubbleReaction[]>([
    { emoji: "👍", count: 3, mine: true },
    { emoji: "🎉", count: 1, mine: false },
    { emoji: "👀", count: 2, mine: false },
  ]);
  const voicePlaying = useSignal(false);
  const lastAction = useSignal("");

  const toggleReaction = $((index: number) => {
    const target = reactions.value[index];
    if (!target) return;
    const mine = !target.mine;
    reactions.value = reactions.value.map((reaction, i) =>
      i === index
        ? { ...reaction, mine, count: Math.max(1, reaction.count + (mine ? 1 : -1)) }
        : reaction,
    );
    lastAction.value = `${target.emoji} reaction ${mine ? "added" : "removed"}`;
  });

  const mina = author(0);
  const jonas = author(1);
  const priya = author(2);

  return (
    <LabSection
      id="messaging"
      index="05"
      title="Messaging"
      intro="Bubbles keep chat density without shouting: other messages sit on the bubble surface against the room canvas, own messages carry the accent, and secondary details stay muted until needed."
    >
      <Specimen
        label="bubble.thread"
        caption="Own, other and grouped messages with reply quote, edited mark, pin, reactions, thread summary and a deleted tombstone."
      >
        <div class={CANVAS}>
          <div class="flex flex-col gap-4">
            <Divider label="Today" />

            <MessageBubble
              author={jonas.name}
              authorColor={jonas.color}
              presence={presenceOf(jonas.presence)}
              time="10:24"
              pinned
              replyTo={{
                author: mina.name,
                text: "Can we keep the composer to one row of controls?",
              }}
              text="Agreed. Attachments, emoji and mentions move into a single toolbar; everything else stays behind the plus."
              edited
              onReply$={() => {
                lastAction.value = "reply requested";
              }}
            />

            <MessageBubble
              author={jonas.name}
              authorColor={jonas.color}
              time="10:25"
              compact
              text="Draft is in #release-0-9 if anyone wants to poke holes."
              reactions={reactions.value}
              onReaction$={toggleReaction}
            />

            <MessageBubble
              author={me.name}
              authorColor={me.color}
              own
              time="10:31"
              text="Looks right. I'll wire the tokens tonight and post screenshots in the morning."
              thread={{ count: 3, lastAt: "10:42", unread: true }}
              onThread$={() => {
                lastAction.value = "thread opened";
              }}
            />

            <MessageBubble
              author={priya.name}
              authorColor={priya.color}
              presence={presenceOf(priya.presence)}
              time="10:36"
              deleted
            />
          </div>
        </div>
      </Specimen>

      <Specimen
        label="bubble.media"
        caption="Attachments live inside the bubble below the text. File cards download, image cards open, voice notes toggle play."
      >
        <div class={CANVAS}>
          <div class="flex flex-col gap-4">
            <MessageBubble
              author={me.name}
              authorColor={me.color}
              own
              time="10:44"
              text="Composer spec is ready for review:"
              onReply$={() => {
                lastAction.value = "reply requested";
              }}
              attachments={
                <Attachment
                  kind="file"
                  name="composer-spec.pdf"
                  size="2.4 MB"
                  inBubble
                  onAction$={() => {
                    lastAction.value = "download, composer-spec.pdf";
                  }}
                />
              }
            />

            <MessageBubble
              author={mina.name}
              authorColor={mina.color}
              presence={presenceOf(mina.presence)}
              time="10:47"
              text="Dark palette holds up well. One small contrast note below."
              attachments={<Attachment kind="image" name="dark-preview.png" size="912 KB" inBubble />}
            />

            <MessageBubble
              author={priya.name}
              authorColor={priya.color}
              presence={presenceOf(priya.presence)}
              time="10:52"
              attachments={
                <Attachment
                  kind="voice"
                  name="voice-note.m4a"
                  duration="0:42"
                  inBubble
                  playing={voicePlaying.value}
                  onAction$={() => {
                    voicePlaying.value = !voicePlaying.value;
                    lastAction.value = voicePlaying.value
                      ? "voice note playing"
                      : "voice note paused";
                  }}
                />
              }
            />
          </div>
        </div>
      </Specimen>

      <Specimen
        label="bubble.send"
        caption="Optimistic sends show a quiet spinner under the bubble; failures stay in place with a retry action and never disappear."
      >
        <div class={CANVAS}>
          <div class="flex flex-col gap-4">
            <MessageBubble
              author={me.name}
              authorColor={me.color}
              own
              time="10:58"
              text="Pushing the final copy to staging now."
              pending
            />
            <MessageBubble
              author={me.name}
              authorColor={me.color}
              own
              time="10:59"
              text="Also updated the invite email. Check the subject line."
              failed
              onRetry$={() => {
                lastAction.value = "retry queued";
              }}
            />
          </div>
        </div>
      </Specimen>

      <Specimen
        label="attachment"
        caption="Standalone cards for uploads in flight and failed transfers. Progress is determinate; retry sits next to the failure."
      >
        <div class="flex flex-wrap items-start gap-3">
          <Attachment kind="file" name="brand-assets.zip" size="12.8 MB" state="uploading" progress={64} />
          <Attachment
            kind="file"
            name="contract-draft.pdf"
            size="1.1 MB"
            state="failed"
            onAction$={() => {
              lastAction.value = "upload retry requested";
            }}
          />
          <Attachment kind="image" name="moodboard.png" size="1.6 MB" state="uploading" progress={38} />
        </div>
      </Specimen>

      <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-3 sm:gap-x-4 sm:px-6 sm:py-3.5 md:px-8">
        <p class="text-[11.5px] text-[var(--text-tertiary)]">
          Hover a bubble for quick actions; click a reaction chip to toggle it.
        </p>
        <p class="font-mono text-[10.5px] text-[var(--text-secondary)]" aria-live="polite">
          {lastAction.value ? `Event: ${lastAction.value}` : "No event yet"}
        </p>
      </div>
    </LabSection>
  );
});
