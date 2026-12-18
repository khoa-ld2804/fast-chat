import type { Component, QRL } from "@qwik.dev/core";
import type { SettingsDialogProps } from "~/components/chat/SettingsDialog";
import type { ProfileMenuProps } from "~/components/settings/ProfileMenu";
import type { SettingsSectionId } from "~/components/settings/sections";

export type { SettingsDialogProps, ProfileMenuProps, SettingsSectionId };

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

export interface SettingsModule {
  SettingsDialog: SettingsDialogComponent;
  ProfileMenu: ProfileMenuComponent;
  SettingsGear: SettingsGearComponent;
  RailFooterControls: RailFooterControlsComponent;
  SETTINGS_DEFAULT_SECTION: SettingsSectionId;
  isSettingsSectionId: (value: unknown) => value is SettingsSectionId;
  /** True only when preview/lab routes are compiled into this build. */
  IS_PREVIEW_BUILD: boolean;
}

/**
 * Runtime bindings supplied by build-time alias:
 * `VITE_CHAT_PREVIEW=1` -> `./preview.tsx` (adds lab links), production build
 * -> `./stub.tsx` (same real settings UI, no preview-only links).
 */
export declare const SettingsDialog: SettingsDialogComponent;
export declare const ProfileMenu: ProfileMenuComponent;
export declare const SettingsGear: SettingsGearComponent;
export declare const RailFooterControls: RailFooterControlsComponent;
export declare const SETTINGS_DEFAULT_SECTION: SettingsSectionId;
export declare const isSettingsSectionId: (value: unknown) => value is SettingsSectionId;
export declare const IS_PREVIEW_BUILD: boolean;
