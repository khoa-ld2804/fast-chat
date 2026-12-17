import type { AuditEntry } from "../permissions/types";

/* Preview workspace audit log fixture, newest first. */

export const mockAuditLog: AuditEntry[] = [
  {
    id: "audit-06",
    actorId: "alex",
    actor: "Alex Kim",
    action: "Updated workspace profile",
    target: "Chat Studio (chat-studio.chat.preview)",
    at: "Today, 09:12",
    kind: "workspace",
  },
  {
    id: "audit-05",
    actorId: "alex",
    actor: "Alex Kim",
    action: "Changed member role",
    target: "Lena Fischer: Member to Moderator",
    at: "Yesterday, 16:40",
    kind: "role",
  },
  {
    id: "audit-04",
    actorId: "maya",
    actor: "Maya Chen",
    action: "Invited member",
    target: "nora@partner.example as Guest",
    at: "Yesterday, 14:05",
    kind: "member",
  },
  {
    id: "audit-03",
    actorId: "alex",
    actor: "Alex Kim",
    action: "Set channel override",
    target: "Guest, #engineering: Deny",
    at: "Mon, 11:20",
    kind: "override",
  },
  {
    id: "audit-02",
    actorId: "jonas",
    actor: "Jonas Berg",
    action: "Disabled permission",
    target: "Attach files (Guest)",
    at: "Mon, 09:48",
    kind: "permission",
  },
  {
    id: "audit-01",
    actorId: "alex",
    actor: "Alex Kim",
    action: "Created workspace",
    target: "Chat Studio",
    at: "Dec 1, 10:00",
    kind: "workspace",
  },
];
