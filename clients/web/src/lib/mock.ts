/* Deterministic mock data for the PC chat preview. */

import type {
  AuditEntry,
  ChannelOverrideTarget,
  MemberPresence,
  OverrideValue,
  PermissionGroup,
  PermissionId,
  RoleDefinition,
  RoleId,
  RoleTone,
  WorkspaceGeneralSettings,
  WorkspaceInvite,
  WorkspaceMember,
  WorkspaceRole,
} from "./permissions";

export type Presence = "online" | "away" | "busy" | "offline";

export type User = {
  id: string;
  name: string;
  handle: string;
  initials: string;
  color: string;
  presence: Presence;
  role?: string;
};

export const currentUser: User = {
  id: "alex",
  name: "Alex Kim",
  handle: "alex",
  initials: "AK",
  color: "#3b5bdb",
  presence: "online",
  role: "Design lead",
};

export const users: User[] = [
  currentUser,
  {
    id: "maya",
    name: "Maya Chen",
    handle: "maya",
    initials: "MC",
    color: "#c2255c",
    presence: "online",
    role: "Design systems",
  },
  {
    id: "jonas",
    name: "Jonas Berg",
    handle: "jonas",
    initials: "JB",
    color: "#0b7285",
    presence: "online",
    role: "Staff engineer",
  },
  {
    id: "priya",
    name: "Priya Nair",
    handle: "priya",
    initials: "PN",
    color: "#6741d9",
    presence: "away",
    role: "Product manager",
  },
  {
    id: "theo",
    name: "Theo Lindqvist",
    handle: "theo",
    initials: "TL",
    color: "#d9480f",
    presence: "online",
    role: "Frontend",
  },
  {
    id: "sofia",
    name: "Sofia Almeida",
    handle: "sofia",
    initials: "SA",
    color: "#2b8a3e",
    presence: "busy",
    role: "Motion design",
  },
  {
    id: "daniel",
    name: "Daniel Okafor",
    handle: "daniel",
    initials: "DO",
    color: "#495057",
    presence: "offline",
    role: "Platform",
  },
  {
    id: "lena",
    name: "Lena Fischer",
    handle: "lena",
    initials: "LF",
    color: "#862e9c",
    presence: "online",
    role: "Quality",
  },
  {
    id: "marcus",
    name: "Marcus Webb",
    handle: "marcus",
    initials: "MW",
    color: "#c92a2a",
    presence: "offline",
    role: "Infrastructure",
  },
  {
    id: "ines",
    name: "Inés Duarte",
    handle: "ines",
    initials: "ID",
    color: "#0c8599",
    presence: "online",
    role: "Research",
  },
  {
    id: "kenji",
    name: "Kenji Sato",
    handle: "kenji",
    initials: "KS",
    color: "#b45309",
    presence: "busy",
    role: "iOS",
  },
  {
    id: "ada",
    name: "Ada Nowak",
    handle: "ada",
    initials: "AN",
    color: "#5f3dc4",
    presence: "away",
    role: "Documentation",
  },
];

export const getUser = (id: string): User =>
  users.find((user) => user.id === id) ?? currentUser;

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

export type Attachment = {
  id: string;
  kind: "image" | "file" | "voice";
  name: string;
  size?: string;
  duration?: string;
  tone?: "indigo" | "jade" | "amber" | "rose" | "slate";
};

export type Reaction = {
  emoji: string;
  count: number;
  mine?: boolean;
};

export type Message = {
  id: string;
  roomId: string;
  authorId: string;
  text: string;
  ts: string;
  grouped?: boolean;
  edited?: boolean;
  pending?: boolean;
  failed?: boolean;
  deleted?: boolean;
  replyTo?: { authorId: string; text: string };
  reactions?: Reaction[];
  attachments?: Attachment[];
  threadCount?: number;
  threadLastAt?: string;
};

export const primaryThreadParentId = "m-design-07";

