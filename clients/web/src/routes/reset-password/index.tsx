import { component$ } from "@qwik.dev/core";
import type { DocumentHead } from "@qwik.dev/router";
import { ResetPasswordScreen } from "~/components/auth/ResetPasswordScreen";

export default component$(() => <ResetPasswordScreen />);

export const head: DocumentHead = {
  title: "Reset password · Fast Chat",
  meta: [
    {
      name: "description",
      content:
        "Request a single-use Fast Chat password reset link or choose a new password. Offline preview — nothing leaves this browser.",
    },
    { name: "robots", content: "noindex" },
  ],
};
