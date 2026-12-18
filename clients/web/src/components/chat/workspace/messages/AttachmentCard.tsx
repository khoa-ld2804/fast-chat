import { component$, useSignal, useVisibleTask$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx, type ChatAttachment } from "../../primitives";

export interface AttachmentCardProps {
  attachment: ChatAttachment;
  /** Optional retry hook for failed uploads. */
  onRetry$?: QRL<(attachmentId: string) => void>;
}

const ImagePlaceholder = ({ name }: { name: string }) => (
  <div
    class="relative grid h-[150px] w-full place-items-center overflow-hidden border-b border-[var(--border-subtle)] bg-[linear-gradient(135deg,color-mix(in_oklab,var(--accent)_22%,var(--surface-2)),var(--surface-2)_55%,color-mix(in_oklab,var(--success)_14%,var(--surface-2)))] text-[var(--text-tertiary)]"
    aria-hidden="true"
  >
    <div class="absolute inset-0 opacity-40 [background-image:radial-gradient(circle_at_1px_1px,var(--border-strong)_1px,transparent_0)] [background-size:14px_14px]" />
    <span class="relative inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-1)] px-2.5 py-1 text-[10px] font-medium text-[var(--text-secondary)] shadow-[var(--shadow-1)]">
      <Icon name="image" size={13} />
      <span class="max-w-[190px] truncate">{name}</span>
    </span>
  </div>
);

const formatClock = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

const parseDuration = (label?: string): number => {
  if (!label) return 0;
  const parts = label.split(":").map((p) => Number.parseInt(p, 10));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 2) return parts[0]! * 60 + parts[1]!;
  if (parts.length === 3) return parts[0]! * 3600 + parts[1]! * 60 + parts[2]!;
  return parts[0] ?? 0;
};

