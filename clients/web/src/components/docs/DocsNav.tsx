import { focusRing } from "~/components/ui/cx";
import { DOC_NAV_GROUPS } from "~/lib/docs";

export interface DocsNavProps {
  activeSlug?: string;
}

const linkBase =
  "flex items-center justify-between gap-2 rounded-full px-3 py-1.5 text-[12.5px] leading-snug max-lg:min-h-10 max-lg:py-2";

/** Static sidebar navigation; rendered inline (no Qwik component boundary). */
export function DocsNav(props: DocsNavProps) {
  return (
    <nav aria-label="Documentation pages" class="flex flex-col gap-5">
      {DOC_NAV_GROUPS.map((group) => (
        <div key={group.id} class="flex flex-col gap-0.5">
          <p class="px-3 pb-1.5 text-[11.5px] leading-tight font-semibold text-[var(--text-tertiary)]">
            {group.label}
          </p>
          {group.pages.map((page, index) => {
            const previous = group.pages[index - 1];
            const showSubgroup = Boolean(page.subgroup && page.subgroup !== previous?.subgroup);
            const active = props.activeSlug === page.slug;

            return (
              <div key={page.slug} class="flex flex-col gap-0.5">
                {showSubgroup ? (
                  <p class="px-3 pt-2 pb-1 text-[11px] leading-tight font-medium text-[var(--text-tertiary)]">
                    {page.subgroup}
                  </p>
                ) : null}
                <a
                  href={`/docs/${page.slug}/`}
                  aria-current={active ? "page" : undefined}
                  class={[
                    linkBase,
                    active
                      ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent-text)]"
                      : "font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
                    focusRing,
                  ].join(" ")}
                >
                  <span class="min-w-0 break-words">{page.navTitle}</span>
                  {page.kind === "code" ? (
                    <span class="shrink-0 rounded-full border border-[var(--border-subtle)] px-1.5 py-px font-mono text-[9.5px] leading-tight font-medium text-[var(--text-tertiary)]">
                      proto
                    </span>
                  ) : null}
                </a>
              </div>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
