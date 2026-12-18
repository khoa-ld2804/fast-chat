import { component$ } from "@qwik.dev/core";
import type { DocumentHead } from "@qwik.dev/router";
import { LoginScreen } from "~/components/auth/LoginScreen";

export default component$(() => <LoginScreen />);

export const head: DocumentHead = {
  title: "Sign in · Fast Chat",
  meta: [
    {
      name: "description",
      content:
        "Sign in to Fast Chat with a passkey, password, authenticator code, or single sign-on. Offline preview — nothing leaves this browser.",
    },
    { name: "robots", content: "noindex" },
  ],
};
