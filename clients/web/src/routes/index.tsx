import { component$, isBrowser, useVisibleTask$ } from "@qwik.dev/core";
import type { DocumentHead } from "@qwik.dev/router";
import { Workspace } from "~/components/chat/Workspace";
import { useAuth } from "~/data/auth/qwik";

/**
 * Protected workspace route. SSR renders a neutral session check (never 500);
 * the browser hydrates the mock session and either shows the workspace or
 * replaces the location with the sign-in screen. Sign-out / revoked sessions
 * flip the shared auth snapshot to anonymous and land here again.
 */
const WorkspaceGate = component$(() => {
  const auth = useAuth();

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    if (!isBrowser) return;
    const status = track(() => auth.value.status);
    if (status === "anonymous") {
      window.location.replace("/login/");
    }
  });

  if (auth.value.status !== "authenticated") {
    return (
      <div
        class="flex h-dvh w-full items-center justify-center bg-[var(--surface-0)]"
        role="status"
        aria-live="polite"
      >
        <span class="text-[12.5px] text-[var(--text-tertiary)]">
          {auth.value.status === "loading"
            ? "Checking your session…"
            : "Redirecting to sign in…"}
        </span>
      </div>
    );
  }

  return (
    <div class="h-dvh w-full overflow-hidden">
      <Workspace />
    </div>
  );
});

export default WorkspaceGate;

export const head: DocumentHead = {
  title: "Fast Chat — Workspace",
  meta: [
    {
      name: "description",
      content:
        "Fast Chat workspace preview — chat, but fast: channels, threads, search, voice rooms and settings on local mock data.",
    },
  ],
};
