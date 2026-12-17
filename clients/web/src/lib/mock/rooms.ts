/* Preview rooms, workspaces, notifications and pinned messages. */

import { users } from "./users";

export type RoomKind = "text" | "voice" | "dm" | "announcement";

export type Room = {
  id: string;
  name: string;
  kind: RoomKind;
  topic?: string;
  category?: string;
  unread?: number;
  mentions?: number;
  muted?: boolean;
  memberIds?: string[];
  voiceUserIds?: string[];
};

export const rooms: Room[] = [
  {
    id: "announcements",
    name: "announcements",
    kind: "announcement",
    topic: "Product and release news",
    category: "Information",
    unread: 1,
    memberIds: users.map((user) => user.id),
  },
  {
    id: "welcome",
    name: "welcome",
    kind: "text",
    topic: "Start here, then pick a room",
    category: "Information",
    memberIds: users.map((user) => user.id),
  },
  {
    id: "design",
    name: "design",
    kind: "text",
    topic: "Design system, critique, and interface craft",
    category: "Design",
    unread: 3,
    mentions: 1,
    memberIds: ["alex", "maya", "sofia", "theo", "priya", "ines"],
  },
  {
    id: "critique",
    name: "critique",
    kind: "text",
    topic: "Weekly work-in-progress review",
    category: "Design",
    memberIds: ["alex", "maya", "sofia", "priya"],
  },
  {
    id: "general",
    name: "general",
    kind: "text",
    topic: "Company-wide chatter",
    category: "Engineering",
    unread: 2,
    memberIds: users.map((user) => user.id),
  },
  {
    id: "engineering",
    name: "engineering",
    kind: "text",
    topic: "Architecture, performance, and shipping",
    category: "Engineering",
    unread: 5,
    mentions: 1,
    memberIds: ["alex", "jonas", "daniel", "theo", "lena", "marcus", "kenji"],
  },
  {
    id: "releases",
    name: "releases",
    kind: "text",
    topic: "Builds, deploys, changelogs",
    category: "Engineering",
    memberIds: users.map((user) => user.id),
  },
  {
    id: "backend",
    name: "backend",
    kind: "text",
    topic: "Go services, Postgres, sync",
    category: "Engineering",
    muted: true,
    memberIds: ["jonas", "daniel", "marcus", "lena"],
  },
  {
    id: "design-critique",
    name: "design critique",
    kind: "voice",
    topic: "Live room",
    category: "Voice",
    memberIds: ["alex", "maya", "sofia", "priya"],
    voiceUserIds: ["maya", "sofia", "alex"],
  },
  {
    id: "daily-standup",
    name: "daily standup",
    kind: "voice",
    topic: "09:30 every weekday",
    category: "Voice",
    memberIds: ["alex", "jonas", "theo", "lena"],
    voiceUserIds: ["jonas", "theo"],
  },
  {
    id: "pairing-room",
    name: "pairing room",
    kind: "voice",
    topic: "Open for pairing",
    category: "Voice",
    memberIds: users.map((user) => user.id),
    voiceUserIds: [],
  },
  {
    id: "dm-maya",
    name: "Maya Chen",
    kind: "dm",
    topic: "Direct message",
    category: "Direct Messages",
    unread: 2,
    mentions: 1,
    memberIds: ["alex", "maya"],
  },
  {
    id: "dm-jonas",
    name: "Jonas Berg",
    kind: "dm",
    topic: "Direct message",
    category: "Direct Messages",
    unread: 1,
    memberIds: ["alex", "jonas"],
  },
  {
    id: "dm-priya",
    name: "Priya Nair",
    kind: "dm",
    topic: "Direct message",
    category: "Direct Messages",
    unread: 1,
    mentions: 1,
    memberIds: ["alex", "priya"],
  },
  {
    id: "dm-sofia",
    name: "Sofia Almeida",
    kind: "dm",
    topic: "Direct message",
    category: "Direct Messages",
    unread: 1,
    memberIds: ["alex", "sofia"],
  },
  {
    id: "dm-theo",
    name: "Theo Lindqvist",
    kind: "dm",
    topic: "Direct message",
    category: "Direct Messages",
    memberIds: ["alex", "theo"],
  },
];

export const workspaces: {
  id: string;
  name: string;
  initials: string;
  color: string;
  unread?: boolean;
  active?: boolean;
}[] = [
  {
    id: "chat",
    name: "Chat",
    initials: "C",
    color: "#3b5bdb",
    active: true,
  },
  {
    id: "atlas",
    name: "Atlas",
    initials: "A",
    color: "#0b7285",
    unread: true,
  },
  {
    id: "northstar",
    name: "Northstar",
    initials: "N",
    color: "#6741d9",
  },
  {
    id: "garden",
    name: "Garden",
    initials: "G",
    color: "#2b8a3e",
    unread: true,
  },
];

export const notifications: {
  id: string;
  userId: string;
  roomName: string;
  text: string;
  ts: string;
  unread?: boolean;
}[] = [
  {
    id: "notif-01",
    userId: "maya",
    roomName: "design",
    text: "Maya mentioned you in #design",
    ts: "2m",
    unread: true,
  },
  {
    id: "notif-02",
    userId: "jonas",
    roomName: "engineering",
    text: "Jonas replied in a thread",
    ts: "14m",
    unread: true,
  },
  {
    id: "notif-03",
    userId: "priya",
    roomName: "general",
    text: "Priya: demo moved to 15:00",
    ts: "1h",
  },
  {
    id: "notif-04",
    userId: "lena",
    roomName: "releases",
    text: "Lena posted build 2194 notes",
    ts: "2h",
  },
];

export const pinnedMessages: { id: string; authorId: string; text: string }[] =
  [
    {
      id: "pin-01",
      authorId: "maya",
      text: "Surface scale: rail 0, panel 1, raised 2, hover 3.",
    },
    {
      id: "pin-02",
      authorId: "alex",
      text: "Latency budget: 16 ms interaction, 38 ms p95 end-to-end.",
    },
    {
      id: "pin-03",
      authorId: "sofia",
      text: "Radius: 6 / 10 / 14 / 20. Inner bubble corner is 6.",
    },
  ];
