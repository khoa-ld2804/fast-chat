import { $, component$, type QRL } from "@qwik.dev/core";
import type { ChatUser } from "~/components/chat/primitives";
import type { ProfileSettings } from "~/core/settings";
import { updateSettings, useSettings } from "~/data/settings/qwik";
import type { PersonalPanelProps } from "./shared";
import { AccountPanelView } from "./AccountPanelView";

export interface AccountPanelProps extends PersonalPanelProps {
  currentUser: ChatUser;
  onSave$: QRL<(name: string) => void>;
  onSignOut$: QRL<() => void>;
}

/** Account & Profile — wrapper binding persisted profile settings. */
export const AccountPanel = component$<AccountPanelProps>((props) => {
  const settings = useSettings();

  const commitProfile = $((profile: ProfileSettings) => {
    updateSettings({ profile });
  });

  return (
    <AccountPanelView
      class={props.class}
      currentUser={props.currentUser}
      profile={settings.value.profile}
      onCommitProfile$={commitProfile}
      onSave$={props.onSave$}
      onSignOut$={props.onSignOut$}
    />
  );
});
