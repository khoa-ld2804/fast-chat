/* Connection status banner shown while the room stream is offline or reconnecting. */
import { component$ } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx } from "~/components/ui/cx";
import type { ConnectionState } from "../../../primitives";

export interface ConnectionStatusBannerProps {
  connection: Exclude<ConnectionState, "connected">;
}

export const ConnectionStatusBanner = component$<ConnectionStatusBannerProps>(
  (props) => (
    <div
      role="status"
      aria-live="polite"
      data-connection-banner={props.connection}
      class={cx(
        "flex shrink-0 items-center justify-center gap-2 border-b px-3 py-1.5 text-[11px] font-medium",
        props.connection === "offline"
          ? "border-[var(--warning-border,var(--border-subtle))] bg-[var(--warning-soft,var(--surface-2))] text-[var(--warning)]"
          : "border-[var(--border-subtle)] bg-[var(--surface-2)] text-[var(--text-secondary)]",
      )}
    >
      {props.connection === "reconnecting" ? (
        <span
          class="inline-block size-2.5 animate-spin rounded-full border-[1.5px] border-current border-t-transparent"
          aria-hidden="true"
        />
      ) : (
        <Icon name="alert-circle" size={12} aria-hidden="true" />
      )}
      <span>
        {props.connection === "offline"
          ? "You're offline — showing recent messages"
          : "Reconnecting… new messages may be delayed"}
      </span>
    </div>
  ),
);
