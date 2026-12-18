import {
  $,
  component$,
  isBrowser,
  useSignal,
  useVisibleTask$,
  type QRL,
} from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Button } from "~/components/ui/Button";
import { errorCopy, reasonCopy } from "~/core/auth/labels";
import type {
  AuthErrorReason,
  MfaChallenge,
  OidcIntent,
  OidcProvider,
} from "~/core/auth/types";
import { authActions, authOidcProviders, useRouteHash } from "~/data/auth/qwik";
import { MfaChallengeForm } from "./MfaChallengeForm";
import {
  AuthAlert,
  AuthCard,
  AuthLinkButton,
  AuthLoading,
  AuthResultPanel,
  AuthShell,
} from "./shared";

interface CallbackParams {
  providerId: string;
  code: string;
  state: string;
  intent: OidcIntent;
  providerError: string;
}

function parseCallback(location: {
  hash: string;
  search: string;
}): CallbackParams {
  const hash = new URLSearchParams(location.hash.replace(/^#/, ""));
  const query = new URLSearchParams(location.search.replace(/^\?/, ""));
  const get = (key: string) => hash.get(key) ?? query.get(key) ?? "";
  return {
    providerId: get("provider").trim(),
    code: get("code").trim(),
    state: get("state").trim(),
    intent: get("intent") === "link" ? "link" : "login",
    providerError: get("error").trim(),
  };
}

function providerLabelFor(
  params: CallbackParams,
  providers: OidcProvider[],
): string {
  if (!params.providerId) return "your provider";
  const match = providers.find((provider) => provider.id === params.providerId);
  return match?.displayName ?? params.providerId;
}

type CallbackPhase = "working" | "mfa" | "linked" | "error" | "redirecting";

export interface OidcCallbackViewProps {
  providerLabel: string;
  phase: "working" | "error" | "linked";
  title?: string;
  detail?: string;
  intent: OidcIntent;
  retrying?: boolean;
  onRetry$: QRL<() => void>;
  onBackSignIn$: QRL<() => void>;
}

/** Pure `/auth/callback` surface: working, success, or calm retry states. */
export const OidcCallbackView = component$<OidcCallbackViewProps>((props) => {
  const { onRetry$, onBackSignIn$ } = props;
  if (props.phase === "working") {
    return (
      <AuthCard
        eyebrow="Single sign-on"
        title={`Finishing sign-in with ${props.providerLabel}`}
        description="Hold on while we confirm the one-time response from your provider."
      >
        <div
          role="status"
          aria-live="polite"
          class="flex items-center gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3.5 py-3"
        >
          <span
            aria-hidden="true"
            class="size-4 shrink-0 animate-spin rounded-full border-2 border-[var(--border-strong)] border-t-[var(--accent)]"
          />
          <span class="text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
            Verifying the single-use code locally. Nothing is sent over the
            network in this preview.
          </span>
        </div>
      </AuthCard>
    );
  }

  if (props.phase === "linked") {
    return (
      <AuthCard eyebrow="Single sign-on" title="Account connected">
        <AuthResultPanel
          tone="success"
          icon="check"
          title={props.providerLabel}
          description={
            <>
              You can now sign in with {props.providerLabel} on this account.
              Single sign-on is still asked for a step-up check before sensitive
              changes when your account requires one.
            </>
          }
          actions={
            <AuthLinkButton href="/" variant="primary" class="w-full">
              Continue to chat
            </AuthLinkButton>
          }
        />
      </AuthCard>
    );
  }

  const title = props.title ?? reasonCopy("oidc_failed").title;
  const detail = props.detail ?? reasonCopy("oidc_failed").detail;
  return (
    <AuthCard eyebrow="Single sign-on" title="Sign-in not finished">
      <AuthAlert tone="error" title={title}>
        <p class="m-0">{detail}</p>
      </AuthAlert>
      <div class="flex flex-col gap-2">
        {props.retrying ? (
          <Button
            type="button"
            variant="primary"
            size="lg"
            fullWidth
            loading
            disabled
          >
            Opening {props.providerLabel}…
          </Button>
        ) : (
          <Button
            type="button"
            variant="primary"
            size="lg"
            fullWidth
            onClick$={() => onRetry$()}
          >
            Try {props.providerLabel} again
          </Button>
        )}
        {props.intent === "login" ? (
          <Button
            type="button"
            variant="secondary"
            size="lg"
            fullWidth
            onClick$={() => onBackSignIn$()}
          >
            Sign in another way
          </Button>
        ) : (
          <AuthLinkButton href="/" variant="secondary" class="w-full">
            Back to chat
          </AuthLinkButton>
        )}
      </div>
      <p class="m-0 flex items-start gap-1.5 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
        <Icon name="info" size={13} class="mt-[2px] shrink-0" />
        <span>
          Nothing changed on your account. If this keeps happening, use your
          password or a passkey instead.
        </span>
      </p>
    </AuthCard>
  );
});

/** Connected `/auth/callback` screen for mock OIDC login and link intent. */
export const OidcCallbackScreen = component$(() => {
  const params = useSignal<CallbackParams>({
    providerId: "",
    code: "",
    state: "",
    intent: "login",
    providerError: "",
  });
  const phase = useSignal<CallbackPhase>("working");
  const challenge = useSignal<MfaChallenge | null>(null);
  const errorReason = useSignal<AuthErrorReason>("oidc_failed");
  const retrying = useSignal(false);
  const providers = useSignal<OidcProvider[]>([]);

  const backToSignIn = $(() => {
    window.location.assign("/login/");
  });

  const retry = $(async () => {
    if (retrying.value) return;
    retrying.value = true;
    await Promise.resolve();
    const current = params.value;
    const result = await authActions().beginOidcAuth(
      current.providerId,
      current.intent,
    );
    if (!result.ok) {
      retrying.value = false;
      errorReason.value = result.error.reason;
      return;
    }
    window.location.assign(result.value.authorizeUrl);
  });

  const noop = $(() => {});

  const routeHash = useRouteHash();
  const lastKey = useSignal<string | null>(null);

  // Process initial callback params and any subsequent client navigation to a
  // new callback fragment (retry or link intent reuses this route).
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(async ({ track }) => {
    if (!isBrowser) return;
    const hash = track(() => routeHash.value);
    if (hash === null) return;
    const search = window.location.search;
    const key = `${hash}|${search}`;
    if (lastKey.value === key) return;
    lastKey.value = key;
    const parsed = parseCallback({ hash, search });
    params.value = parsed;
    providers.value = authOidcProviders();
    challenge.value = null;
    retrying.value = false;
    if (parsed.providerError) {
      errorReason.value = "oidc_failed";
      phase.value = "error";
      return;
    }
    if (!parsed.code || !parsed.state) {
      errorReason.value = "invalid_grant";
      phase.value = "error";
      return;
    }
    phase.value = "working";
    const result = await authActions().exchangeOidcCallback(
      parsed.code,
      parsed.state,
    );
    if (!result.ok) {
      errorReason.value = result.error.reason;
      phase.value = "error";
      return;
    }
    if (result.value.kind === "mfa") {
      challenge.value = result.value.challenge;
      phase.value = "mfa";
      return;
    }
    if (result.value.kind === "linked") {
      params.value = { ...parsed, providerId: result.value.provider };
      phase.value = "linked";
      return;
    }
    phase.value = "redirecting";
    window.location.assign("/");
  });

  const label = providerLabelFor(params.value, providers.value);

  if (phase.value === "mfa" && challenge.value) {
    return (
      <AuthShell>
        <AuthCard
          eyebrow="Two-step verification"
          title="Confirm it’s you"
          description="Single sign-on checked out. Your account also requires an authenticator code, so enter one to finish."
        >
          <MfaChallengeForm
            challenge={challenge.value}
            onRestart$={$(() => {
              challenge.value = null;
              errorReason.value = "invalid_grant";
              phase.value = "error";
            })}
            onVerified$={$(() => {
              window.location.assign("/");
            })}
          />
        </AuthCard>
      </AuthShell>
    );
  }

  if (phase.value === "redirecting") {
    return <AuthLoading label="Signed in — opening Fast Chat…" />;
  }

  if (phase.value === "error") {
    const copy = errorCopy({ reason: errorReason.value });
    return (
      <AuthShell>
        <OidcCallbackView
          providerLabel={label}
          phase="error"
          title={copy.title}
          detail={copy.detail}
          intent={params.value.intent}
          retrying={retrying.value}
          onRetry$={retry}
          onBackSignIn$={backToSignIn}
        />
      </AuthShell>
    );
  }

  if (phase.value === "linked") {
    return (
      <AuthShell>
        <OidcCallbackView
          providerLabel={label}
          phase="linked"
          intent={params.value.intent}
          onRetry$={noop}
          onBackSignIn$={noop}
        />
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <OidcCallbackView
        providerLabel={label}
        phase="working"
        intent={params.value.intent}
        onRetry$={noop}
        onBackSignIn$={noop}
      />
    </AuthShell>
  );
});
