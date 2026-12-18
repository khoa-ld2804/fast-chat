import type { RoleId } from "~/core/permissions";

export interface ActorNotice {
  tone: "info" | "warning" | "locked";
  title: string;
  message: string;
}

/** Banner explaining what the previewed role may do in the permission editor. */
export const actorNoticeFor = (
  actorRole: RoleId,
  canEdit: boolean,
): ActorNotice | null => {
  if (actorRole === "owner") return null;
  if (actorRole === "admin") {
    return canEdit
      ? {
          tone: "info",
          title: "Editing as Admin",
          message:
            "Admins can edit Moderator, Member and Guest roles and overrides. The Admin role and Owner role are locked for Admins.",
        }
      : {
          tone: "warning",
          title: "Admin editing is turned off",
          message:
            "The “Change member roles” permission is off for Admins, so this view is read-only. Switch to Owner or turn the permission back on to edit.",
        };
  }
  if (actorRole === "moderator") {
    return {
      tone: "warning",
      title: "Read-only preview",
      message:
        "Moderators can review roles, permissions and channel overrides, but only Owners and Admins can edit them. Switch the preview role to Owner or Admin to make changes.",
    };
  }
  if (actorRole === "member") {
    return {
      tone: "locked",
      title: "Restricted preview",
      message:
        "You're previewing Member. Roles, permissions and overrides are read-only and editing is restricted to Owners and Admins. Switch to Owner or Admin to try changes.",
    };
  }
  return {
    tone: "locked",
    title: "Restricted preview",
    message:
      "You're previewing Guest. Roles, permissions and overrides are read-only, and most workspace controls are hidden for Guests. Switch to Owner or Admin to try changes.",
  };
};
