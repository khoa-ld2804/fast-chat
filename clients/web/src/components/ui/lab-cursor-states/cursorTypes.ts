/** Shared cursor state/shape identifiers and spec-row types for the cursor states lab section. */

export type CursorStateId = "rest" | "hover" | "pressed" | "text" | "disabled";
export type CursorShapeId = "folded" | "pebble";

export type CursorStateSpec = {
  id: CursorStateId;
  label: string;
  hint: string;
  blurb: string;
  swatch: string;
};

export type CursorShapeSpec = {
  id: CursorShapeId;
  label: string;
  meta: string;
};

export type CursorStateMapRow = {
  context: string;
  state: CursorStateId;
  label: string;
  detail: string;
  motion?: boolean;
};