export const messagesByRoom: Record<string, Message[]> = {
  design: [
    {
      id: "m-design-01",
      roomId: "design",
      authorId: "maya",
      text: "Morning. I pushed the new surface scale to the preview branch — the rail is one step deeper now, so the main panel breathes a little more.",
      ts: "09:02",
    },
    {
      id: "m-design-02",
      roomId: "design",
      authorId: "maya",
      text: "Curious whether the hover state on sidebar items still reads at 13.5px.",
      ts: "09:03",
      grouped: true,
    },
    {
      id: "m-design-03",
      roomId: "design",
      authorId: "alex",
      text: "@Maya Chen the rail contrast is better. Sidebar hover is subtle but visible — let's keep it.",
      ts: "09:07",
    },
    {
      id: "m-design-04",
      roomId: "design",
      authorId: "theo",
      text: "The only snag: `--surface-3` is doing double duty for inputs and active rows. Can we split tokens before we freeze?",
      ts: "09:12",
      replyTo: {
        authorId: "maya",
        text: "the rail is one step deeper now, so the main panel breathes a little more.",
      },
    },
    {
      id: "m-design-05",
      roomId: "design",
      authorId: "jonas",
      text: "On the sync side, I measured paint at 4.1 ms with 20k rooms in IndexedDB. No jank in the rail.",
      ts: "09:15",
    },
    {
      id: "m-design-06",
      roomId: "design",
      authorId: "alex",
      text: "Good. Latency budget stays at 16 ms; if we cross it, we cut the avatar stagger first, not the token system.",
      ts: "09:18",
      reactions: [
        { emoji: "👍", count: 3, mine: true },
        { emoji: "🎯", count: 2 },
      ],
    },
    {
      id: "m-design-07",
      roomId: "design",
      authorId: "sofia",
      text: "Motion study for the unread badge: 180 ms settle, 80 ms stagger. It should feel calm, not sleepy.",
      ts: "09:23",
      attachments: [
        {
          id: "att-badge-motion",
          kind: "image",
          name: "badge-motion-study.png",
          size: "1.2 MB",
          tone: "indigo",
        },
      ],
      threadCount: 4,
      threadLastAt: "10:05",
    },
    {
      id: "m-design-08",
      roomId: "design",
      authorId: "maya",
      text: "Agreed. `--surface-inset` can own wells; active rows can use `--surface-3`.",
      ts: "09:27",
      replyTo: {
        authorId: "theo",
        text: "Can we split tokens before we freeze?",
      },
    },
    {
      id: "m-design-09",
      roomId: "design",
      authorId: "priya",
      text: "@Alex Kim scope check for Friday: can the preview include the release notes room and the palette switcher? That is the demo path.",
      ts: "09:31",
      attachments: [
        {
          id: "att-scope-voice",
          kind: "voice",
          name: "scope-check.m4a",
          duration: "0:32",
          tone: "amber",
        },
      ],
    },
    {
      id: "m-design-10",
      roomId: "design",
      authorId: "alex",
      text: "Yes. Discord, Slack and Linear are all live; latency numbers and the token sheet ship together.",
      ts: "09:34",
      edited: true,
    },
    {
      id: "m-design-11",
      roomId: "design",
      authorId: "lena",
      text: "Contrast audit attached. Tertiary text lands at 4.6:1 on surface-1; no misses in the dark set.",
      ts: "09:41",
      attachments: [
        {
          id: "att-contrast-audit",
          kind: "file",
          name: "contrast-audit.csv",
          size: "38 KB",
          tone: "jade",
        },
      ],
    },
    {
      id: "m-design-12",
      roomId: "design",
      authorId: "alex",
      text: "Pulling the focus-ring fix in now — tab order through the composer should be clean.",
      ts: "09:44",
      pending: true,
    },
    {
      id: "m-design-13",
      roomId: "design",
      authorId: "alex",
      text: "And the dark accent tests pass at 4.8:1.",
      ts: "09:45",
      failed: true,
    },
    {
      id: "m-design-14",
      roomId: "design",
      authorId: "maya",
      text: "This message was deleted.",
      ts: "09:47",
      deleted: true,
    },
    {
      id: "m-design-15",
      roomId: "design",
      authorId: "jonas",
      text: "Release candidate is green: build 2194, latency p95 38 ms end-to-end.",
      ts: "09:56",
      reactions: [{ emoji: "✅", count: 4, mine: true }],
    },
    {
      id: "m-design-16",
      roomId: "design",
      authorId: "ines",
      text: "@Maya Chen @Alex Kim five usability sessions done. Everyone found the palette switcher; nobody noticed the theme flash. That is a win.",
      ts: "10:01",
    },
  ],
  general: [
    {
      id: "m-general-01",
      roomId: "general",
      authorId: "priya",
      text: "Reminder: demo on Friday at 15:00. The preview link is pinned in #announcements.",
      ts: "08:40",
      threadCount: 3,
      threadLastAt: "11:20",
    },
    {
      id: "m-general-02",
      roomId: "general",
      authorId: "marcus",
      text: "Builds are clean after last night's cache reset. No stale chunks in preview.",
      ts: "08:55",
    },
    {
      id: "m-general-03",
      roomId: "general",
      authorId: "ada",
      text: "I added a short “how to read the tokens” page to the docs. Start with surface, then text, then accent.",
      ts: "09:20",
    },
    {
      id: "m-general-04",
      roomId: "general",
      authorId: "sofia",
      text: "New Bricolage specimen is in Figma if anyone needs display weights for the release notes.",
      ts: "09:48",
    },
  ],
  engineering: [
    {
      id: "m-eng-01",
      roomId: "engineering",
      authorId: "jonas",
      text: "Merged the streaming subscription backpressure fix. p99 is flat under load.",
      ts: "08:30",
      threadCount: 6,
      threadLastAt: "11:42",
    },
    {
      id: "m-eng-02",
      roomId: "engineering",
      authorId: "daniel",
      text: "Postgres migration 0042 is applied on staging only. Do not run it locally until the WAL cutover.",
      ts: "08:52",
    },
    {
      id: "m-eng-03",
      roomId: "engineering",
      authorId: "theo",
      text: "The composer now keeps drafts per room. Storage keys are namespaced, so the preview no longer bleeds state between rooms.",
      ts: "09:10",
    },
    {
      id: "m-eng-04",
      roomId: "engineering",
      authorId: "lena",
      text: "Regression suite is green, including the 20k-room scroll test. Frame time holds at 16.7 ms.",
      ts: "09:35",
    },
    {
      id: "m-eng-05",
      roomId: "engineering",
      authorId: "marcus",
      text: "Rolling the preview deploy now; I will post the URL when the health checks settle.",
      ts: "09:58",
    },
  ],
  releases: [
    {
      id: "m-release-01",
      roomId: "releases",
      authorId: "ada",
      text: "Changelog 0.9.4: calm palette transitions, per-room drafts, cleaner focus rings.",
      ts: "08:15",
    },
    {
      id: "m-release-02",
      roomId: "releases",
      authorId: "marcus",
      text: "Build 2194 deployed to preview. Latency p95 38 ms; bundle delta +1.8 kB.",
      ts: "09:57",
      reactions: [{ emoji: "🚀", count: 5 }],
    },
  ],
  announcements: [
    {
      id: "m-announce-01",
      roomId: "announcements",
      authorId: "priya",
      text: "Design preview demo — Friday 15:00, main room. The path is workspace → #design → palette switcher.",
      ts: "08:00",
    },
  ],
  welcome: [
    {
      id: "m-welcome-01",
      roomId: "welcome",
      authorId: "alex",
      text: "Welcome to Chat. Start in #design for the system work, #engineering for shipping, and drop into a voice room if you want to talk it through.",
      ts: "Yesterday",
    },
  ],
  critique: [
    {
      id: "m-critique-01",
      roomId: "critique",
      authorId: "maya",
      text: "Thursday critique: bring one screen, one tension, and one question. No decks.",
      ts: "Yesterday",
    },
  ],
  backend: [
    {
      id: "m-backend-01",
      roomId: "backend",
      authorId: "daniel",
      text: "Snapshot compaction is stable on staging. WAL replay is under 900 ms for the current corpus.",
      ts: "08:48",
    },
  ],
  "design-critique": [],
  "daily-standup": [],
  "pairing-room": [],
  "dm-maya": [
    {
      id: "m-dm-maya-01",
      roomId: "dm-maya",
      authorId: "maya",
      text: "Do you have five minutes to look at the bubble radius before the review?",
      ts: "09:05",
    },
    {
      id: "m-dm-maya-02",
      roomId: "dm-maya",
      authorId: "alex",
      text: "Yes — 14px outer, 6px inner feels right. The asymmetric corner helps you tell mine from theirs without color.",
      ts: "09:08",
    },
    {
      id: "m-dm-maya-03",
      roomId: "dm-maya",
      authorId: "maya",
      text: "Perfect. Also added a voice note with the motion timing.",
      ts: "09:11",
      attachments: [
        {
          id: "att-voice-motion",
          kind: "voice",
          name: "bubble-motion.m4a",
          duration: "0:24",
          tone: "rose",
        },
      ],
    },
  ],
  "dm-jonas": [],
  "dm-priya": [],
  "dm-sofia": [],
  "dm-theo": [],
};

