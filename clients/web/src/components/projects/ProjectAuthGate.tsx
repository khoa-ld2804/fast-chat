/* Auth guard for /projects routes: SSR renders a neutral session check;
 * the browser hydrates auth and redirects anonymous visitors to /login/. */
import { Slot, component$, isBrowser, useVisibleTask$ } from "@qwik.dev/core";
import { useAuth } from "~/data/auth/qwik";

export const ProjectAuthGate = component$(() => {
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
      <div class="flex h-dvh w-full items-center justify-center bg-[var(--surface-0)]">
        <div class="flex flex-col items-center gap-2" role="status" aria-live="polite">
          <span class="font-display text-[15px] font-semibold text-[var(--text-primary)]">
            Fast Chat — Projects
          </span>
          <span class="text-[12.5px] text-[var(--text-tertiary)]">
            {auth.value.status === "loading" ? "Checking your session…" : "Redirecting to sign in…"}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div class="h-dvh w-full overflow-hidden">
      <Slot />
    </div>
  );
});
