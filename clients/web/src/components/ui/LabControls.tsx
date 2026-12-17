import { component$, useSignal } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Button } from "./Button";
import { Dropdown, type DropdownItem } from "./Dropdown";
import { IconButton } from "./IconButton";
import { Kbd, KbdGroup } from "./Kbd";
import { SegmentedControl } from "./SegmentedControl";
import { Switch } from "./Switch";
import { Tabs, type TabItem } from "./Tabs";
import { Tooltip } from "./Tooltip";
import { DemoRow, LabSection, Specimen } from "./LabShell";

const TAB_ITEMS: TabItem[] = [
  { id: "overview", label: "Overview", count: 24 },
  { id: "members", label: "Members", count: 8 },
  { id: "pins", label: "Pins", count: 3 },
  { id: "files", label: "Files" },
];

const TAB_NOTES: Record<string, string> = {
  overview: "Room topic, recent activity and member highlights live on this tab.",
  members: "Eight people are in #design-review. Two are admins.",
  pins: "Three pinned messages, newest first. Pins stay after the room is archived.",
  files: "Shared files from the last 90 days, grouped by uploader.",
};

const DENSITY_NOTES: Record<string, string> = {
  compact: "Compact · 36px rows, tighter gaps, more messages per screen.",
  comfortable: "Comfortable · 44px rows, roomier padding, easier scanning.",
};

const FILTER_OPTIONS = [
  { value: "all", label: "All" },
  { value: "unread", label: "Unread" },
  { value: "mentions", label: "Mentions" },
];

const ROOM_MENU: DropdownItem[] = [
  { id: "read", label: "Mark as read", icon: "check-check", shortcut: "⇧ E" },
  { id: "mute", label: "Mute room", icon: "bell" },
  { id: "pin", label: "Pin to top", icon: "pin" },
  { id: "copy", label: "Copy room link", icon: "copy" },
  { id: "leave", label: "Leave room", icon: "log-out", danger: true },
];

const ROOM_MENU_LABELS: Record<string, string> = {
  read: "Mark as read",
  mute: "Mute room",
  pin: "Pin to top",
  copy: "Copy room link",
  leave: "Leave room",
};

const SORT_MENU: DropdownItem[] = [
  { id: "recent", label: "Most recent", icon: "list-filter" },
  { id: "unread", label: "Most unread", icon: "message-square" },
  { id: "mentions", label: "Mentions first", icon: "at-sign" },
  { id: "alpha", label: "Alphabetical", icon: "arrow-down" },
];

const SHORTCUTS: Array<{ keys: string[]; label: string; size?: "sm" | "md" }> = [
  { keys: ["⌘", "K"], label: "Search rooms and people" },
  { keys: ["⌘", "/"], label: "Show keyboard shortcuts" },
  { keys: ["Esc"], label: "Dismiss menu or dialog", size: "md" },
  { keys: ["⇧", "Enter"], label: "New line in composer" },
  { keys: ["Enter"], label: "Send message" },
];