export const threadReplies: Record<string, Message[]> = {
  [primaryThreadParentId]: [
    {
      id: "m-thread-01",
      roomId: "design",
      authorId: "priya",
      text: "The stagger feels calm. Does the badge settle before the message row?",
      ts: "09:36",
    },
    {
      id: "m-thread-02",
      roomId: "design",
      authorId: "sofia",
      text: "It settles 80 ms after, so the eye lands on the count.",
      ts: "09:42",
    },
    {
      id: "m-thread-03",
      roomId: "design",
      authorId: "alex",
      text: "Ship it. Reduce to 60 ms if the list is over 200 rows.",
      ts: "09:51",
    },
    {
      id: "m-thread-04",
      roomId: "design",
      authorId: "maya",
      text: "Captured in the motion spec; marking this resolved.",
      ts: "10:05",
    },
  ],
  "m-eng-01": [
    {
      id: "m-thread-eng-01",
      roomId: "engineering",
      authorId: "daniel",
      text: "Can you share the p99 chart? I want to see the tail after 10k streams.",
      ts: "10:12",
    },
    {
      id: "m-thread-eng-02",
      roomId: "engineering",
      authorId: "jonas",
      text: "Posted it in the thread: flat at 42 ms with 10k concurrent streams.",
      ts: "11:42",
    },
  ],
};

