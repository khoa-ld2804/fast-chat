import type { PresenceStatus } from "~/core/settings";

/** Tailwind dot class per preview presence status. */
export const presenceDot: Record<PresenceStatus, string> = {
  online: "bg-[var(--success)]",
  idle: "bg-[var(--warning)]",
  dnd: "bg-[var(--danger)]",
  offline: "bg-[var(--text-tertiary)]",
};

/** Map account presence onto the shared Avatar presence vocabulary. */
export const avatarPresence = (
  presence: PresenceStatus,
): "online" | "away" | "busy" | "offline" =>
  presence === "idle" ? "away" : presence === "dnd" ? "busy" : presence;