/** 02 — Buttons, icon buttons, switches, tabs, segmented control, menus, tooltips and keys. */
export const LabControls = component$(() => {
  const lastClick = useSignal("");
  const pinned = useSignal(true);
  const activeTab = useSignal("overview");
  const density = useSignal("comfortable");
  const menuPick = useSignal("");

  return (
    <LabSection
      id="controls"
      index="02"
      title="Buttons & controls"
      intro="Actions are ranked by tone: one primary per view, secondary and subtle for supporting work, ghost for dense toolbars, danger for anything destructive. Controls share a 36px default height and a visible focus ring."
    >
      <Specimen
        label="button"
        caption="Five tones, three heights. Icon and loading states keep the label width steady."
      >
        <div class="flex flex-col gap-3.5">
          <DemoRow label="Tone">
            <Button
              variant="primary"
              onClick$={() => {
                lastClick.value = "Primary";
              }}
            >
              Primary
            </Button>
            <Button
              variant="secondary"
              onClick$={() => {
                lastClick.value = "Secondary";
              }}
            >
              Secondary
            </Button>
            <Button
              variant="subtle"
              onClick$={() => {
                lastClick.value = "Subtle";
              }}
            >
              Subtle
            </Button>
            <Button
              variant="ghost"
              onClick$={() => {
                lastClick.value = "Ghost";
              }}
            >
              Ghost
            </Button>
            <Button
              variant="danger"
              onClick$={() => {
                lastClick.value = "Danger";
              }}
            >
              Danger
            </Button>
          </DemoRow>
          <DemoRow label="Size">
            <Button
              size="sm"
              onClick$={() => {
                lastClick.value = "Small · 32px";
              }}
            >
              Small · 32
            </Button>
            <Button
              onClick$={() => {
                lastClick.value = "Medium · 36px";
              }}
            >
              Medium · 36
            </Button>
            <Button
              size="lg"
              onClick$={() => {
                lastClick.value = "Large · 40px";
              }}
            >
              Large · 40
            </Button>
          </DemoRow>
          <DemoRow label="State">
            <Button disabled>Disabled</Button>
            <Button loading>Sending</Button>
            <Button variant="secondary">
              <Icon name="plus" size={15} />
              New message
            </Button>
            <Button variant="subtle" disabled>
              <Icon name="lock" size={14} />
              Locked
            </Button>
          </DemoRow>
          <p class="pl-16 font-mono text-[11px] text-[var(--text-tertiary)]" aria-live="polite">
            {lastClick.value ? `Clicked · ${lastClick.value}` : "Click a button — the last label shows here."}
          </p>
        </div>
      </Specimen>

      <Specimen
        label="icon-button"
        caption="Always labelled for assistive tech. Hover shows the tooltip; the pin button toggles its pressed state."
      >
        <div class="flex flex-wrap items-center gap-1.5">
          <Tooltip
            content="Search messages"
            class="max-sm:[&>[role=tooltip]]:left-0 max-sm:[&>[role=tooltip]]:translate-x-0"
          >
            <IconButton label="Search messages" variant="subtle">
              <Icon name="search" size={17} />
            </IconButton>
          </Tooltip>
          <Tooltip content={pinned.value ? "Unpin room" : "Pin room"}>
            <IconButton
              label="Pin room"
              active={pinned.value}
              onClick$={() => {
                pinned.value = !pinned.value;
              }}
            >
              <Icon name="pin" size={17} />
            </IconButton>
          </Tooltip>
          <Tooltip content="Room settings">
            <IconButton label="Room settings">
              <Icon name="settings" size={17} />
            </IconButton>
          </Tooltip>
          <Tooltip content="More actions">
            <IconButton label="More actions">
              <Icon name="more-horizontal" size={17} />
            </IconButton>
          </Tooltip>
          <Tooltip content="Delete message">
            <IconButton label="Delete message" variant="danger">
              <Icon name="trash-2" size={17} />
            </IconButton>
          </Tooltip>
          <Tooltip content="Unavailable while offline">
            <IconButton label="Start call" variant="subtle" disabled>
              <Icon name="phone" size={17} />
            </IconButton>
          </Tooltip>
        </div>
        <p class="mt-3 font-mono text-[11px] text-[var(--text-tertiary)]">
          subtle · toggled (pressed={String(pinned.value)}) · ghost · danger · disabled
        </p>
      </Specimen>

      <Specimen
        label="switch"
        caption="Takes effect immediately — no save button. The whole row is the hit target."
      >
        <div class="grid gap-x-8 gap-y-4 sm:grid-cols-2">
          <Switch
            defaultChecked
            label="Show typing indicators"
            description="See when someone is composing in a room."
          />
          <Switch
            label="Play notification sound"
            description="A soft chime for mentions and direct messages."
          />
          <Switch
            disabled
            label="Read receipts"
            description="Managed by your workspace admin."
          />
          <Switch size="sm" defaultChecked label="Compact message list" class="self-start" />
        </div>
      </Specimen>

      <Specimen
        label="tabs"
        caption="Underlined tabs switch panels in place. Counts show unread or total items per tab."
      >
        <Tabs
          items={TAB_ITEMS}
          value={activeTab.value}
          aria-label="Room details"
          onChange$={(id) => {
            activeTab.value = id;
          }}
        />
        <div class="mt-3.5 rounded-[var(--radius-md)] bg-[var(--surface-inset)] px-3.5 py-3">
          <p class="font-mono text-[11px] text-[var(--text-tertiary)]">tab · {activeTab.value}</p>
          <p class="mt-1 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
            {TAB_NOTES[activeTab.value]}
          </p>
        </div>
      </Specimen>

      <Specimen
        label="segmented"
        caption="Two or three mutually exclusive views on a recessed track. Use tabs for content, segmented control for display options."
      >
        <div class="flex flex-col gap-3.5">
          <div class="flex flex-wrap items-center gap-3">
            <SegmentedControl
              options={[
                { value: "compact", label: "Compact" },
                { value: "comfortable", label: "Comfortable" },
              ]}
              value={density.value}
              aria-label="Message density"
              onChange$={(value) => {
                density.value = value;
              }}
            />
            <span class="text-[12.5px] text-[var(--text-secondary)]">
              {DENSITY_NOTES[density.value]}
            </span>
          </div>
          <SegmentedControl
            size="sm"
            fullWidth
            options={FILTER_OPTIONS}
            defaultValue="unread"
            aria-label="Filter conversations"
            class="max-w-[300px]"
          />
        </div>
      </Specimen>

      <Specimen
        label="dropdown"
        caption="Menu button for secondary actions. Closes on select, outside click and Escape; Escape returns focus to the trigger."
      >
        <div class="flex flex-wrap items-center gap-3">
          <Dropdown
            label="Room options"
            items={ROOM_MENU}
            icon="sliders"
            aria-label="Room options"
            onSelect$={(id) => {
              menuPick.value = ROOM_MENU_LABELS[id] ?? id;
            }}
          />
          <Dropdown label="Sort" items={SORT_MENU} size="sm" align="end" />
        </div>
        <p class="mt-3 font-mono text-[11px] text-[var(--text-tertiary)]" aria-live="polite">
          {menuPick.value ? `Selected · ${menuPick.value}` : "Pick an item — the choice is reported here."}
        </p>
      </Specimen>

      <Specimen
        label="tooltip"
        caption="Short, plain labels. Appears above by default; opens on hover and keyboard focus."
      >
        <div class="flex flex-wrap items-center gap-3">
          <Tooltip
            content="Appears above"
            side="top"
            class="max-sm:[&>[role=tooltip]]:left-0 max-sm:[&>[role=tooltip]]:translate-x-0"
          >
            <Button variant="secondary" size="sm">
              Top
            </Button>
          </Tooltip>
          <Tooltip content="Appears to the right" side="right">
            <Button variant="secondary" size="sm">
              Right
            </Button>
          </Tooltip>
          <Tooltip content="Appears below" side="bottom">
            <Button variant="secondary" size="sm">
              Bottom
            </Button>
          </Tooltip>
          <Tooltip content="Appears to the left" side="left">
            <Button variant="secondary" size="sm">
              Left
            </Button>
          </Tooltip>
          <Tooltip
            content="Command palette"
            class="max-sm:basis-full max-sm:[&>[role=tooltip]]:left-0 max-sm:[&>[role=tooltip]]:translate-x-0"
          >
            <span class="rounded-[var(--radius-sm)] p-0.5 focus-within:outline-2 focus-within:outline-[var(--focus-ring)]">
              <KbdGroup keys={["⌘", "K"]} />
            </span>
          </Tooltip>
        </div>
      </Specimen>

      <Specimen label="kbd" caption="Key caps for shortcuts in menus, empty states and hints.">
        <div class="flex flex-col gap-2.5">
          {SHORTCUTS.map((shortcut) => (
            <div key={shortcut.label} class="flex items-center justify-between gap-4">
              <span class="text-[13px] text-[var(--text-secondary)]">{shortcut.label}</span>
              <KbdGroup keys={shortcut.keys} size={shortcut.size} />
            </div>
          ))}
          <div class="flex items-center justify-between gap-4">
            <span class="text-[13px] text-[var(--text-secondary)]">Open command palette</span>
            <span class="inline-flex items-center gap-1.5">
              <Kbd>⌘</Kbd>
              <span class="text-[11px] text-[var(--text-tertiary)]">then</span>
              <Kbd>P</Kbd>
            </span>
          </div>
        </div>
      </Specimen>
    </LabSection>
  );
});
