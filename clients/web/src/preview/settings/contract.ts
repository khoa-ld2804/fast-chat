import type { Component, QRL } from "@qwik.dev/core";
import type { SettingsDialogProps } from "~/components/chat/SettingsDialog";
import type { ProfileMenuProps } from "~/components/settings/ProfileMenu";
import type { SettingsSectionId } from "~/components/settings/sections";
import type { SendModeId } from "~/lib/send-strategy";

export type { SettingsDialogProps, ProfileMenuProps, SettingsSectionId, SendModeId };

export type SettingsDialogComponent = Component<SettingsDialogProps>;
export type ProfileMenuComponent = Component<ProfileMenuProps>;

export interface SettingsGearProps {
  drawer?: boolean;
  onOpenSettings$: QRL<(section?: SettingsSectionId) => void>;
}

export type SettingsGearComponent = Component<SettingsGearProps>;

export interface RailFooterControlsProps {
  onOpenSettings$: QRL<(section?: SettingsSectionId) => void>;
}

export type RailFooterControlsComponent = Component<RailFooterControlsProps>;

export interface SendModeValue {
  readonly value: SendModeId;
}

export type UseSendMode = () => SendModeValue;

export interface SettingsModule {
  SettingsDialog: SettingsDialogComponent;
  ProfileMenu: ProfileMenuComponent;
  SettingsGear: SettingsGearComponent;
  RailFooterControls: RailFooterControlsComponent;
  useSendMode: UseSendMode;
  SETTINGS_DEFAULT_SECTION: SettingsSectionId;
  isSettingsSectionId: (value: unknown) => value is SettingsSectionId;
}

/**
 * Runtime bindings supplied by build-time alias:
 * `VITE_CHAT_PREVIEW=1` -> `./preview.tsx`, production build -> `./stub.tsx`.
 */
export declare const SettingsDialog: SettingsDialogComponent;
export declare const ProfileMenu: ProfileMenuComponent;
export declare const SettingsGear: SettingsGearComponent;
export declare const RailFooterControls: RailFooterControlsComponent;
export declare const useSendMode: UseSendMode;
export declare const SETTINGS_DEFAULT_SECTION: SettingsSectionId;
export declare const isSettingsSectionId: (value: unknown) => value is SettingsSectionId;
