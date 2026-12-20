/* View switcher + FilterBar + active filter chips for the project workspace. */
import {
  $,
  Slot,
  component$,
  useOnDocument,
  useSignal,
  type JSXChildren,
  type QRL,
} from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx } from "~/components/ui/cx";
import type { Label, ProjectMember, SectionKind, TaskSort } from "~/core/projects/types.ts";
import type { TaskFilter } from "~/core/projects/selectors.ts";
import { PRIORITY_OPTIONS, activeFilterChips, priorityMeta, sectionKindMeta, type ProjectViewMode } from "./ui";

export interface ViewSwitcherProps {
  view: ProjectViewMode;
  onChange$: QRL<(view: ProjectViewMode) => void>;
  activity?: boolean;
  onActivity$?: QRL<(activity: boolean) => void>;
}

export const ViewSwitcher = component$<ViewSwitcherProps>((props) => {
  const tabs: { id: ProjectViewMode; label: string; icon: "columns" | "list" | "clock" }[] = [
    { id: "board", label: "Board", icon: "columns" },
    { id: "list", label: "List", icon: "list" },
    { id: "timeline", label: "Timeline", icon: "clock" },
  ];
  return (
    <div class="flex flex-wrap items-center gap-2">
      <div
        role="tablist"
        aria-label="Project view"
        class="inline-flex items-center gap-0.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-0.5"
      >
        {tabs.map((tab) => {
          const selected = !props.activity && props.view === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick$={() => {
                props.onActivity$?.(false);
                props.onChange$(tab.id);
              }}
              class={cx(
                "inline-flex h-7 items-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 text-[12.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
                selected
                  ? "bg-[var(--surface-3)] text-[var(--text-primary)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
              )}
            >
              <Icon name={tab.icon} size={13} />
              {tab.label}
            </button>
          );
        })}
      </div>
      {props.onActivity$ ? (
        <button
          type="button"
          aria-pressed={props.activity === true}
          onClick$={() => props.onActivity$?.(!props.activity)}
          class={cx(
            "inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] px-2.5 text-[12.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
            props.activity
              ? "bg-[var(--accent-soft)] text-[var(--accent-text)]"
              : "bg-[var(--surface-1)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
          )}
        >
          <Icon name="activity" size={13} />
          Activity
        </button>
      ) : null}
    </div>
  );
});

interface FilterPopoverProps {
  label: string;
  icon?: "users" | "tag" | "flag" | "calendar" | "filter" | "columns";
  active?: boolean;
  onClear$?: QRL<() => void>;
}

