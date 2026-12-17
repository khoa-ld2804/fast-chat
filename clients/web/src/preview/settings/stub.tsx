import { component$ } from "@qwik.dev/core";
import { Avatar } from "~/components/ui/Avatar";
import { presenceLabel } from "~/components/chat/primitives";
import type { ChatUser } from "~/components/chat/primitives";
import type {
  ProfileMenuProps,
  RailFooterControlsProps,
  SettingsDialogProps,
  SettingsGearProps,
  SettingsModule,
  SettingsSectionId,
  SendModeId,
} from "./contract";

const NullDialog = component$<SettingsDialogProps>(() => null);
const NullGear = component$<SettingsGearProps>(() => null);
const NullRail = component$<RailFooterControlsProps>(() => null);

const avatarPresence = (presence: ChatUser["presence"]): "online" | "away" | "busy" | "offline" =>
  presence === "idle" ? "away" : presence === "dnd" ? "busy" : presence;

const StaticIdentityChip = component$<ProfileMenuProps>((props) => {
  const { currentUser, micMuted } = props;
  const statusLine = micMuted
    ? "Microphone muted"
    : (currentUser.statusNote ?? presenceLabel(currentUser.presence));

  return (
    <div class="relative min-w-0 flex-1">
      <div class="flex w-full min-w-0 items-center gap-2.5 rounded-[var(--radius-sm)] py-1.5 text-left">
        <Avatar
          name={currentUser.name}
          tone={currentUser.tone ?? "accent"}
          size={30}
          presence={avatarPresence(currentUser.presence)}
          presenceRing="ring-[var(--surface-1)]"
        />
        <span class="min-w-0 flex-1">
          <span class="block truncate text-[12.5px] font-medium leading-tight text-[var(--text-primary)]">
            {currentUser.name}
          </span>
          <span class="mt-0.5 block truncate text-[11px] leading-tight text-[var(--text-tertiary)]">
            {statusLine}
          </span>
        </span>
      </div>
    </div>
  );
});

const NO_PREVIEW_SEND_MODE: { readonly value: SendModeId } = { value: "enter" };

export const SettingsDialog: SettingsModule["SettingsDialog"] = NullDialog;
export const ProfileMenu: SettingsModule["ProfileMenu"] = StaticIdentityChip;
export const SettingsGear: SettingsModule["SettingsGear"] = NullGear;
export const RailFooterControls: SettingsModule["RailFooterControls"] = NullRail;
export const useSendMode: SettingsModule["useSendMode"] = () => NO_PREVIEW_SEND_MODE;
export const SETTINGS_DEFAULT_SECTION: SettingsModule["SETTINGS_DEFAULT_SECTION"] =
  "account" as SettingsSectionId;
export const isSettingsSectionId: SettingsModule["isSettingsSectionId"] = (
  _value: unknown,
): _value is SettingsSectionId => false;
