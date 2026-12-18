import { component$ } from "@qwik.dev/core";
import type { DocumentHead } from "@qwik.dev/router";
import { OidcCallbackScreen } from "~/components/auth/OidcCallbackScreen";

export default component$(() => <OidcCallbackScreen />);

export const head: DocumentHead = {
  title: "Finishing sign-in · Fast Chat",
  meta: [
    {
      name: "description",
      content:
        "Completing Fast Chat single sign-on. This one-time step finishes in a moment.",
    },
    { name: "robots", content: "noindex" },
  ],
};