const FilterPopover = component$<FilterPopoverProps>((props) => {
  const open = useSignal(false);
  const rootRef = useSignal<HTMLDivElement>();

  useOnDocument(
    "click",
    $((event) => {
      if (!open.value) return;
      if (!rootRef.value?.contains(event.target as Node)) open.value = false;
    }),
  );

  return (
    <div ref={rootRef} class="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open.value}
        onClick$={() => (open.value = !open.value)}
        onKeyDown$={(event) => {
          if (event.key === "Escape") open.value = false;
        }}
        class={cx(
          "inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] border px-2.5 text-[12.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
          props.active
            ? "border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
            : "border-[var(--border-subtle)] bg-[var(--surface-1)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]",
        )}
      >
        {props.icon ? <Icon name={props.icon} size={13} /> : null}
        {props.label}
        <Icon name="chevron-down" size={12} />
      </button>
      {open.value ? (
        <div
          role="listbox"
          aria-label={props.label}
          class="ui-pop-in absolute top-[calc(100%+6px)] left-0 z-50 min-w-[200px] max-w-[280px] rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface-1)] p-1.5 shadow-[var(--shadow-1)]"
        >
          <Slot />
          {props.onClear$ ? (
            <button
              type="button"
              onClick$={() => {
                props.onClear$?.();
                open.value = false;
              }}
              class="mt-1 flex w-full items-center gap-2 rounded-[var(--radius-sm)] border-t border-[var(--border-subtle)] px-2 pt-2 pb-1.5 text-left text-[12px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
            >
              Clear
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
});

const OptionRow = component$<{
  selected: boolean;
  label: JSXChildren;
  onSelect$: QRL<() => void>;
}>((props) => {
  const onSelect$ = props.onSelect$;
  return (
  <button
    type="button"
    role="option"
    aria-selected={props.selected}
    onClick$={() => onSelect$()}
    class={cx(
      "flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-2 py-1.5 text-left text-[12.5px] hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
      props.selected ? "text-[var(--text-primary)]" : "text-[var(--text-secondary)]",
    )}
  >
    <span
      class={cx(
        "grid size-3.5 shrink-0 place-items-center rounded-[3px] border",
        props.selected ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--text-on-accent)]" : "border-[var(--border-strong)]",
      )}
    >
      {props.selected ? <Icon name="check" size={10} strokeWidth={3} /> : null}
    </span>
    <span class="min-w-0 flex-1 truncate">{props.label}</span>
  </button>
  );
});

export interface FilterBarProps {
  filter: TaskFilter;
  sort: TaskSort;
  labels: Label[];
  members: ProjectMember[];
  viewer: { id: string; name: string };
  resultCount: number;
  onFilter$: QRL<(patch: Partial<TaskFilter>) => void>;
  onReset$: QRL<() => void>;
  onSort$: QRL<(sort: TaskSort) => void>;
}

const DUE_OPTIONS: { id: TaskFilter["due"]; label: string }[] = [
  { id: "any", label: "Any time" },
  { id: "overdue", label: "Overdue" },
  { id: "today", label: "Today" },
  { id: "week", label: "Next 7 days" },
  { id: "month", label: "Next 30 days" },
  { id: "none", label: "No due date" },
];

const KIND_OPTIONS: { id: SectionKind | "any"; label: string }[] = [
  { id: "any", label: "Any section" },
  { id: "todo", label: "To do" },
  { id: "in_progress", label: "In progress" },
  { id: "done", label: "Done" },
];

const SORT_OPTIONS: { id: TaskSort; label: string }[] = [
  { id: "board", label: "Board order" },
  { id: "due", label: "Due date" },
  { id: "priority", label: "Priority" },
  { id: "updated", label: "Recently updated" },
];

const STATUS_OPTIONS: { id: TaskFilter["status"]; label: string }[] = [
  { id: "open", label: "Open" },
  { id: "completed", label: "Completed" },
  { id: "all", label: "All" },
];

export const FilterBar = component$<FilterBarProps>((props) => {
  const mobileOpen = useSignal(false);
  const filter = props.filter;
  const chips = activeFilterChips(filter, props.labels, props.viewer);
  const hasFilters = chips.length > 0;

  const body = (
    <>
      <FilterPopover
        label="Assignee"
        icon="users"
        active={filter.assignee !== "any"}
        onClear$={() => props.onFilter$({ assignee: "any" })}
      >
        <OptionRow
          selected={filter.assignee === "any"}
          label="Anyone"
          onSelect$={() => props.onFilter$({ assignee: "any" })}
        />
        <OptionRow
          selected={filter.assignee === "me"}
          label={`${props.viewer.name} (me)`}
          onSelect$={() => props.onFilter$({ assignee: "me" })}
        />
        <OptionRow
          selected={filter.assignee === "unassigned"}
          label="Unassigned"
          onSelect$={() => props.onFilter$({ assignee: "unassigned" })}
        />
        {props.members
          .filter((m) => m.userId !== props.viewer.id)
          .map((m) => (
            <OptionRow
              key={m.userId}
              selected={filter.assignee === m.userId}
              label={m.displayName || m.handle || m.userId}
              onSelect$={() => props.onFilter$({ assignee: m.userId })}
            />
          ))}
      </FilterPopover>

      <FilterPopover
        label="Priority"
        icon="flag"
        active={filter.priorities.length > 0}
        onClear$={() => props.onFilter$({ priorities: [] })}
      >
        {PRIORITY_OPTIONS.filter((p) => p !== "none").map((priority) => (
          <OptionRow
            key={priority}
            selected={filter.priorities.includes(priority)}
            label={priorityMeta(priority).label}
            onSelect$={() =>
              props.onFilter$({
                priorities: filter.priorities.includes(priority)
                  ? filter.priorities.filter((p) => p !== priority)
                  : [...filter.priorities, priority],
              })
            }
          />
        ))}
      </FilterPopover>

      <FilterPopover
        label="Label"
        icon="tag"
        active={filter.labelIds.length > 0}
        onClear$={() => props.onFilter$({ labelIds: [] })}
      >
        {props.labels.length === 0 ? (
          <p class="px-2 py-1.5 text-[12px] text-[var(--text-tertiary)]">No labels yet</p>
        ) : (
          props.labels.map((label) => (
            <OptionRow
              key={label.id}
              selected={filter.labelIds.includes(label.id)}
              label={label.name}
              onSelect$={() =>
                props.onFilter$({
                  labelIds: filter.labelIds.includes(label.id)
                    ? filter.labelIds.filter((id) => id !== label.id)
                    : [...filter.labelIds, label.id],
                })
              }
            />
          ))
        )}
      </FilterPopover>

      <FilterPopover
        label="Section"
        icon="columns"
        active={filter.sectionKind !== "any"}
        onClear$={() => props.onFilter$({ sectionKind: "any" })}
      >
        {KIND_OPTIONS.map((kind) => (
          <OptionRow
            key={kind.id}
            selected={filter.sectionKind === kind.id}
            label={kind.id === "any" ? kind.label : `${sectionKindMeta(kind.id).label} sections`}
            onSelect$={() => props.onFilter$({ sectionKind: kind.id })}
          />
        ))}
        <div class="my-1 border-t border-[var(--border-subtle)]" />
        {STATUS_OPTIONS.map((status) => (
          <OptionRow
            key={status.id}
            selected={filter.status === status.id}
            label={`Status: ${status.label}`}
            onSelect$={() => props.onFilter$({ status: status.id })}
          />
        ))}
      </FilterPopover>

      <FilterPopover
        label="Due"
        icon="calendar"
        active={filter.due !== "any"}
        onClear$={() => props.onFilter$({ due: "any" })}
      >
        {DUE_OPTIONS.map((due) => (
          <OptionRow
            key={due.id}
            selected={filter.due === due.id}
            label={due.label}
            onSelect$={() => props.onFilter$({ due: due.id })}
          />
        ))}
      </FilterPopover>

      <label class="relative inline-flex items-center">
        <span class="sr-only">Sort tasks</span>
        <select
          aria-label="Sort tasks"
          value={props.sort}
          onChange$={(event) => props.onSort$((event.target as HTMLSelectElement).value as TaskSort)}
          class="h-8 appearance-none rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-1)] pr-7 pl-2.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
        >
          {SORT_OPTIONS.map((option) => (
            <option key={option.id} value={option.id} selected={option.id === props.sort}>{`Sort: ${option.label}`}</option>
          ))}
        </select>
        <Icon
          name="chevron-down"
          size={12}
          class="pointer-events-none absolute right-2 text-[var(--text-tertiary)]"
        />
      </label>

      {hasFilters ? (
        <button
          type="button"
          onClick$={() => props.onReset$()}
          class="inline-flex h-8 items-center rounded-[var(--radius-sm)] px-2 text-[12px] font-medium text-[var(--accent-text)] hover:bg-[var(--accent-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
        >
          Clear all
        </button>
      ) : null}

      <span class="ml-auto font-mono text-[11px] whitespace-nowrap text-[var(--text-tertiary)]" aria-live="polite">
        {props.resultCount} {props.resultCount === 1 ? "task" : "tasks"}
      </span>
    </>
  );

  return (
    <div class="border-b border-[var(--border-subtle)] bg-[var(--surface-0)] px-3 py-2 sm:px-4">
      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-expanded={mobileOpen.value}
          aria-controls="pm-filter-panel"
          onClick$={() => (mobileOpen.value = !mobileOpen.value)}
          class="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-1)] px-2.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] md:hidden"
        >
          <Icon name="filter" size={13} />
          Filters
          {hasFilters ? (
            <span class="grid h-4 min-w-4 place-items-center rounded-full bg-[var(--accent)] px-1 font-mono text-[9px] leading-none text-[var(--text-on-accent)]">
              {chips.length}
            </span>
          ) : null}
        </button>
        <div class="hidden flex-wrap items-center gap-2 md:flex">{body}</div>
        <span class="ml-auto font-mono text-[11px] text-[var(--text-tertiary)] md:hidden">
          {props.resultCount} {props.resultCount === 1 ? "task" : "tasks"}
        </span>
      </div>

      {mobileOpen.value ? (
        <div
          id="pm-filter-panel"
          class="ui-pop-in mt-2 grid grid-cols-1 gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-2.5 sm:grid-cols-2 md:hidden"
        >
          {body}
        </div>
      ) : null}

      {hasFilters ? (
        <div class="mt-2 flex flex-wrap items-center gap-1.5" aria-label="Active filters">
          {chips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              aria-label={`Remove filter ${chip.label}`}
              onClick$={() => props.onFilter$(chip.patch as Partial<TaskFilter>)}
              class="inline-flex h-6 items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-1)] px-2 text-[11.5px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            >
              {chip.label}
              <Icon name="x" size={10} />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
});
