/** Already-authenticated notice shown on sign-in and registration screens. */
import { component$, type QRL } from "@qwik.dev/core";
import { Button } from "~/components/ui/Button";
import { AuthCard } from "./AuthCard";
import { AuthLinkButton } from "./AuthButtons";
import { AuthResultPanel } from "./AuthResultPanel";

export const SignedInCard = component$<{
  displayName: string;
  email: string;
  authMethod: string;
  onSignOut$: QRL<() => void>;
}>((props) => (
  <AuthCard eyebrow="Accounts" title="You’re already signed in">
    <AuthResultPanel
      tone="success"
      icon="check"
      title={props.displayName || "Signed in"}
      description={
        <>
          Signed in as{" "}
          <span class="font-medium text-[var(--text-primary)]">
            {props.email}
          </span>{" "}
          with {props.authMethod} on this browser.
        </>
      }
      actions={
        <>
          <AuthLinkButton href="/" variant="primary" class="flex-1">
            Continue to chat
          </AuthLinkButton>
          <Button
            type="button"
            variant="secondary"
            size="lg"
            onClick$={() => props.onSignOut$()}
          >
            Sign out
          </Button>
        </>
      }
    />
  </AuthCard>
));
