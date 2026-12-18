/* Preview team roster for the Teams message layout.
 * Pure metadata; no RPC. Unknown users fall back to a solo team so only
 * messages from self render on the right. */

export type TeamId = "design" | "engineering" | "product" | "quality";

export const TEAM_LABELS: Record<TeamId, string> = {
  design: "Design",
  engineering: "Engineering",
  product: "Product",
  quality: "Quality",
};

const TEAM_BY_USER: Record<string, TeamId> = {
  alex: "design",
  maya: "design",
  sofia: "design",
  ines: "design",
  jonas: "engineering",
  theo: "engineering",
  daniel: "engineering",
  marcus: "engineering",
  kenji: "engineering",
  priya: "product",
  lena: "quality",
};

/** Team id for a known roster member; unknown users map to their own team. */
export function teamForUser(userId: string): string {
  return TEAM_BY_USER[userId] ?? `user:${userId}`;
}

/** Display label for a team id, or null for solo/unknown teams. */
export function teamLabelFor(teamId: string): string | null {
  return TEAM_LABELS[teamId as TeamId] ?? null;
}

/** True when both users share a team (self always shares its own side). */
export function onSameTeam(userId: string, currentUserId: string): boolean {
  return userId === currentUserId || teamForUser(userId) === teamForUser(currentUserId);
}

/** Visual side in Teams layout: own team right, everyone else left. */
export function teamSideFor(
  userId: string,
  currentUserId: string,
): "right" | "left" {
  return onSameTeam(userId, currentUserId) ? "right" : "left";
}
