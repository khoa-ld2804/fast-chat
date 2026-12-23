import { component$, type JSXChildren } from "@qwik.dev/core";
import { cx } from "./cx";

export interface PageHeaderProps {
  title: string;
  subtitle?: string;
  /** Primary actions (buttons, links, meta) aligned to the trailing edge. */
  actions?: JSXChildren;
  /** Heading level: h1 for top-level pages, h2 for panels. */
  as?: "h1" | "h2";
  /** sm = dense settings/panel header, md = canonical page header. */
  size?: "sm" | "md";
  /** Optional heading id for aria-labelledby wiring. */
  titleId?: string;
  /** Optional leading visual such as an icon tile. */
  leading?: JSXChildren;
  class?: string;
}

const titleSizes: Record<"sm" | "md", string> = {
  sm: "text-[19px] leading-tight font-bold tracking-[-0.02em]",
  md: "text-[24px] leading-[1.08] font-bold tracking-[-0.03em] sm:text-[28px]",
};

const subtitleSizes: Record<"sm" | "md", string> = {
  sm: "mt-1 text-[12.5px] leading-relaxed",
  md: "mt-1.5 text-[12.5px] leading-relaxed",
};

/** Page or panel header with title, optional subtitle and trailing actions. */
export const PageHeader = component$<PageHeaderProps>((props) => {
  const Heading = props.as ?? "h1";
  const size = props.size ?? "md";
  return (
    <header class={cx("flex flex-wrap items-start justify-between gap-x-4 gap-y-2", props.class)}>
      <div class="flex min-w-0 items-start gap-2.5">
        {props.leading}
        <div class="min-w-0">
          <Heading
            id={props.titleId}
            class={cx(
              "m-0 font-display text-[var(--text-primary)]",
              titleSizes[size],
            )}
          >
            {props.title}
          </Heading>
          {props.subtitle ? (
            <p
              class={cx(
                "m-0 max-w-[62ch] text-[var(--text-secondary)]",
                subtitleSizes[size],
              )}
            >
              {props.subtitle}
            </p>
          ) : null}
        </div>
      </div>
      {props.actions ? (
        <div class="flex shrink-0 flex-wrap items-center gap-2">{props.actions}</div>
      ) : null}
    </header>
  );
});
