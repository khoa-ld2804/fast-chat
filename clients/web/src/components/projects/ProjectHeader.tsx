/* Project header: key/title, visibility, members, search, new task, settings. */
import { $, component$, useSignal, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Button } from "~/components/ui/Button";
import { Kbd } from "~/components/ui/Kbd";
import type { CallerPermissions, Project, ProjectMember } from "~/core/projects/types.ts";
import { AvatarStack, KeyBadge, VisibilityChip } from "./badges";

export interface ProjectHeaderProps {
  project: Project;
  permissions: CallerPermissions;
  members: ProjectMember[];
  searchValue: string;
  onSearchChange$: QRL<(query: string) => void>;
  onNewTask$: QRL<() => void>;
  onOpenSettings$: QRL<() => void>;
  onOpenSidebar$?: QRL<() => void>;
  onBackToProjects$?: QRL<() => void>;
  unreadCount?: number;
}

export const ProjectHeader = component$<ProjectHeaderProps>((props) => {
  const searchRef = useSignal<HTMLInputElement>();

  const onKeyDown$ = $((event: KeyboardEvent) => {
    const target = event.target as HTMLElement | null;
    const typing =
      target?.tagName === "INPUT" ||
      target?.tagName === "TEXTAREA" ||
      target?.isContentEditable === true;
    if (event.key === "/" && !typing && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault();
      searchRef.value?.focus();
    }
  });

  return (
    <header
      onKeyDown$={onKeyDown$}
      class="flex min-h-[var(--header-h)] shrink-0 flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-0)] px-3 py-2 sm:px-4"
    >
      {props.onOpenSidebar$ ? (
        <button
          type="button"
          aria-label="Open project navigation"
          onClick$={() => props.onOpenSidebar$?.()}
          class="inline-flex size-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] lg:hidden"
        >
          <Icon name="menu" size={16} />
        </button>
      ) : null}
      <div class="flex min-w-0 items-center gap-2">
        {props.onBackToProjects$ ? (
          <a
            href="/projects/"
            aria-label="Back to Projects"
            title="Back to Projects"
            preventdefault:click
            onClick$={() => props.onBackToProjects$?.()}
            class="inline-flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-tertiary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
          >
            <Icon name="arrow-left" size={15} />
          </a>
        ) : null}
        <KeyBadge keyValue={props.project.key} />
        <h1 class="truncate text-[15px] leading-tight font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
          {props.project.name}
        </h1>
        <VisibilityChip visibility={props.project.visibility} />
        {props.project.status === "archived" ? (
          <span class="inline-flex items-center gap-1 rounded-[var(--radius-sm)] bg-[var(--surface-2)] px-1.5 py-0.5 text-[10.5px] leading-none text-[var(--text-tertiary)]">
            Archived
          </span>
        ) : null}
      </div>

      <div class="ml-auto flex min-w-0 flex-1 items-center justify-end gap-2 sm:flex-none">
        <div class="relative hidden min-w-0 flex-1 sm:block sm:w-[200px] sm:flex-none lg:w-[240px]">
          <Icon
            name="search"
            size={13}
            class="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[var(--text-tertiary)]"
          />
          <input
            ref={searchRef}
            type="search"
            value={props.searchValue}
            aria-label="Search tasks"
            placeholder="Search tasks…"
            onInput$={(event) => props.onSearchChange$((event.target as HTMLInputElement).value)}
            class="h-8 w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] pr-8 pl-8 text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent-border)] focus:outline-none"
          />
          <Kbd class="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2">/</Kbd>
        </div>

        <div class="hidden md:flex">
          <AvatarStack members={props.members} max={4} />
        </div>

        {props.permissions.editTasks && props.project.status !== "archived" ? (
          <Button
            size="sm"
            onClick$={() => props.onNewTask$()}
            aria-label="New task"
            class="shrink-0 max-sm:px-2.5"
          >
            <Icon name="plus" size={14} />
            <span class="hidden sm:inline">New task</span>
          </Button>
        ) : null}

        <button
          type="button"
          aria-label="Project settings"
          aria-haspopup="dialog"
          title="Project settings"
          onClick$={() => props.onOpenSettings$()}
          class="relative inline-flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
        >
          <Icon name="more-horizontal" size={16} />
          {props.unreadCount && props.unreadCount > 0 ? (
            <span
              aria-label={`${props.unreadCount} unread notifications`}
              class="absolute -top-0.5 -right-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-[var(--accent)] px-1 font-mono text-[9px] leading-none font-semibold text-[var(--text-on-accent)]"
            >
              {props.unreadCount > 9 ? "9+" : props.unreadCount}
            </span>
          ) : null}
        </button>
      </div>
    </header>
  );
});
