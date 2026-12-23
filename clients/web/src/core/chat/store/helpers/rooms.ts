/* Room and workspace derivation helpers: slugs, initials, unread overrides,
 * and category list updates. */
import type {
  ChatCategory,
  ChatRoom,
  ChatRoomKind,
  RoomOverride,
} from "../../types";

export function slugify(value: string, fallback: string): string {
  const slug = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || fallback;
}

export function initialsFor(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return `${words[0]![0] ?? ""}${words[1]![0] ?? ""}`.toUpperCase();
}

export function effectiveOverride(
  room: ChatRoom,
  override: RoomOverride | undefined,
): { unread: number; mentions: number } {
  return {
    unread:
      override?.unread !== undefined ? override.unread : (room.unread ?? 0),
    mentions:
      override?.mentions !== undefined
        ? override.mentions
        : (room.mentions ?? 0),
  };
}

export function categoryLabelForKind(kind: ChatRoomKind): string {
  if (kind === "dm") return "Direct Messages";
  if (kind === "forum") return "Forums";
  if (kind === "document") return "Documents";
  return "Channels";
}

export function categoriesForRooms(rooms: readonly ChatRoom[]): ChatCategory[] {
  const byLabel = new Map<string, ChatRoom[]>();
  for (const room of rooms) {
    const label = categoryLabelForKind(room.kind);
    const list = byLabel.get(label);
    if (list) list.push(room);
    else byLabel.set(label, [room]);
  }
  const order = ["Channels", "Forums", "Documents", "Direct Messages"];
  const categories: ChatCategory[] = [];
  for (const label of order) {
    const matching = byLabel.get(label);
    if (!matching || matching.length === 0) continue;
    categories.push({
      id: `cat-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
      label,
      rooms: matching,
    });
  }
  return categories;
}

export function addRoomToCategories(
  categories: ChatCategory[],
  room: ChatRoom,
): ChatCategory[] {
  const label = categoryLabelForKind(room.kind);
  const idx = categories.findIndex((c) => c.label === label);
  if (idx >= 0) {
    return categories.map((c, i) =>
      i === idx ? { ...c, rooms: [...c.rooms, room] } : c,
    );
  }
  return [
    ...categories,
    { id: `cat-${categories.length}`, label, rooms: [room] },
  ];
}

export function withUpdatedCategories(
  categories: ChatCategory[],
  room: ChatRoom,
): ChatCategory[] {
  return categories.map((category) => {
    if (!category.rooms.some((r) => r.id === room.id)) return category;
    return {
      ...category,
      rooms: category.rooms.map((r) => (r.id === room.id ? room : r)),
    };
  });
}

export function removeRoomFromCategories(
  categories: ChatCategory[],
  roomId: string,
): ChatCategory[] {
  return categories.map((category) => {
    if (!category.rooms.some((r) => r.id === roomId)) return category;
    return {
      ...category,
      rooms: category.rooms.filter((r) => r.id !== roomId),
    };
  });
}
