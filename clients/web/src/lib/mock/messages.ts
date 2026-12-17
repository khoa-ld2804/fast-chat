/* Preview message history, threads and search fixtures. */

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
