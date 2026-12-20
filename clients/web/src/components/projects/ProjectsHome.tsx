/* Projects home: active projects list, archived toggle, create entry.
 * Pure view: receives serializable snapshot + QRL actions. */
import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Avatar } from "~/components/ui/Avatar";
import { Button } from "~/components/ui/Button";
import type { Project } from "~/core/projects/types.ts";
import { sortProjectsForHome } from "~/core/projects/selectors.ts";
import { VisibilityChip } from "./badges";
import { formatRelativeTime, projectHomeCards, type ProjectHomeCard } from "./ui";

export interface ProjectsHomeProps {
  projects: Project[];
  archivedFilter?: "active" | "archived";
  loading?: boolean;
  error?: string | null;
  onCreate$: QRL<() => void>;
  onToggleArchived$: QRL<(includeArchived: boolean) => void>;
  onRetry$?: QRL<() => void>;
  /** Navigate back to chat workspace. */
  onBackToChat$?: QRL<() => void>;
  unreadCount?: number;
}

const ProjectRow = ({ card, archived }: { card: ProjectHomeCard; archived: boolean }) => (
  <li>
    <a
      href={card.href}
      class="group flex min-h-[64px] items-center gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-1)] px-3.5 py-3 transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
    >
      <span class="grid size-10 shrink-0 place-items-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-2)] font-mono text-[12px] font-semibold tracking-[0.04em] text-[var(--text-primary)]">
        {card.key}
      </span>
      <span class="min-w-0 flex-1">
        <span class="flex min-w-0 flex-wrap items-center gap-2">
          <span class="truncate text-[14px] leading-tight font-semibold text-[var(--text-primary)]">
            {card.name}
          </span>
          <VisibilityChip visibility={card.visibility} />
          {archived ? (
            <span class="inline-flex items-center gap-1 rounded-[var(--radius-sm)] bg-[var(--surface-2)] px-1.5 py-0.5 text-[10.5px] leading-none text-[var(--text-tertiary)]">
              Archived
            </span>
          ) : null}
        </span>
        <span class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-[var(--text-secondary)]">
          <span class="font-mono text-[11px] text-[var(--text-tertiary)]">
            {card.openTaskCount} open {card.openTaskCount === 1 ? "task" : "tasks"}
          </span>
          {card.updatedAt ? (
            <span class="text-[11.5px] text-[var(--text-tertiary)]">
              Updated {formatRelativeTime(card.updatedAt)}
            </span>
          ) : null}
        </span>
      </span>
      <span class="flex shrink-0 items-center gap-2">
        <span class="hidden sm:inline-flex">
          <Avatar name={card.leadId} size="sm" tone="neutral" />
        </span>
        <Icon name="chevron-right" size={15} class="text-[var(--text-tertiary)] group-hover:text-[var(--text-primary)]" />
      </span>
    </a>
  </li>
);