export type ThreadSummary = {
  id: string;
  roomId: string;
  parentMessageId: string;
  title: string;
  authorId: string;
  lastReplyAuthorId: string;
  replyCount: number;
  lastReplyAt: string;
  unread?: boolean;
  snippet: string;
};

export const threads: ThreadSummary[] = [
  {
    id: "thread-motion",
    roomId: "design",
    parentMessageId: primaryThreadParentId,
    title: "Unread badge motion",
    authorId: "sofia",
    lastReplyAuthorId: "maya",
    replyCount: 4,
    lastReplyAt: "10:05",
    unread: true,
    snippet: "It settles 80 ms after, so the eye lands on the count.",
  },
  {
    id: "thread-surface-tokens",
    roomId: "design",
    parentMessageId: "m-design-04",
    title: "Splitting surface tokens",
    authorId: "theo",
    lastReplyAuthorId: "alex",
    replyCount: 2,
    lastReplyAt: "10:12",
    snippet: "Keep --surface-3 for active rows; wells get --surface-inset.",
  },
  {
    id: "thread-demo",
    roomId: "general",
    parentMessageId: "m-general-01",
    title: "Demo run-through",
    authorId: "priya",
    lastReplyAuthorId: "marcus",
    replyCount: 3,
    lastReplyAt: "11:20",
    snippet: "I can take the first five minutes and hand over at the palette switcher.",
  },
  {
    id: "thread-backpressure",
    roomId: "engineering",
    parentMessageId: "m-eng-01",
    title: "Backpressure numbers",
    authorId: "jonas",
    lastReplyAuthorId: "daniel",
    replyCount: 6,
    lastReplyAt: "11:42",
    unread: true,
    snippet: "p99 is flat at 42 ms with 10k concurrent streams.",
  },
  {
    id: "thread-contrast",
    roomId: "design",
    parentMessageId: "m-design-11",
    title: "Contrast audit follow-up",
    authorId: "lena",
    lastReplyAuthorId: "maya",
    replyCount: 5,
    lastReplyAt: "10:30",
    unread: true,
    snippet: "Bumping tertiary one step fixed the last two labels without flattening the hierarchy.",
  },
  {
    id: "thread-release-notes",
    roomId: "engineering",
    parentMessageId: "m-eng-05",
    title: "Preview deploy checklist",
    authorId: "marcus",
    lastReplyAuthorId: "theo",
    replyCount: 3,
    lastReplyAt: "10:18",
    snippet: "Health checks settled; the frames are clean on the 20k-room test.",
  },
];