export const AttachmentCard = component$<AttachmentCardProps>((props) => {
  const playing = useSignal(false);
  const elapsed = useSignal(0);
  const a = props.attachment;
  const pending = a.status === "pending";
  const failed = a.status === "failed";
  const pct = Math.max(0, Math.min(100, Math.round(a.progress ?? 0)));

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup, track }) => {
    track(() => playing.value);
    if (!playing.value) return;
    const timer = window.setInterval(() => {
      elapsed.value += 0.25;
    }, 250);
    cleanup(() => window.clearInterval(timer));
  });

  const totalSeconds = parseDuration(a.duration);
  const progressPct = totalSeconds > 0 ? Math.min(100, (elapsed.value / totalSeconds) * 100) : 0;

  if (a.kind === "image") {
    return (
      <div
        data-attachment-card="image"
        data-status={a.status ?? "ready"}
        class="relative w-full max-w-[340px] overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-1)]"
      >
        <ImagePlaceholder name={a.name} />
        {pending && (
          <div class="absolute inset-x-0 bottom-0 top-0 grid place-items-center bg-[color-mix(in_srgb,var(--surface-0)_55%,transparent)]">
            <span class="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-1)] px-2.5 py-1 font-mono text-[10px] text-[var(--text-secondary)]">
              <span class="inline-block size-2 animate-spin rounded-full border border-current border-t-transparent" aria-hidden="true" />
              Uploading {pct}%
            </span>
          </div>
        )}
        <div class="flex items-center gap-2.5 px-3 py-2">
          <div class="min-w-0 flex-1">
            <div class="truncate text-[12px] font-medium leading-tight text-[var(--text-primary)]">{a.name}</div>
            <div class="mt-0.5 flex items-center gap-1.5 truncate font-mono text-[10px] leading-tight text-[var(--text-tertiary)]">
              {a.meta && <span class="truncate">{a.meta}</span>}
              {pending && <span>· {pct}%</span>}
              {failed && <span class="font-sans font-semibold text-[var(--danger)]">· Upload failed</span>}
            </div>
          </div>
          {failed && props.onRetry$ ? (
            <button
              type="button"
              title="Retry upload"
              aria-label={`Retry uploading ${a.name}`}
              onClick$={() => props.onRetry$?.(a.id)}
              class="inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-2 text-[10.5px] font-medium text-[var(--accent-text)] hover:bg-[var(--surface-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              <Icon name="arrow-up" size={12} />
              Retry
            </button>
          ) : (
            <button
              type="button"
              title={`Download ${a.name}`}
              aria-label={`Download ${a.name}`}
              class="inline-flex size-7 shrink-0 items-center justify-center rounded-full text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
            >
              <Icon name="download" size={14} />
            </button>
          )}
        </div>
        {pending && (
          <div class="absolute inset-x-0 bottom-0 h-[3px] bg-[var(--surface-2)]" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={`Uploading ${a.name}`}>
            <div class="h-full bg-[var(--accent)]" style={{ width: `${pct}%` }} />
          </div>
        )}
      </div>
    );
  }

  if (a.kind === "voice") {
    return (
      <div
        data-attachment-card="voice"
        class="flex w-full max-w-[340px] items-center gap-3 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-1)] py-2 pl-2.5 pr-3"
      >
        <button
          type="button"
          aria-label={playing.value ? "Pause voice message" : "Play voice message"}
          aria-pressed={playing.value}
          onClick$={() => {
            playing.value = !playing.value;
          }}
          class="grid size-8 shrink-0 place-items-center rounded-full bg-[var(--accent)] text-[var(--text-on-accent)] transition-colors duration-150 hover:bg-[var(--accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
        >
          <Icon name={playing.value ? "pause" : "play"} size={13} />
        </button>
        <div class="min-w-0 flex-1">
          <div class="flex h-5 items-center gap-[3px] overflow-hidden" aria-hidden="true">
            {Array.from({ length: 34 }).map((_, i) => {
              const played = totalSeconds > 0 ? i / 34 <= elapsed.value / totalSeconds : i < 12;
              return (
                <span
                  key={i}
                  class={cx(
                    "w-[2px] shrink-0 rounded-full transition-colors duration-150",
                    played || playing.value ? "bg-[var(--accent)] opacity-85" : "bg-[var(--border-strong)]",
                  )}
                  style={{ height: `${4 + ((i * 7) % 13)}px` }}
                />
              );
            })}
          </div>
          <div class="mt-1 h-[2px] overflow-hidden rounded-full bg-[var(--surface-2)]">
            <div
              class="h-full bg-[var(--accent)] transition-[width] duration-200"
              style={{ width: `${playing.value ? progressPct : 0}%` }}
            />
          </div>
        </div>
        <span class="shrink-0 font-mono text-[10px] tabular-nums text-[var(--text-tertiary)]">
          {playing.value ? formatClock(elapsed.value) : (a.duration ?? a.meta ?? "0:00")}
        </span>
      </div>
    );
  }

  return (
    <div
      data-attachment-card="file"
      data-status={a.status ?? "ready"}
      class="relative w-full max-w-[360px] overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-1)] py-2.5 pl-3 pr-2"
    >
      <div class="flex items-center gap-3">
        <span class="grid size-8 shrink-0 place-items-center rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-2)] font-mono text-[9px] font-medium tracking-[0.04em] text-[var(--text-tertiary)]">
          {(a.name.split(".").pop() ?? "file").slice(0, 4).toUpperCase()}
        </span>
        <div class="min-w-0 flex-1">
          <div class="truncate text-[12.5px] font-medium leading-tight text-[var(--text-primary)]">{a.name}</div>
          {a.meta && (
            <div class="mt-0.5 flex items-center gap-1.5 truncate font-mono text-[10px] leading-tight text-[var(--text-tertiary)]">
              <span class="truncate">{a.meta}</span>
              {pending && <span>· {pct}%</span>}
              {failed && <span class="font-sans font-semibold text-[var(--danger)]">· Upload failed</span>}
            </div>
          )}
        </div>
        {failed && props.onRetry$ ? (
          <button
            type="button"
            title="Retry upload"
            aria-label={`Retry uploading ${a.name}`}
            onClick$={() => props.onRetry$?.(a.id)}
            class="inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-2 text-[10.5px] font-medium text-[var(--accent-text)] hover:bg-[var(--surface-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          >
            <Icon name="arrow-up" size={12} />
            Retry
          </button>
        ) : (
          <button
            type="button"
            title={`Download ${a.name}`}
            aria-label={`Download ${a.name}`}
            class="inline-flex size-7 shrink-0 items-center justify-center rounded-full text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          >
            <Icon name="download" size={14} />
          </button>
        )}
      </div>
      {pending && (
        <div class="mt-2 h-[3px] w-full overflow-hidden rounded-full bg-[var(--surface-2)]" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={`Uploading ${a.name}`}>
          <div class="h-full bg-[var(--accent)]" style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
});
