/* Shared types for the LabStickers picker demo and its extracted panels. */
import type { Icon } from "~/components/Icon";

export type PickerTabId = "emoji" | "stickers" | "custom" | "custom_stickers";
export type PackScope = "builtin" | "workspace";
export type IconName = Parameters<typeof Icon>[0]["name"];

export interface DemoSticker {
  id: string;
  label: string;
  glyph: string;
  keywords: readonly string[];
}

export interface DemoPack {
  id: string;
  name: string;
  stickers: readonly DemoSticker[];
}

export interface SearchHit {
  key: string;
  glyph: string;
  label: string;
  kind: "emoji" | "sticker" | "custom";
}
