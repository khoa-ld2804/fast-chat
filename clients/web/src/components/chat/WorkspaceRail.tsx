import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { readLastProjectId } from "~/components/projects/ui";
import { RailFooterControls, type SettingsSectionId } from "~/preview-settings";
import { cx, type ChatWorkspace } from "./primitives";

export interface WorkspaceRailProps {
  workspaces: ChatWorkspace[];
  activeWorkspaceId: string;
  onSelectWorkspace$: QRL<(id: string) => void>;
  onAddWorkspace$: QRL<() => void>;
  onOpenSettings$: QRL<(section?: SettingsSectionId) => void>;
}

const RailTooltip = ({ label }: { label: string }) => (
  <span class="pointer-events-none absolute left-[calc(100%+10px)] top-1/2 z-50 -translate-y-1/2 -translate-x-1 whitespace-nowrap rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-1)] px-2.5 py-1.5 text-[11.5px] text-[var(--text-primary)] opacity-0 shadow-[var(--shadow-2)] transition-all duration-150 group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100">
    {label}
  </span>
);

export const WorkspaceRail = component$<WorkspaceRailProps>((props) => {
  const { onSelectWorkspace$, onAddWorkspace$ } = props;
  return (
    <nav
      aria-label="Workspaces"
      class="chat-rail relative z-30 flex h-full w-[var(--rail-w)] shrink-0 flex-col items-center border-r border-[var(--border-subtle)] bg-[var(--surface-inset)] py-2.5"
    >
      <div class="flex flex-1 flex-col items-center gap-2">
        {props.workspaces.map((ws) => {
          const active = ws.id === props.activeWorkspaceId;
          return (
            <button
              key={ws.id}
              type="button"
              title={ws.name}
              aria-label={ws.name}
              aria-current={active ? "page" : undefined}
              onClick$={() => onSelectWorkspace$(ws.id)}
              class="group relative flex size-9 items-center justify-center rounded-[10px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            >
              <span
                class={cx(
                  "absolute left-[-10px] top-1/2 w-[3px] -translate-y-1/2 rounded-full bg-[var(--accent)] transition-all duration-200",
                  active ? "h-6 opacity-100" : "h-1.5 opacity-0 group-hover:opacity-60",
                )}
                aria-hidden="true"
              />
              <span
                class={cx(
                  "flex size-9 items-center justify-center rounded-[10px] border font-display text-[15px] font-bold leading-none transition-all duration-150",
                  active
                    ? "border-transparent bg-[var(--accent)] text-[var(--text-on-accent)] shadow-[0_0_0_4px_color-mix(in_srgb,var(--accent)_22%,transparent)]"
                    : "border-transparent bg-[var(--surface-2)] text-[var(--text-secondary)] group-hover:border-[var(--border-strong)] group-hover:text-[var(--text-primary)]",
                )}
                aria-hidden="true"
              >
                {ws.initials}
              </span>
              {ws.unread && !active && (
                <span
                  class="absolute right-0 top-0 size-1.5 rounded-full bg-[var(--accent)]"
                  aria-label="Unread activity"
                />
              )}
              <RailTooltip label={ws.name} />
            </button>
          );
        })}

        <span class="my-1 h-px w-5 bg-[var(--border-subtle)]" aria-hidden="true" />

        <button
          type="button"
          title="Add a workspace"
          aria-label="Add a workspace"
          onClick$={() => onAddWorkspace$()}
          class="group relative flex size-9 items-center justify-center rounded-[10px] border border-dashed border-[var(--border-strong)] text-[var(--text-tertiary)] transition-colors duration-150 hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
        >
          <Icon name="plus" size={15} />
          <RailTooltip label="Add a workspace" />
        </button>
      </div>

      <div class="mb-2 flex flex-col items-center gap-2 border-t border-[var(--border-subtle)] pt-2">
        <a
          href="/projects/"
          title="Projects"
          aria-label="Projects"
          data-prefetch="/projects/"
          preventdefault:click
          onClick$={() => {
            if (typeof window === "undefined") return;
            const last = readLastProjectId();
            window.location.assign(last ? `/projects/${encodeURIComponent(last)}/` : "/projects/");
          }}
          class="group relative flex size-9 items-center justify-center rounded-[10px] text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--accent-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
        >
          <Icon name="folder" size={17} />
          <RailTooltip label="Projects" />
        </a>
      </div>

      <RailFooterControls onOpenSettings$={props.onOpenSettings$} />
    </nav>
  );
});
