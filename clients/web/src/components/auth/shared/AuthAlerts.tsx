/** Inline auth alert and status feedback primitives. */
import { Slot, component$, type JSXChildren } from "@qwik.dev/core";
import { Callout } from "~/components/ui/Callout";
import { cx } from "~/components/ui/cx";

export type AuthAlertTone = "info" | "error" | "success" | "warning";

/** Calm inline alert. Dynamic errors announce themselves via role="alert". */
export const AuthAlert = component$<{
  tone?: AuthAlertTone;
  title?: string;
  children?: JSXChildren;
  class?: string;
}>((props) => {
  const tone = props.tone ?? "info";
  const calloutTone =
    tone === "error" ? "danger" : tone === "info" ? "neutral" : tone;
  return (
    <Callout
      tone={calloutTone}
      icon={tone === "info" ? "info" : tone === "success" ? "check" : "alert-circle"}
      role={tone === "error" ? "alert" : "status"}
      title={props.title}
      class={cx("text-[12.5px]", props.class)}
    >
      <Slot />
    </Callout>
  );
});

/** Small inline feedback line for non-blocking form status. */
export const AuthFeedback = component$<{
  message: string;
  tone?: "ok" | "error" | "muted";
  class?: string;
}>((props) => (
  <p
    role={props.tone === "error" ? "alert" : "status"}
    aria-live={props.tone === "error" ? "assertive" : "polite"}
    class={cx(
      "m-0 min-h-[18px] text-[12px] leading-snug",
      props.tone === "error"
        ? "text-[var(--danger)]"
        : props.tone === "muted"
          ? "text-[var(--text-tertiary)]"
          : "text-[var(--success)]",
      props.class,
    )}
  >
    {props.message}
  </p>
));