export type SearchResult = {
  id: string;
  roomId: string;
  roomName: string;
  authorId: string;
  text: string;
  ts: string;
};

export const searchResults: SearchResult[] = [
  {
    id: "search-01",
    roomId: "design",
    roomName: "design",
    authorId: "maya",
    text: "The rail uses surface-0 now; the main panel is surface-1. Hover stays quiet.",
    ts: "Today · 09:02",
  },
  {
    id: "search-02",
    roomId: "design",
    roomName: "design",
    authorId: "theo",
    text: "Split --surface-3 before we freeze; inputs and active rows should not share a token.",
    ts: "Today · 09:12",
  },
  {
    id: "search-03",
    roomId: "engineering",
    roomName: "engineering",
    authorId: "jonas",
    text: "Paint is 4.1 ms with 20k rooms; the scroll stays at 60 fps.",
    ts: "Today · 09:15",
  },
  {
    id: "search-04",
    roomId: "releases",
    roomName: "releases",
    authorId: "marcus",
    text: "Release candidate 2194 is deployed to preview; latency p95 is 38 ms.",
    ts: "Today · 09:57",
  },
  {
    id: "search-05",
    roomId: "general",
    roomName: "general",
    authorId: "priya",
    text: "Demo Friday at 15:00; the path is workspace → #design → palette switcher.",
    ts: "Today · 08:40",
  },
  {
    id: "search-06",
    roomId: "releases",
    roomName: "releases",
    authorId: "ada",
    text: "Changelog: calm palette transitions, per-room drafts, cleaner focus rings.",
    ts: "Today · 08:15",
  },
  {
    id: "search-07",
    roomId: "dm-maya",
    roomName: "Maya Chen",
    authorId: "maya",
    text: "14px outer, 6px inner; the asymmetric corner is intentional.",
    ts: "Today · 09:08",
  },
  {
    id: "search-08",
    roomId: "design",
    roomName: "design",
    authorId: "lena",
    text: "Contrast audit is clean; tertiary text sits at 4.6:1 on surface-1.",
    ts: "Today · 09:41",
  },
  {
    id: "search-09",
    roomId: "general",
    roomName: "general",
    authorId: "sofia",
    text: "Bricolage for display, Geist for body; mono only for keys and IDs.",
    ts: "Today · 09:48",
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

/* ------------------------------------------------------------------ */
/* Workspace settings mock data (General, Members, Roles, Audit)        */
/* ------------------------------------------------------------------ */

export const mockWorkspace: WorkspaceGeneralSettings = {
  name: "Chat Studio",
  icon: "C",
  domain: "chat-studio",
  inviteCode: "7F3A-K9Q2",
};

export const mockWorkspaceMembers: WorkspaceMember[] = [
  {
    id: "alex",
    name: "Alex Kim",
    handle: "alex",
    title: "Design lead",
    presence: "online",
    role: "owner",
    joinedAt: "Dec 1, 2026",
  },
  {
    id: "maya",
    name: "Maya Chen",
    handle: "maya",
    title: "Design systems",
    presence: "online",
    role: "admin",
    joinedAt: "Dec 1, 2026",
  },
  {
    id: "jonas",
    name: "Jonas Berg",
    handle: "jonas",
    title: "Staff engineer",
    presence: "online",
    role: "moderator",
    joinedAt: "Dec 2, 2026",
  },
  {
    id: "priya",
    name: "Priya Nair",
    handle: "priya",
    title: "Product manager",
    presence: "idle",
    role: "member",
    joinedAt: "Dec 3, 2026",
  },
  {
    id: "theo",
    name: "Theo Lindqvist",
    handle: "theo",
    title: "Frontend",
    presence: "online",
    role: "member",
    joinedAt: "Dec 4, 2026",
  },
  {
    id: "sofia",
    name: "Sofia Almeida",
    handle: "sofia",
    title: "Motion design",
    presence: "dnd",
    role: "member",
    joinedAt: "Dec 5, 2026",
  },
  {
    id: "daniel",
    name: "Daniel Okafor",
    handle: "daniel",
    title: "Platform",
    presence: "offline",
    role: "member",
    joinedAt: "Dec 8, 2026",
  },
  {
    id: "lena",
    name: "Lena Fischer",
    handle: "lena",
    title: "Quality",
    presence: "online",
    role: "moderator",
    joinedAt: "Dec 9, 2026",
  },
  {
    id: "marcus",
    name: "Marcus Webb",
    handle: "marcus",
    title: "Infrastructure",
    presence: "offline",
    role: "member",
    joinedAt: "Dec 10, 2026",
  },
  {
    id: "ines",
    name: "Inés Duarte",
    handle: "ines",
    title: "Research",
    presence: "online",
    role: "member",
    joinedAt: "Dec 11, 2026",
  },
  {
    id: "kenji",
    name: "Kenji Sato",
    handle: "kenji",
    title: "iOS",
    presence: "dnd",
    role: "guest",
    joinedAt: "Dec 12, 2026",
  },
  {
    id: "ada",
    name: "Ada Nowak",
    handle: "ada",
    title: "Documentation",
    presence: "idle",
    role: "guest",
    joinedAt: "Dec 15, 2026",
  },
];

export const mockWorkspaceInvites: WorkspaceInvite[] = [
  {
    id: "invite-01",
    email: "ravi@studio.example",
    role: "member",
    invitedBy: "Maya Chen",
    at: "Yesterday, 14:05",
  },
  {
    id: "invite-02",
    email: "nora@partner.example",
    role: "guest",
    invitedBy: "Alex Kim",
    at: "Mon, 09:30",
  },
];

export const mockPermissionGroups: PermissionGroup[] = [
  {
    id: "general",
    label: "General",
    description: "Workspace profile, invites and visibility into activity.",
    permissions: [
      {
        id: "workspace.edit",
        label: "Edit workspace profile",
        description: "Change the workspace name, icon, domain and invite link.",
      },
      {
        id: "workspace.invite_link",
        label: "Share invite link",
        description: "Copy and share the workspace invite link with new people.",
      },
      {
        id: "workspace.audit",
        label: "View audit log",
        description: "Open the workspace activity log of role, member and settings changes.",
      },
      {
        id: "workspace.transfer",
        label: "Transfer ownership",
        description: "Hand workspace ownership to another member. Owner-only.",
      },
    ],
  },
  {
    id: "membership",
    label: "Membership",
    description: "Who can see the member list and manage people.",
    permissions: [
      {
        id: "members.view",
        label: "View members",
        description: "See the member directory, roles and pending invites.",
      },
      {
        id: "members.invite",
        label: "Invite members",
        description: "Send mock invites to new people and revoke pending invites.",
      },
      {
        id: "members.manage_roles",
        label: "Change member roles",
        description: "Assign roles such as Moderator, Member or Guest to other members.",
      },
      {
        id: "members.remove",
        label: "Remove members",
        description: "Remove a non-owner member from the workspace.",
      },
    ],
  },
  {
    id: "channels",
    label: "Channels",
    description: "Access, creation and organization of text channels and categories.",
    permissions: [
      {
        id: "channels.access",
        label: "View channels",
        description: "Open channels the role has access to. Channel overrides can allow or deny specific ones.",
      },
      {
        id: "channels.create",
        label: "Create channels",
        description: "Add new text or voice channels to the workspace.",
      },
      {
        id: "channels.manage",
        label: "Manage channels",
        description: "Rename, reorder or archive channels and categories.",
      },
      {
        id: "channels.overrides",
        label: "Manage channel overrides",
        description: "Set per-channel Inherit, Allow or Deny rules for roles.",
      },
    ],
  },
  {
    id: "messages",
    label: "Messages",
    description: "Sending, pinning and moderating conversation content.",
    permissions: [
      {
        id: "messages.send",
        label: "Send messages",
        description: "Post messages and start threads in channels they can view.",
      },
      {
        id: "messages.attach",
        label: "Attach files",
        description: "Upload images, files and voice notes.",
      },
      {
        id: "messages.pin",
        label: "Pin messages",
        description: "Pin or unpin messages in a channel.",
      },
      {
        id: "messages.mention_all",
        label: "Mention everyone",
        description: "Use @everyone and @here notifications.",
      },
      {
        id: "messages.delete_any",
        label: "Delete any message",
        description: "Remove messages written by other people.",
      },
    ],
  },
  {
    id: "voice",
    label: "Voice",
    description: "Joining voice rooms and controlling who can speak.",
    permissions: [
      {
        id: "voice.join",
        label: "Join voice rooms",
        description: "Connect to voice channels they can view.",
      },
      {
        id: "voice.speak",
        label: "Speak",
        description: "Turn on their microphone in a voice room.",
      },
      {
        id: "voice.mute_others",
        label: "Mute others",
        description: "Server-mute or deafen other participants in a voice room.",
      },
      {
        id: "voice.manage_rooms",
        label: "Manage voice rooms",
        description: "Rename or lock voice rooms and move participants between them.",
      },
    ],
  },
  {
    id: "moderation",
    label: "Moderation",
    description: "Keeping the workspace safe for everyone.",
    permissions: [
      {
        id: "moderation.reports",
        label: "Review reports",
        description: "See reported messages and resolve moderation reports.",
      },
      {
        id: "moderation.timeout",
        label: "Timeout members",
        description: "Temporarily stop a member from sending messages or speaking.",
      },
      {
        id: "moderation.kick",
        label: "Kick members",
        description: "Remove a member from the workspace; they can be invited again.",
      },
      {
        id: "moderation.ban",
        label: "Ban members",
        description: "Block someone from rejoining the workspace.",
      },
    ],
  },
];

const ALL_PERMISSIONS: PermissionId[] = mockPermissionGroups.flatMap((group) =>
  group.permissions.map((permission) => permission.id),
);

function grant(...ids: PermissionId[]): Record<PermissionId, boolean> {
  const result = {} as Record<PermissionId, boolean>;
  for (const id of ALL_PERMISSIONS) result[id] = ids.includes(id);
  return result;
}

const roleMeta: Record<RoleId, { label: string; summary: string; tone: RoleTone; locked: boolean }> = {
  owner: {
    label: "Owner",
    summary:
      "Full control of the workspace, including ownership transfer and deletion. There is exactly one Owner.",
    tone: "accent",
    locked: true,
  },
  admin: {
    label: "Admin",
    summary:
      "Runs the workspace day to day: members, roles, channels and moderation. Can't transfer ownership or delete the workspace.",
    tone: "success",
    locked: false,
  },
  moderator: {
    label: "Moderator",
    summary:
      "Keeps conversations healthy: reviews reports, times out members and can view the audit log. No member or role management by default.",
    tone: "warning",
    locked: false,
  },
  member: {
    label: "Member",
    summary:
      "Everyday access: reads channels, sends messages and joins voice. Channel overrides fine-tune access per channel.",
    tone: "neutral",
    locked: false,
  },
  guest: {
    label: "Guest",
    summary:
      "Limited access. Channel overrides decide which channels a Guest can open; everything else inherits from the role.",
    tone: "neutral",
    locked: false,
  },
};

export const mockRoles: Record<RoleId, RoleDefinition> = {
  owner: {
    id: "owner",
    ...roleMeta.owner,
    permissions: grant(...ALL_PERMISSIONS),
  },
  admin: {
    id: "admin",
    ...roleMeta.admin,
    permissions: grant(
      "workspace.edit",
      "workspace.invite_link",
      "workspace.audit",
      "members.view",
      "members.invite",
      "members.manage_roles",
      "members.remove",
      "channels.access",
      "channels.create",
      "channels.manage",
      "channels.overrides",
      "messages.send",
      "messages.attach",
      "messages.pin",
      "messages.mention_all",
      "messages.delete_any",
      "voice.join",
      "voice.speak",
      "voice.mute_others",
      "voice.manage_rooms",
      "moderation.reports",
      "moderation.timeout",
      "moderation.kick",
      "moderation.ban",
    ),
  },
  moderator: {
    id: "moderator",
    ...roleMeta.moderator,
    permissions: grant(
      "workspace.invite_link",
      "workspace.audit",
      "members.view",
      "channels.access",
      "messages.send",
      "messages.attach",
      "messages.pin",
      "messages.mention_all",
      "messages.delete_any",
      "voice.join",
      "voice.speak",
      "voice.mute_others",
      "moderation.reports",
      "moderation.timeout",
      "moderation.kick",
    ),
  },
  member: {
    id: "member",
    ...roleMeta.member,
    permissions: grant(
      "workspace.invite_link",
      "members.view",
      "channels.access",
      "messages.send",
      "messages.attach",
      "messages.pin",
      "voice.join",
      "voice.speak",
    ),
  },
  guest: {
    id: "guest",
    ...roleMeta.guest,
    permissions: grant("channels.access", "messages.send", "voice.join"),
  },
};

export const mockOverrideTargets: ChannelOverrideTarget[] = [
  { id: "announcements", label: "#announcements", kind: "channel" },
  { id: "general", label: "#general", kind: "channel" },
  { id: "design", label: "#design", kind: "channel" },
  { id: "critique", label: "#critique", kind: "channel" },
  { id: "engineering", label: "#engineering", kind: "channel" },
  { id: "backend", label: "#backend", kind: "channel" },
  { id: "design-critique", label: "design critique", kind: "voice" },
  { id: "daily-standup", label: "daily standup", kind: "voice" },
  { id: "info", label: "Information", kind: "category" },
  { id: "design-cat", label: "Design", kind: "category" },
  { id: "engineering-cat", label: "Engineering", kind: "category" },
];

export const mockChannelOverrides: Record<string, OverrideValue> = {
  "guest:announcements": "allow",
  "guest:general": "deny",
  "guest:design": "deny",
  "guest:engineering": "deny",
};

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
