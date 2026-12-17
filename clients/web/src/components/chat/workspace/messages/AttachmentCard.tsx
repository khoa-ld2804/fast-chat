import { component$, useSignal } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx, type ChatAttachment } from "../../primitives";

const ImagePlaceholder = () => (
  <div
    class="grid h-[150px] w-full place-items-center border-b border-[var(--border-subtle)] bg-[var(--surface-2)] text-[var(--text-tertiary)]"
    aria-hidden="true"
  >
    <Icon name="image" size={24} />
  </div>
);

export const AttachmentCard = component$<{ attachment: ChatAttachment }>((props) => {
  const playing = useSignal(false);
  const a = props.attachment;

  if (a.kind === "image") {
    return (
      <div class="w-full max-w-[340px] overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-1)]">
        <ImagePlaceholder />
        <div class="flex items-center gap-2.5 px-3 py-2">
          <div class="min-w-0 flex-1">
            <div class="truncate text-[12px] font-medium leading-tight text-[var(--text-primary)]">
              {a.name}
            </div>
            {a.meta && (
              <div class="mt-0.5 truncate font-mono text-[10px] leading-tight text-[var(--text-tertiary)]">
                {a.meta}
              </div>
            )}
          </div>
          <button
            type="button"
            title={`Download ${a.name}`}
            aria-label={`Download ${a.name}`}
            class="inline-flex size-7 shrink-0 items-center justify-center rounded-full text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          >
            <Icon name="download" size={14} />
          </button>
        </div>
      </div>
    );
  }

  if (a.kind === "voice") {
    return (
      <div class="flex w-full max-w-[340px] items-center gap-3 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-1)] py-2 pl-2.5 pr-3">
        <button
          type="button"
          aria-label={playing.value ? "Pause voice message" : "Play voice message"}
          aria-pressed={playing.value}
          onClick$={() => (playing.value = !playing.value)}
          class="grid size-7 shrink-0 place-items-center rounded-full bg-[var(--accent)] text-[var(--text-on-accent)] transition-colors duration-150 hover:bg-[var(--accent-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
        >
          <Icon name={playing.value ? "pause" : "play"} size={12} />
        </button>
        <div
          class="flex h-6 min-w-0 flex-1 items-center gap-[3px] overflow-hidden"
          aria-hidden="true"
        >
          {Array.from({ length: 34 }).map((_, i) => (
            <span
              key={i}
              class={cx(
                "w-[2px] shrink-0 rounded-full transition-colors duration-150",
                i < 12 || playing.value
                  ? "bg-[var(--accent)] opacity-80"
                  : "bg-[var(--border-strong)]",
              )}
              style={{ height: `${4 + ((i * 7) % 13)}px` }}
            />
          ))}
        </div>
        <span class="shrink-0 font-mono text-[10px] tabular-nums text-[var(--text-tertiary)]">
          {a.duration ?? a.meta ?? "0:00"}
        </span>
      </div>
    );
  }

  return (
    <div class="flex w-full max-w-[360px] items-center gap-3 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-1)] py-2.5 pl-3 pr-2">
      <span class="grid size-8 shrink-0 place-items-center rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-2)] font-mono text-[9px] font-medium tracking-[0.04em] text-[var(--text-tertiary)]">
        {(a.name.split(".").pop() ?? "file").slice(0, 4)}
      </span>
      <div class="min-w-0 flex-1">
        <div class="truncate text-[12.5px] font-medium leading-tight text-[var(--text-primary)]">
          {a.name}
        </div>
        {a.meta && (
          <div class="mt-0.5 truncate font-mono text-[10px] leading-tight text-[var(--text-tertiary)]">
            {a.meta}
          </div>
        )}
      </div>
      <button
        type="button"
        title={`Download ${a.name}`}
        aria-label={`Download ${a.name}`}
        class="inline-flex size-7 shrink-0 items-center justify-center rounded-full text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
      >
        <Icon name="download" size={14} />
      </button>
    </div>
  );
});
