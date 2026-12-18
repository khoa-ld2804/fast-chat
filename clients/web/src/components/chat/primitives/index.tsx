/* Presentational primitives — thin adapters over components/ui/*. */
import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Avatar as UiAvatar, type AvatarPresence } from "~/components/ui/Avatar";
import { IconButton as UiIconButton } from "~/components/ui/IconButton";
import { Spinner as UiSpinner } from "~/components/ui/Spinner";
import { Switch as UiSwitch } from "~/components/ui/Switch";
import { Toast as UiToast } from "~/components/ui/Toast";
import { cx } from "~/components/ui/cx";
import type { IconName, PresenceState, Tone } from "./types";
import { presenceLabel } from "./helpers";

export { cx };
export { Kbd } from "~/components/ui/Kbd";
export type * from "./types";
export * from "./helpers";
export { RichContent } from "../RichContent";

/* ------------------------------------------------------------------ */
/* Presentational primitives — thin adapters over components/ui/*       */
/* ------------------------------------------------------------------ */

export interface AvatarProps {
  name: string;
  tone?: Tone;
  size?: number;
  presence?: PresenceState;
  presenceRing?: string;
  class?: string;
}

const chatPresence: Record<PresenceState, AvatarPresence> = {
  online: "online",
  idle: "away",
  dnd: "busy",
  offline: "offline",
};

export const Avatar = component$<AvatarProps>((props) => (
  <UiAvatar
    name={props.name}
    tone={props.tone}
    size={props.size ?? 34}
    presence={props.presence ? chatPresence[props.presence] : undefined}
    presenceRing={props.presenceRing ?? "ring-[var(--surface-0)]"}
    class={props.class}
  />
));

export const PresenceDot = ({ presence, class: cls }: { presence: PresenceState; class?: string }) => (
  <span
    class={cx(
      "inline-block size-1.5 shrink-0 rounded-full",
      presence === "online" && "bg-[var(--success)]",
      presence === "idle" && "bg-[var(--warning)]",
      presence === "dnd" && "bg-[var(--danger)]",
      presence === "offline" && "bg-[var(--text-tertiary)]",
      cls,
    )}
    title={presenceLabel(presence)}
  />
);

export interface IconButtonProps {
  name: IconName;
  label: string;
  size?: number;
  active?: boolean;
  danger?: boolean;
  class?: string;
  onClick$?: QRL<() => void>;
}

export const IconButton = component$<IconButtonProps>((props) => {
  const { name, label, size = 16, active, danger, class: cls, onClick$ } = props;
  return (
    <UiIconButton
      label={label}
      size="sm"
      active={active}
      variant={danger ? "danger" : "ghost"}
      class={cls}
      onClick$={onClick$}
    >
      <Icon name={name} size={size} />
    </UiIconButton>
  );
});

export const Spinner = ({ class: cls }: { class?: string }) => <UiSpinner size="xs" class={cls} />;

/** Lightweight inline formatting: `code`, @mentions, #channels, links. */
export const RichText = ({ text, onAccent }: { text: string; onAccent?: boolean }) => {
  const parts = text.split(/(`[^`]+`|@[A-Za-z0-9_.-]+|#[a-z0-9][a-z0-9-]*|https?:\/\/[^\s]+)/g);
  return (
    <>
      {parts.map((part, i) => {
        if (!part) return null;
        if (part.length > 2 && part.startsWith("`") && part.endsWith("`")) {
          return (
            <code
              key={i}
              class={
                onAccent
                  ? "rounded-[var(--radius-sm)] border border-current/25 bg-transparent px-1 py-px font-mono text-[0.86em]"
                  : "rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-2)] px-1 py-px font-mono text-[0.86em] text-[var(--text-primary)]"
              }
            >
              {part.slice(1, -1)}
            </code>
          );
        }
        if (part.startsWith("@") && part.length > 1) {
          return (
            <span
              key={i}
              class={
                onAccent
                  ? "font-medium underline decoration-current/40 underline-offset-[3px]"
                  : "font-medium text-[var(--text-primary)] underline decoration-[var(--accent-border)] underline-offset-[3px]"
              }
            >
              {part}
            </span>
          );
        }
        if (part.startsWith("#") && part.length > 1) {
          return (
            <span key={i} class={onAccent ? "font-medium" : "font-medium text-[var(--accent-text)]"}>
              {part}
            </span>
          );
        }
        if (/^https?:\/\//.test(part)) {
          return (
            <a
              key={i}
              href={part}
              target="_blank"
              rel="noreferrer"
              class={
                onAccent
                  ? "underline decoration-current/40 underline-offset-2 hover:decoration-current"
                  : "underline decoration-[var(--accent-border)] underline-offset-2 hover:decoration-[var(--accent)]"
              }
            >
              {part}
            </a>
          );
        }
        return part;
      })}
    </>
  );
};

export interface SwitchProps {
  checked: boolean;
  label: string;
  onChange$: QRL<() => void>;
}

export const Switch = component$<SwitchProps>((props) => (
  <UiSwitch
    checked={props.checked}
    size="xs"
    aria-label={props.label}
    onChange$={() => props.onChange$()}
  />
));

export const Toast = component$<{
  message: string;
  contained?: boolean;
  onDismiss$?: QRL<() => void>;
  class?: string;
}>((props) => (
  <div
    class={cx(
      "pointer-events-none z-[70] w-[min(360px,calc(100vw-2rem))]",
      props.contained
        ? "absolute right-6 bottom-[184px] max-md:right-4 max-md:bottom-[196px]"
        : "fixed right-6 bottom-6 max-md:right-4 max-md:bottom-[196px]",
      props.class,
    )}
  >
    <UiToast
      tone="success"
      icon="check"
      title={props.message}
      dismissible={Boolean(props.onDismiss$)}
      onDismiss$={props.onDismiss$}
    />
  </div>
));