export const ProjectsHome = component$<ProjectsHomeProps>((props) => {
  const archivedFilter = props.archivedFilter ?? "active";
  const visible = projectHomeCards(
    sortProjectsForHome(props.projects.filter((p) =>
      archivedFilter === "archived"
        ? p.status === "archived"
        : p.status !== "archived",
    )),
  );
  const archivedCount = props.projects.filter((p) => p.status === "archived" && !p.deletedAt).length;

  return (
    <div class="flex h-full min-h-0 flex-col bg-[var(--surface-0)] font-sans text-[13.5px] text-[var(--text-primary)]">
      <header class="flex h-[var(--header-h)] shrink-0 items-center gap-2 border-b border-[var(--border-subtle)] px-4 sm:px-6">
        <Icon name="folder" size={16} class="text-[var(--text-tertiary)]" />
        <h1 class="font-display text-[15px] font-semibold tracking-[-0.01em]">Projects</h1>
        <span class="ml-auto" />
        <a
          href="/projects/?view=my"
          class="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
        >
          <Icon name="users" size={14} />
          <span class="hidden sm:inline">My Tasks</span>
        </a>
        {props.onBackToChat$ ? (
          <a
            href="/"
            preventdefault:click
            onClick$={() => props.onBackToChat$?.()}
            class="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
          >
            <Icon name="message-square" size={14} />
            <span class="hidden sm:inline">Chat</span>
          </a>
        ) : null}
      </header>

      <main class="min-h-0 flex-1 overflow-y-auto">
        <div class="mx-auto flex w-full max-w-[860px] flex-col gap-4 px-4 py-5 sm:px-6 sm:py-7">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 class="font-display text-[19px] leading-tight font-semibold tracking-[-0.02em]">
                {archivedFilter === "archived" ? "Archived projects" : "Your projects"}
              </h2>
              <p class="mt-1 text-[12.5px] text-[var(--text-secondary)]">
                Turn chat decisions into tracked work with your team.
              </p>
            </div>
            <Button size="sm" onClick$={() => props.onCreate$()}>
              <Icon name="plus" size={14} />
              New project
            </Button>
          </div>

          <div role="tablist" aria-label="Project status" class="inline-flex w-fit items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-1">
            <button
              type="button"
              role="tab"
              aria-selected={archivedFilter !== "archived"}
              onClick$={() => props.onToggleArchived$(false)}
              class={
                archivedFilter !== "archived"
                  ? "inline-flex h-7 items-center rounded-[var(--radius-sm)] bg-[var(--surface-3)] px-2.5 text-[12.5px] font-medium text-[var(--text-primary)]"
                  : "inline-flex h-7 items-center rounded-[var(--radius-sm)] px-2.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }
            >
              Active
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={archivedFilter === "archived"}
              onClick$={() => props.onToggleArchived$(true)}
              class={
                archivedFilter === "archived"
                  ? "inline-flex h-7 items-center rounded-[var(--radius-sm)] bg-[var(--surface-3)] px-2.5 text-[12.5px] font-medium text-[var(--text-primary)]"
                  : "inline-flex h-7 items-center rounded-[var(--radius-sm)] px-2.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }
            >
              Archived{archivedCount > 0 ? <span class="ml-1 font-mono text-[10.5px] text-[var(--text-tertiary)]">{archivedCount}</span> : null}
            </button>
          </div>

          {props.error ? (
            <div
              role="alert"
              class="flex flex-wrap items-center gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-1)] px-4 py-3 text-[13px]"
            >
              <Icon name="alert-circle" size={15} class="text-[var(--danger)]" />
              <span class="min-w-0 flex-1 text-[var(--text-secondary)]">{props.error}</span>
              {props.onRetry$ ? (
                <Button size="sm" variant="secondary" onClick$={() => props.onRetry$?.()}>
                  Retry
                </Button>
              ) : null}
            </div>
          ) : null}

          {props.loading && visible.length === 0 ? (
            <div aria-busy="true" aria-label="Loading projects" class="flex flex-col gap-2">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  class="pm-skeleton h-[64px] rounded-[var(--radius-md)] border border-[var(--border-subtle)]"
                />
              ))}
            </div>
          ) : visible.length === 0 ? (
            <div class="flex flex-col items-center gap-3 rounded-[var(--radius-2xl)] border border-dashed border-[var(--border-subtle)] bg-[var(--surface-1)] px-6 py-12 text-center">
              <span class="grid size-11 place-items-center rounded-[var(--radius-md)] bg-[var(--surface-2)] text-[var(--text-tertiary)]">
                <Icon name="folder" size={20} />
              </span>
              <h3 class="font-display text-[15px] font-semibold">
                {archivedFilter === "archived" ? "No archived projects" : "No projects yet"}
              </h3>
              <p class="max-w-[360px] text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                {archivedFilter === "archived"
                  ? "Projects you archive will show up here."
                  : "Create a project to organize tasks, sections, and labels with your workspace."}
              </p>
              {archivedFilter !== "archived" ? (
                <Button size="sm" onClick$={() => props.onCreate$()}>
                  <Icon name="plus" size={14} />
                  New project
                </Button>
              ) : null}
            </div>
          ) : (
            <ul class="flex flex-col gap-2">
              {visible.map((card) => (
                <ProjectRow
                  key={card.id}
                  card={card}
                  archived={archivedFilter === "archived"}
                />
              ))}
            </ul>
          )}
        </div>
      </main>
    </div>
  );
});
