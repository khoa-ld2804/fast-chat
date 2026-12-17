import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx } from "./cx";

type IconName = Parameters<typeof Icon>[0]["name"];

export type AttachmentKind = "file" | "image" | "voice";
export type AttachmentState = "ready" | "uploading" | "failed";

export interface AttachmentProps {
  name: string;
  kind?: AttachmentKind;
  /** Human-readable size, e.g. "2.4 MB". */
  size?: string;
  /** Duration label for voice notes, e.g. "0:42". */
  duration?: string;
  state?: AttachmentState;
  /** Upload progress from 0 to 100 while `state="uploading"`. */
  progress?: number;
  /** Shows the pause glyph on a voice note. */
  playing?: boolean;
  /** Tighter padding for use inside a message bubble. */
  inBubble?: boolean;
  /** Primary action: download (file), open (image) or play/pause (voice). */
  onAction$?: QRL<() => void>;
  class?: string;
}

const WAVEFORM = [5, 9, 13, 8, 15, 10, 6, 12, 16, 7, 11, 6, 9, 14, 8, 5, 10, 7];

const cardTone =
  "rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-1)] shadow-[var(--shadow-1)]";

/** File, image and voice-note attachments with ready, uploading and failed states. */
export const Attachment = component$<AttachmentProps>((props) => {
  const kind = props.kind ?? "file";
  const state = props.state ?? "ready";
  const pad = props.inBubble ? "p-2" : "p-2.5";

  if (kind === "image") {
    return (
      <div class={cx("w-[252px] max-w-full overflow-hidden", cardTone, props.class)}>
        <div class="relative flex h-[142px] items-center justify-center bg-[linear-gradient(135deg,var(--surface-2),var(--surface-3))] text-[var(--text-tertiary)]">
          <Icon name="image" size={26} />
          {state === "uploading" ? (
            <span class="absolute right-2 bottom-2 rounded-full bg-[var(--surface-0)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] shadow-[var(--shadow-1)]">
              Uploading {Math.round(props.progress ?? 64)}%
            </span>
          ) : null}
          {state === "failed" ? (
            <span class="absolute right-2 bottom-2 inline-flex items-center gap-1 rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--danger)]">
              <Icon name="alert-circle" size={12} />
              Upload failed
            </span>
          ) : null}
        </div>
        <div class="flex items-center gap-2 px-2.5 py-2">
          <p class="min-w-0 flex-1 truncate text-[12.5px] font-medium text-[var(--text-primary)]">
            {props.name}
          </p>
          {props.size ? (
            <span class="shrink-0 text-[11.5px] text-[var(--text-tertiary)]">{props.size}</span>
          ) : null}
          {state === "failed" && props.onAction$ ? (
            <button
              type="button"
              onClick$={() => props.onAction$?.()}
              class="shrink-0 rounded-[var(--radius-sm)] px-1.5 py-0.5 text-[12px] font-medium text-[var(--accent-text)] transition-colors duration-150 hover:bg-[var(--accent-soft)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)]"
            >
              Retry
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  if (kind === "voice") {
    return (
      <div
        class={cx(
          "flex w-[288px] max-w-full items-center gap-3",
          cardTone,
          props.inBubble ? "p-2" : "p-2.5",
          props.class,
        )}
      >
        <button
          type="button"
          aria-label={props.playing ? `Pause ${props.name}` : `Play ${props.name}`}
          onClick$={() => props.onAction$?.()}
          class="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--accent)] text-[var(--text-on-accent)] shadow-[var(--shadow-1)] transition-colors duration-150 hover:bg-[var(--accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
        >
          <Icon name={props.playing ? "pause" : "play"} size={15} />
        </button>
        <div class="min-w-0 flex-1">
          <div class="flex h-7 items-center gap-[3px]" aria-hidden="true">
            {WAVEFORM.map((height, index) => (
              <span
                key={index}
                class={cx(
                  "w-[3px] shrink-0 rounded-full transition-colors duration-150",
                  props.playing && index < 7 ? "bg-[var(--accent)]" : "bg-[var(--text-tertiary)] opacity-50",
                )}
                style={{ height: `${height}px` }}
              />
            ))}
          </div>
          <p class="mt-0.5 truncate text-[11.5px] text-[var(--text-tertiary)]">
            {props.duration ?? "0:00"}
            <span class="mx-1.5 opacity-60">·</span>
            {props.name}
          </p>
        </div>
      </div>
    );
  }

  // File
  const fileIcon: IconName = state === "failed" ? "alert-circle" : "file-text";
  const iconTone =
    state === "failed"
      ? "bg-[var(--danger-soft)] text-[var(--danger)]"
      : "bg-[var(--accent-soft)] text-[var(--accent-text)]";
  const progress = Math.min(100, Math.max(0, Math.round(props.progress ?? 64)));

  return (
    <div
      class={cx(
        "flex w-[300px] max-w-full items-center gap-2.5 rounded-[var(--radius-md)] border bg-[var(--surface-1)] shadow-[var(--shadow-1)]",
        state === "failed" ? "border-[var(--danger)]" : "border-[var(--border-subtle)]",
        pad,
        props.class,
      )}
    >
      <span
        aria-hidden="true"
        class={cx("grid h-9 w-9 shrink-0 place-items-center rounded-[var(--radius-sm)]", iconTone)}
      >
        <Icon name={fileIcon} size={17} />
      </span>
      <div class="min-w-0 flex-1">
        <p class="truncate text-[13px] leading-snug font-medium text-[var(--text-primary)]">
          {props.name}
        </p>
        {state === "uploading" ? (
          <>
            <div class="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-[var(--surface-3)]">
              <div
                class="h-full rounded-full bg-[var(--accent)]"
                style={{ width: `${progress}%` }}
              />
            </div>
            <p class="mt-1 text-[11.5px] text-[var(--text-tertiary)]">
              Uploading · {progress}%
            </p>
          </>
        ) : state === "failed" ? (
          <p class="mt-0.5 truncate text-[11.5px] text-[var(--danger)]">
            Upload failed{props.size ? ` · ${props.size}` : ""}
          </p>
        ) : (
          props.size && <p class="mt-0.5 text-[11.5px] text-[var(--text-tertiary)]">{props.size}</p>
        )}
      </div>
      {state === "failed" ? (
        <button
          type="button"
          onClick$={() => props.onAction$?.()}
          class="shrink-0 self-center rounded-[var(--radius-sm)] px-2 py-1 text-[12px] font-medium text-[var(--accent-text)] transition-colors duration-150 hover:bg-[var(--accent-soft)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)]"
        >
          Retry
        </button>
      ) : state === "ready" ? (
        <button
          type="button"
          aria-label={`Download ${props.name}`}
          onClick$={() => props.onAction$?.()}
          class="grid h-7 w-7 shrink-0 place-items-center rounded-[var(--radius-sm)] text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)]"
        >
          <Icon name="download" size={15} />
        </button>
      ) : null}
    </div>
  );
});
