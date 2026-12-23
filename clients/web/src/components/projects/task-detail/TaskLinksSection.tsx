/* Task detail links section: add-link form and resolved link list with unlink/open actions. */
import { component$, useSignal, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Button } from "~/components/ui/Button";
import type { TaskLink, TaskLinkKind } from "~/core/projects/types.ts";
import { LINK_KIND_META } from "./helpers.ts";

export interface TaskLinksSectionProps {
  taskId: string;
  links: TaskLink[];
  readOnly: boolean;
  open: boolean;
  onOpenChange$: QRL<(open: boolean) => void>;
  onAddLink$: QRL<
    (
      taskId: string,
      input: {
        kind: Exclude<TaskLinkKind, "unspecified">;
        refId?: string;
        url?: string;
      },
    ) => void
  >;
  onRemoveLink$: QRL<(linkId: string) => void>;
  onOpenLink$?: QRL<(link: TaskLink) => void>;
}

export const TaskLinksSection = component$<TaskLinksSectionProps>((props) => {
  const linkKind =
    useSignal<Exclude<TaskLinkKind, "unspecified">>("external_url");
  const linkValue = useSignal("");
  const linkError = useSignal("");
  const linkKinds: Exclude<TaskLinkKind, "unspecified">[] = [
    "external_url",
    "message",
    "room",
    "document_room",
    "forum_post",
  ];

  return (
    <>
      {/* Links */}
      <section class="mt-4 border-t border-[var(--border-subtle)] pt-3">
        <div class="flex items-center justify-between gap-2">
          <h3 class="font-mono text-[10px] tracking-[0.08em] text-[var(--text-tertiary)] uppercase">
            Links
          </h3>
          {!props.readOnly ? (
            <button
              type="button"
              onClick$={() => props.onOpenChange$(!props.open)}
              class="inline-flex h-7 items-center gap-1 rounded-[var(--radius-sm)] px-2 text-[12px] font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            >
              <Icon name="plus" size={12} />
              Add link
            </button>
          ) : null}
        </div>
        {props.open ? (
          <div class="mt-1.5 flex flex-col gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] p-2.5">
            <div class="flex items-center gap-2">
              <select
                aria-label="Link kind"
                value={linkKind.value}
                onChange$={(event) =>
                  (linkKind.value = (event.target as HTMLSelectElement)
                    .value as Exclude<TaskLinkKind, "unspecified">)
                }
                class="h-8 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2 text-[12px] text-[var(--text-primary)] focus:border-[var(--accent-border)] focus:outline-none"
              >
                {linkKinds.map((kind) => (
                  <option
                    key={kind}
                    value={kind}
                    selected={kind === linkKind.value}
                  >
                    {LINK_KIND_META[kind].label}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={linkValue.value}
                aria-label={
                  linkKind.value === "external_url"
                    ? "Link URL"
                    : "Referenced ID"
                }
                placeholder={
                  linkKind.value === "external_url" ? "https://…" : "Item ID"
                }
                onInput$={(event) =>
                  (linkValue.value = (event.target as HTMLInputElement).value)
                }
                class="h-8 min-w-0 flex-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--accent-border)] focus:outline-none"
              />
            </div>
            {linkError.value ? (
              <p role="alert" class="text-[11.5px] text-[var(--danger)]">
                {linkError.value}
              </p>
            ) : null}
            <div class="flex justify-end gap-2">
              <Button
                size="sm"
                variant="ghost"
                onClick$={() => {
                  props.onOpenChange$(false);
                  linkError.value = "";
                }}
              >
                Cancel
              </Button>
              <Button
                size="sm"
                onClick$={() => {
                  const value = linkValue.value.trim();
                  if (!value) {
                    linkError.value = "Enter a URL or item ID";
                    return;
                  }
                  if (
                    linkKind.value === "external_url" &&
                    !/^https:\/\//i.test(value)
                  ) {
                    linkError.value = "Only https:// URLs are supported";
                    return;
                  }
                  props.onAddLink$(
                    props.taskId,
                    linkKind.value === "external_url"
                      ? { kind: linkKind.value, url: value }
                      : { kind: linkKind.value, refId: value },
                  );
                  linkValue.value = "";
                  linkError.value = "";
                  props.onOpenChange$(false);
                }}
              >
                Add link
              </Button>
            </div>
          </div>
        ) : null}
        {props.links.length === 0 && !props.open ? (
          <p class="mt-1.5 text-[12px] text-[var(--text-tertiary)]">
            No linked messages, docs, or links.
          </p>
        ) : (
          <ul class="mt-1.5 flex flex-col gap-1.5">
            {props.links.map((link) => {
              const meta = LINK_KIND_META[link.kind];
              return (
                <li
                  key={link.id}
                  class="group flex items-start gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 py-2"
                >
                  <Icon
                    name={meta.icon}
                    size={14}
                    class="mt-0.5 shrink-0 text-[var(--text-tertiary)]"
                  />
                  <div class="min-w-0 flex-1">
                    {link.accessible ? (
                      <>
                        <div class="flex items-center gap-1.5">
                          {link.url && link.kind === "external_url" ? (
                            <a
                              href={link.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              class="truncate text-[12.5px] font-medium text-[var(--text-primary)] hover:text-[var(--accent-text)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                            >
                              {link.title || link.url}
                            </a>
                          ) : props.onOpenLink$ ? (
                            <button
                              type="button"
                              onClick$={() => props.onOpenLink$?.(link)}
                              class="truncate text-left text-[12.5px] font-medium text-[var(--text-primary)] hover:text-[var(--accent-text)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                            >
                              {link.title || meta.label}
                            </button>
                          ) : (
                            <span class="truncate text-[12.5px] font-medium text-[var(--text-primary)]">
                              {link.title || meta.label}
                            </span>
                          )}
                        </div>
                        {link.subtitle || link.snippet ? (
                          <p class="mt-0.5 line-clamp-2 text-[11.5px] leading-snug text-[var(--text-secondary)]">
                            {link.subtitle || link.snippet}
                          </p>
                        ) : null}
                        <p class="mt-0.5 font-mono text-[10px] text-[var(--text-tertiary)]">
                          {meta.label}
                          {link.authorName ? ` · ${link.authorName}` : ""}
                        </p>
                      </>
                    ) : (
                      <p class="text-[12px] text-[var(--text-tertiary)]">
                        Linked item unavailable
                      </p>
                    )}
                  </div>
                  {!props.readOnly ? (
                    <button
                      type="button"
                      aria-label="Unlink"
                      onClick$={() => props.onRemoveLink$(link.id)}
                      class="inline-flex size-6 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-tertiary)] opacity-0 hover:bg-[var(--surface-3)] hover:text-[var(--danger)] group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                    >
                      <Icon name="x" size={12} />
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
});
