/** Fixture data and forum demo constants for the forum lab section. */

import type { ForumComment, ForumReaction } from "./forumTypes";

export const REACTION_CHOICES = ["👍", "❤️", "😂", "🎉", "👀", "✅"] as const;

export const POST = {
  title: "How should nested replies feel in a 390px channel?",
  author: "Mina Park",
  time: "2h ago",
  body: "We are prototyping a forum channel for longer threads: tags, reactions and replies that stay readable on a phone. Thoughts on indentation and where nesting should stop?",
  tags: ["design", "mobile", "forum"],
  score: 184,
  pinned: true,
  reactions: [
    { emoji: "👍", count: 24, mine: false },
    { emoji: "🎉", count: 6, mine: false },
    { emoji: "❤️", count: 4, mine: false },
  ] satisfies ForumReaction[],
};

export const ROOTS: ForumComment[] = [
  {
    id: "c-mina",
    author: "Mina Park",
    time: "2h ago",
    body: "Cap visual indentation at three levels. Past that, replies stay flush under the parent with a quiet marker; the thread keeps its shape without squeezing text into a column.",
    score: 48,
    order: 1,
    best: true,
    reactions: [
      { emoji: "👍", count: 10, mine: false },
      { emoji: "❤️", count: 3, mine: false },
      { emoji: "🎉", count: 1, mine: false },
    ],
    replies: [
      {
        id: "c-jonas",
        author: "Jonas Weber",
        time: "1h ago",
        body: "Does the composer still tuck attachments behind the plus?",
        score: 21,
        order: 1,
        reactions: [
          { emoji: "👍", count: 5, mine: false },
          { emoji: "👀", count: 1, mine: false },
        ],
        replies: [
          {
            id: "c-mina-2",
            author: "Mina Park",
            time: "58m ago",
            body: "Yes. Attachments, emoji and mentions stay on the toolbar; everything else sits behind plus.",
            score: 14,
            order: 1,
            reactions: [{ emoji: "👍", count: 4, mine: false }],
            replies: [
              {
                id: "c-priya-deep",
                author: "Priya Nair",
                time: "41m ago",
                body: "Checked at 390 and 360, no overflow.",
                score: 6,
                order: 1,
                reactions: [{ emoji: "👍", count: 2, mine: false }],
              },
            ],
          },
        ],
      },
    ],
  },
  {
    id: "c-tomas",
    author: "Tomás Silva",
    time: "1h ago",
    body: "Should a pinned post sort above everything, or only inside the current filter?",
    score: 17,
    order: 2,
    reactions: [{ emoji: "👍", count: 4, mine: false }],
    replies: [
      {
        id: "c-priya",
        author: "Priya Nair",
        time: "39m ago",
        body: "Inside the current filter, with a quiet pin mark next to the title.",
        score: 11,
        order: 1,
        reactions: [{ emoji: "👍", count: 2, mine: false }],
      },
      {
        id: "c-deleted",
        author: "Deleted user",
        time: "48m ago",
        body: "",
        score: 0,
        order: 2,
        deleted: true,
        replies: [
          {
            id: "c-hana",
            author: "Hana Sato",
            time: "44m ago",
            body: "Inside the filter only. Pins should never jump the sort you picked.",
            score: 9,
            order: 1,
            reactions: [{ emoji: "👍", count: 3, mine: false }],
          },
        ],
      },
    ],
  },
  {
    id: "c-jonas-root",
    author: "Jonas Weber",
    time: "35m ago",
    body: "Small ask: let tags filter the feed straight from the post card.",
    score: 5,
    order: 3,
    reactions: [{ emoji: "👍", count: 1, mine: false }],
  },
];

export const TOTAL_COMMENTS = 9;
export const MAX_VISUAL_DEPTH = 3;

export const SORT_OPTIONS = [
  { value: "top", label: "Top" },
  { value: "new", label: "New" },
];

export const POST_TAGS = ["question", "showcase", "bug", "idea"] as const;
export type PostTag = (typeof POST_TAGS)[number];
