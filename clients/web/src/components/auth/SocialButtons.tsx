import { component$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Button } from "~/components/ui/Button";
import { cx } from "~/components/ui/cx";
import type { OidcProvider } from "~/core/auth/types";
import { AuthDivider } from "./shared";

export interface SocialButtonsProps {
  providers: OidcProvider[];
  disabled?: boolean;
  /** Provider currently handing off (spinner on that button only). */
  busyProvider?: string | null;
  onProvider$: QRL<(providerId: string) => void>;
  class?: string;
}

/**
 * Generic OIDC providers configured by the server (ListOidcProviders). No
 * hard-coded consumer brands; the mock preview redirects to its own offline
 * callback route with a simulated one-time authorization code.
 */
export const SocialButtons = component$<SocialButtonsProps>((props) => {
  if (props.providers.length === 0) return null;
  return (
    <div class={cx("flex flex-col gap-3", props.class)}>
      <AuthDivider label="or continue with" />
      <div class="flex flex-col gap-2">
        {props.providers.map((provider) => (
          <Button
            key={provider.id}
            type="button"
            variant="secondary"
            size="lg"
            fullWidth
            loading={props.busyProvider === provider.id}
            disabled={
              props.disabled ||
              (props.busyProvider != null && props.busyProvider !== provider.id)
            }
            onClick$={() => props.onProvider$(provider.id)}
          >
            <Icon name="globe" size={16} />
            <span>{provider.displayName}</span>
          </Button>
        ))}
      </div>
      <p class="m-0 text-center text-[11px] leading-relaxed text-[var(--text-tertiary)]">
        You’ll return here after your provider confirms. Single sign-on never
        replaces your password or recovery codes for step-up.
      </p>
    </div>
  );
});
