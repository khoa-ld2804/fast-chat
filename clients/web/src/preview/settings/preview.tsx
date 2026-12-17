import { component$ } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx } from "~/components/ui/cx";
import { SettingsDialog as PreviewSettingsDialog } from "~/components/chat/SettingsDialog";
import { ProfileMenu as PreviewProfileMenu } from "~/components/settings/ProfileMenu";
import { isSettingsSectionId as previewIsSettingsSectionId } from "~/components/settings/sections";
import { useSendMode as useDesignSendMode } from "~/lib/design";
import type {
  RailFooterControlsProps,
  SettingsGearProps,
  SettingsModule,
  SettingsSectionId,
} from "./contract";

const RailTooltip = ({ label }: { label: string }) => (
  <span class="pointer-events-none absolute left-[calc(100%+10px)] top-1/2 z-50 -translate-y-1/2 -translate-x-1 whitespace-nowrap rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-1)] px-2.5 py-1.5 text-[11.5px] text-[var(--text-primary)] opacity-0 shadow-[var(--shadow-2)] transition-all duration-150 group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100">
    {label}
  </span>
);

const SettingsGearImpl = component$<SettingsGearProps>((props) => (
  <button
    type="button"
    title="Settings"
    aria-label="Open settings"
    aria-haspopup="dialog"
    onClick$={() => props.onOpenSettings$()}
    class={cx(
      "inline-flex shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
      props.drawer ? "size-10" : "size-7",
    )}
  >
    <Icon name="settings" size={15} />
  </button>
));

const RailFooterControlsImpl = component$<RailFooterControlsProps>((props) => (
  <div class="flex flex-col items-center gap-1.5">
    <button
      type="button"
      title="Settings"
      aria-label="Open settings"
      aria-haspopup="dialog"
      onClick$={() => props.onOpenSettings$()}
      class="group relative flex size-8 items-center justify-center rounded-[8px] text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--accent-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
    >
      <Icon name="settings" size={16} />
      <RailTooltip label="Settings" />
    </button>
    <a
      href="/design/"
      title="Design lab"
      aria-label="Design lab"
      class="group relative flex size-8 items-center justify-center rounded-[8px] text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--accent-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
    >
      <Icon name="sliders" size={16} />
      <RailTooltip label="Design lab" />
    </a>
    <a
      href="/templates"
      title="Template gallery"
      aria-label="Template gallery"
      class="group relative flex size-8 items-center justify-center rounded-[8px] text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
    >
      <Icon name="panel-right" size={16} />
      <RailTooltip label="Template gallery" />
    </a>
    <a
      href="/docs/"
      title="Docs"
      aria-label="Docs"
      class="group relative flex size-8 items-center justify-center rounded-[8px] text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--accent-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
    >
      <Icon name="file-text" size={16} />
      <RailTooltip label="Docs" />
    </a>
  </div>
));

const impl = {
  SettingsDialog: PreviewSettingsDialog,
  ProfileMenu: PreviewProfileMenu,
  SettingsGear: SettingsGearImpl,
  RailFooterControls: RailFooterControlsImpl,
  useSendMode: useDesignSendMode,
  SETTINGS_DEFAULT_SECTION: "account" as SettingsSectionId,
  isSettingsSectionId: previewIsSettingsSectionId,
} satisfies SettingsModule;

export const SettingsDialog = impl.SettingsDialog;
export const ProfileMenu = impl.ProfileMenu;
export const SettingsGear = impl.SettingsGear;
export const RailFooterControls = impl.RailFooterControls;
export const useSendMode = impl.useSendMode;
export const SETTINGS_DEFAULT_SECTION = impl.SETTINGS_DEFAULT_SECTION;
export const isSettingsSectionId = impl.isSettingsSectionId;
