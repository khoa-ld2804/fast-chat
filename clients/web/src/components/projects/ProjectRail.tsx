/* Projects workspace rail (52px): workspace mark, Home, Chat, Activity, Projects. */
import { component$ } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx } from "~/components/ui/cx";

export interface ProjectRailProps {
  workspaceName?: string;
  unreadCount?: number;
  active?: boolean;
}

const RailLink = ({
  href,
  label,
  icon,
  active,
  badge,
  badgeDot,
}: {
  href: string;
  label: string;
  icon: "home" | "message-square" | "activity" | "folder";
  active?: boolean;
  badge?: number;
  badgeDot?: boolean;
}) => (
  <a
    href={href}
    title={label}
    aria-label={label}
    aria-current={active ? "page" : undefined}
    class={cx(
      "group relative flex size-9 items-center justify-center rounded-[10px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
      active
        ? "bg-[var(--accent-soft)] text-[var(--accent-text)]"
        : "text-[var(--text-tertiary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
    )}
  >
    <Icon name={icon} size={17} />
    {active ? (
      <span aria-hidden="true" class="absolute -left-2 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-[var(--accent)]" />
    ) : null}
    {badge && badge > 0 ? (
      <span
        aria-label={`${badge} unread notifications`}
        class="absolute -top-1 -right-1 grid h-4 min-w-4 place-items-center rounded-full bg-[var(--accent)] px-1 font-mono text-[9px] leading-none font-semibold text-[var(--text-on-accent)]"
      >
        {badge > 99 ? "99+" : badge}
      </span>
    ) : badgeDot ? (
      <span aria-hidden="true" class="absolute top-1 right-1 size-1.5 rounded-full bg-[var(--accent)]" />
    ) : null}
    <span class="pointer-events-none absolute left-[calc(100%+10px)] top-1/2 z-50 -translate-y-1/2 -translate-x-1 whitespace-nowrap rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-1)] px-2.5 py-1.5 text-[11.5px] text-[var(--text-primary)] opacity-0 shadow-[var(--shadow-2)] transition-all duration-150 group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100">
      {label}
    </span>
  </a>
);

export const ProjectRail = component$<ProjectRailProps>((props) => {
  const workspaceName = props.workspaceName ?? "Workspace";
  const initial = workspaceName.trim().slice(0, 1).toUpperCase() || "C";
  const unread = props.unreadCount ?? 0;
  return (
    <nav
      aria-label="Workspace"
      class="relative z-30 hidden h-full w-[var(--rail-w)] shrink-0 flex-col items-center gap-2 border-r border-[var(--border-subtle)] bg-[var(--surface-inset)] py-2.5 md:flex"
    >
      <a
        href="/"
        title={workspaceName}
        aria-label={workspaceName}
        class="mb-1 grid size-9 place-items-center rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-2)] font-mono text-[12px] font-semibold text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
      >
        {initial}
      </a>
      <RailLink href="/" label="Home" icon="home" />
      <RailLink href="/" label="Chat" icon="message-square" />
      <RailLink href="/projects/?view=my" label="Activity / My Tasks" icon="activity" badge={unread} badgeDot={unread === 0} />
      <RailLink href="/projects/" label="Projects" icon="folder" active={props.active !== false} />
      <div class="mt-auto" />
    </nav>
  );
});
