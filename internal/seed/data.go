package seed

import (
	chatv1 "example.com/chat/gen/go/chat/v1"
)

// Deterministic fixture data mirroring clients/web/src/lib/mock and the
// design-review / design-notes workspace seeds.

const demoPassword = "demo-password"

type seedUser struct {
	ID          string
	DisplayName string
	Handle      string
	Email       string
	Team        string
	Verified    bool
	HasPassword bool
}

var seedUsers = []seedUser{
	{ID: "alex", DisplayName: "Alex Kim", Handle: "alex", Email: "alex@example.com", Team: "Design lead", Verified: true, HasPassword: true},
	{ID: "maya", DisplayName: "Maya Chen", Handle: "maya", Email: "maya@example.com", Team: "Design systems", Verified: true, HasPassword: true},
	{ID: "jonas", DisplayName: "Jonas Berg", Handle: "jonas", Email: "jonas@example.com", Team: "Staff engineer", Verified: true, HasPassword: true},
	{ID: "priya", DisplayName: "Priya Nair", Handle: "priya", Email: "priya@example.com", Team: "Product manager", Verified: true, HasPassword: true},
	{ID: "theo", DisplayName: "Theo Lindqvist", Handle: "theo", Email: "theo@example.com", Team: "Frontend", Verified: true, HasPassword: true},
	{ID: "sofia", DisplayName: "Sofia Almeida", Handle: "sofia", Email: "sofia@example.com", Team: "Motion design", Verified: true, HasPassword: true},
	{ID: "daniel", DisplayName: "Daniel Okafor", Handle: "daniel", Email: "daniel@example.com", Team: "Platform", Verified: true, HasPassword: true},
	{ID: "lena", DisplayName: "Lena Fischer", Handle: "lena", Email: "lena@example.com", Team: "Quality", Verified: true, HasPassword: true},
	{ID: "marcus", DisplayName: "Marcus Webb", Handle: "marcus", Email: "marcus@example.com", Team: "Infrastructure", Verified: true, HasPassword: true},
	{ID: "ines", DisplayName: "Inés Duarte", Handle: "ines", Email: "ines@example.com", Team: "Research", Verified: true, HasPassword: true},
	{ID: "kenji", DisplayName: "Kenji Sato", Handle: "kenji", Email: "kenji@example.com", Team: "iOS", Verified: true, HasPassword: true},
	{ID: "ada", DisplayName: "Ada Nowak", Handle: "ada", Email: "ada@example.com", Team: "Documentation", Verified: true, HasPassword: true},
	// Tombstone author referenced by seeded deleted forum comments/ghost rows.
	{ID: "deleted", DisplayName: "Deleted user", Handle: "deleted", Email: "deleted@invalid.local", Team: "", Verified: false, HasPassword: false},
}

var (
	allMembers  = []string{"alex", "maya", "jonas", "priya", "theo", "sofia", "daniel", "lena", "marcus", "ines", "kenji", "ada"}
	designMem   = []string{"alex", "maya", "sofia", "theo", "priya", "ines"}
	critMembers = []string{"alex", "maya", "sofia", "priya"}
	engMembers  = []string{"alex", "jonas", "daniel", "theo", "lena", "marcus", "kenji"}
	beMembers   = []string{"jonas", "daniel", "marcus", "lena"}
)

type seedRoom struct {
	ID           string
	Name         string
	Topic        string
	Kind         chatv1.RoomKind
	Owner        string
	Members      []string
	DirectKey    string
	LastActivity string
	WorkspaceID  string // empty defaults to "chat"
}

const seedDate = "2026-12-18"
const roomCreated = "2026-11-20T09:00:00Z"

var seedRooms = []seedRoom{
	{ID: "announcements", Name: "announcements", Topic: "Product and release news", Kind: chatv1.RoomKind_ROOM_KIND_GROUP, Owner: "alex", Members: allMembers, LastActivity: seedDate + "T08:00:00Z"},
	{ID: "welcome", Name: "welcome", Topic: "Start here, then pick a room", Kind: chatv1.RoomKind_ROOM_KIND_GROUP, Owner: "alex", Members: allMembers, LastActivity: "2026-12-17T17:00:00Z"},
	{ID: "design", Name: "design", Topic: "Design system, critique, and interface craft", Kind: chatv1.RoomKind_ROOM_KIND_GROUP, Owner: "alex", Members: designMem, LastActivity: seedDate + "T10:05:00Z"},
	{ID: "critique", Name: "critique", Topic: "Weekly work-in-progress review", Kind: chatv1.RoomKind_ROOM_KIND_GROUP, Owner: "maya", Members: critMembers, LastActivity: "2026-12-17T16:20:00Z"},
	{ID: "general", Name: "general", Topic: "Company-wide chatter", Kind: chatv1.RoomKind_ROOM_KIND_GROUP, Owner: "alex", Members: allMembers, LastActivity: seedDate + "T09:48:00Z"},
	{ID: "engineering", Name: "engineering", Topic: "Architecture, performance, and shipping", Kind: chatv1.RoomKind_ROOM_KIND_GROUP, Owner: "jonas", Members: engMembers, LastActivity: seedDate + "T11:42:00Z"},
	{ID: "releases", Name: "releases", Topic: "Builds, deploys, changelogs", Kind: chatv1.RoomKind_ROOM_KIND_GROUP, Owner: "alex", Members: allMembers, LastActivity: seedDate + "T09:57:00Z"},
	{ID: "backend", Name: "backend", Topic: "Go services, Postgres, sync", Kind: chatv1.RoomKind_ROOM_KIND_GROUP, Owner: "jonas", Members: beMembers, LastActivity: seedDate + "T08:48:00Z"},
	{ID: "design-critique", Name: "design critique", Topic: "Live room", Kind: chatv1.RoomKind_ROOM_KIND_GROUP, Owner: "maya", Members: critMembers, LastActivity: roomCreated},
	{ID: "daily-standup", Name: "daily standup", Topic: "09:30 every weekday", Kind: chatv1.RoomKind_ROOM_KIND_GROUP, Owner: "jonas", Members: []string{"alex", "jonas", "theo", "lena"}, LastActivity: roomCreated},
	{ID: "pairing-room", Name: "pairing room", Topic: "Open for pairing", Kind: chatv1.RoomKind_ROOM_KIND_GROUP, Owner: "alex", Members: allMembers, LastActivity: roomCreated},
	{ID: "dm-maya", Name: "Maya Chen", Topic: "Direct message", Kind: chatv1.RoomKind_ROOM_KIND_DIRECT, Owner: "alex", Members: []string{"alex", "maya"}, DirectKey: "alex:maya", LastActivity: seedDate + "T09:11:00Z"},
	{ID: "dm-jonas", Name: "Jonas Berg", Topic: "Direct message", Kind: chatv1.RoomKind_ROOM_KIND_DIRECT, Owner: "alex", Members: []string{"alex", "jonas"}, DirectKey: "alex:jonas", LastActivity: roomCreated},
	{ID: "dm-priya", Name: "Priya Nair", Topic: "Direct message", Kind: chatv1.RoomKind_ROOM_KIND_DIRECT, Owner: "alex", Members: []string{"alex", "priya"}, DirectKey: "alex:priya", LastActivity: roomCreated},
	{ID: "dm-sofia", Name: "Sofia Almeida", Topic: "Direct message", Kind: chatv1.RoomKind_ROOM_KIND_DIRECT, Owner: "alex", Members: []string{"alex", "sofia"}, DirectKey: "alex:sofia", LastActivity: roomCreated},
	{ID: "dm-theo", Name: "Theo Lindqvist", Topic: "Direct message", Kind: chatv1.RoomKind_ROOM_KIND_DIRECT, Owner: "alex", Members: []string{"alex", "theo"}, DirectKey: "alex:theo", LastActivity: roomCreated},
	{ID: "design-review", Name: "design-review", Topic: "Share work-in-progress and review threads", Kind: chatv1.RoomKind_ROOM_KIND_FORUM, Owner: "alex", Members: allMembers, LastActivity: seedDate + "T09:30:00Z"},
	{ID: "design-notes", Name: "design-notes", Topic: "Living design system notes", Kind: chatv1.RoomKind_ROOM_KIND_DOCUMENT, Owner: "alex", Members: allMembers, LastActivity: seedDate + "T09:18:00Z"},
	{ID: "studio-general", Name: "general", Topic: "Studio-wide updates and planning", Kind: chatv1.RoomKind_ROOM_KIND_GROUP, Owner: "alex", Members: allMembers, LastActivity: seedDate + "T09:00:00Z", WorkspaceID: "studio"},
}

type seedAttachment struct {
	ID          string
	Uploader    string
	Room        string
	Filename    string
	ContentType string
	Size        int64
	At          string
	ObjectKey   string
}

var seedAttachments = []seedAttachment{
	{ID: "att-badge-motion", Uploader: "sofia", Room: "design", Filename: "badge-motion-study.png", ContentType: "image/png", Size: 1_258_291, At: seedDate + "T09:23:00Z", ObjectKey: "seed/att-badge-motion.png"},
	{ID: "att-scope-voice", Uploader: "priya", Room: "design", Filename: "scope-check.m4a", ContentType: "audio/mp4", Size: 512_000, At: seedDate + "T09:31:00Z", ObjectKey: "seed/att-scope-voice.m4a"},
	{ID: "att-contrast-audit", Uploader: "lena", Room: "design", Filename: "contrast-audit.csv", ContentType: "text/plain", Size: 38_912, At: seedDate + "T09:41:00Z", ObjectKey: "seed/att-contrast-audit.csv"},
	{ID: "att-voice-motion", Uploader: "maya", Room: "dm-maya", Filename: "bubble-motion.m4a", ContentType: "audio/mp4", Size: 393_216, At: seedDate + "T09:11:00Z", ObjectKey: "seed/att-voice-motion.m4a"},
}

type seedMessage struct {
	ID          string
	Room        string
	Author      string
	Text        string
	At          string
	Kind        chatv1.MessageKind
	ReplyTo     string
	EditedAt    string
	DeletedAt   string
	Attachments []string
}

var seedMessages = []seedMessage{
	// design room (clients/web/src/lib/mock/messages.ts)
	{ID: "m-design-01", Room: "design", Author: "maya", At: seedDate + "T09:02:00Z", Text: "Morning. I pushed the new surface scale to the preview branch — the rail is one step deeper now, so the main panel breathes a little more."},
	{ID: "m-design-02", Room: "design", Author: "maya", At: seedDate + "T09:03:00Z", Text: "Curious whether the hover state on sidebar items still reads at 13.5px."},
	{ID: "m-design-03", Room: "design", Author: "alex", At: seedDate + "T09:07:00Z", Text: "@Maya Chen the rail contrast is better. Sidebar hover is subtle but visible — let's keep it."},
	{ID: "m-design-04", Room: "design", Author: "theo", At: seedDate + "T09:12:00Z", Text: "The only snag: `--surface-3` is doing double duty for inputs and active rows. Can we split tokens before we freeze?"},
	{ID: "m-design-05", Room: "design", Author: "jonas", At: seedDate + "T09:15:00Z", Text: "On the sync side, I measured paint at 4.1 ms with 20k rooms in IndexedDB. No jank in the rail."},
	{ID: "m-design-06", Room: "design", Author: "alex", At: seedDate + "T09:18:00Z", Text: "Good. Latency budget stays at 16 ms; if we cross it, we cut the avatar stagger first, not the token system."},
	{ID: "m-design-07", Room: "design", Author: "sofia", At: seedDate + "T09:23:00Z", Text: "Motion study for the unread badge: 180 ms settle, 80 ms stagger. It should feel calm, not sleepy.", Kind: chatv1.MessageKind_MESSAGE_KIND_IMAGE, Attachments: []string{"att-badge-motion"}},
	{ID: "m-design-08", Room: "design", Author: "maya", At: seedDate + "T09:27:00Z", Text: "Agreed. `--surface-inset` can own wells; active rows can use `--surface-3`.", ReplyTo: "m-design-04"},
	{ID: "m-design-09", Room: "design", Author: "priya", At: seedDate + "T09:31:00Z", Text: "@Alex Kim scope check for Friday: can the preview include the release notes room and the palette switcher? That is the demo path.", Kind: chatv1.MessageKind_MESSAGE_KIND_AUDIO, Attachments: []string{"att-scope-voice"}},
	{ID: "m-design-10", Room: "design", Author: "alex", At: seedDate + "T09:34:00Z", EditedAt: seedDate + "T09:35:00Z", Text: "Yes. Discord, Slack and Linear are all live; latency numbers and the token sheet ship together."},
	{ID: "m-design-11", Room: "design", Author: "lena", At: seedDate + "T09:41:00Z", Text: "Contrast audit attached. Tertiary text lands at 4.6:1 on surface-1; no misses in the dark set.", Kind: chatv1.MessageKind_MESSAGE_KIND_FILE, Attachments: []string{"att-contrast-audit"}},
	{ID: "m-design-14", Room: "design", Author: "maya", At: seedDate + "T09:47:00Z", DeletedAt: seedDate + "T09:47:00Z", Text: "This message was deleted."},
	{ID: "m-design-15", Room: "design", Author: "jonas", At: seedDate + "T09:56:00Z", Text: "Release candidate is green: build 2194, latency p95 38 ms end-to-end."},
	{ID: "m-design-16", Room: "design", Author: "ines", At: seedDate + "T10:01:00Z", Text: "@Maya Chen @Alex Kim five usability sessions done. Everyone found the palette switcher; nobody noticed the theme flash. That is a win."},
	{ID: "m-thread-01", Room: "design", Author: "priya", At: seedDate + "T09:36:00Z", ReplyTo: "m-design-07", Text: "The stagger feels calm. Does the badge settle before the message row?"},
	{ID: "m-thread-02", Room: "design", Author: "sofia", At: seedDate + "T09:42:00Z", ReplyTo: "m-design-07", Text: "It settles 80 ms after, so the eye lands on the count."},
	{ID: "m-thread-03", Room: "design", Author: "alex", At: seedDate + "T09:51:00Z", ReplyTo: "m-design-07", Text: "Ship it. Reduce to 60 ms if the list is over 200 rows."},
	{ID: "m-thread-04", Room: "design", Author: "maya", At: seedDate + "T10:05:00Z", ReplyTo: "m-design-07", Text: "Captured in the motion spec; marking this resolved."},

	// general
	{ID: "m-general-01", Room: "general", Author: "priya", At: seedDate + "T08:40:00Z", Text: "Reminder: demo on Friday at 15:00. The preview link is pinned in #announcements."},
	{ID: "m-general-02", Room: "general", Author: "marcus", At: seedDate + "T08:55:00Z", Text: "Builds are clean after last night's cache reset. No stale chunks in preview."},
	{ID: "m-general-03", Room: "general", Author: "ada", At: seedDate + "T09:20:00Z", Text: "I added a short “how to read the tokens” page to the docs. Start with surface, then text, then accent."},
	{ID: "m-general-04", Room: "general", Author: "sofia", At: seedDate + "T09:48:00Z", Text: "New Bricolage specimen is in Figma if anyone needs display weights for the release notes."},

	// engineering
	{ID: "m-eng-01", Room: "engineering", Author: "jonas", At: seedDate + "T08:30:00Z", Text: "Merged the streaming subscription backpressure fix. p99 is flat under load."},
	{ID: "m-eng-02", Room: "engineering", Author: "daniel", At: seedDate + "T08:52:00Z", Text: "Postgres migration 0042 is applied on staging only. Do not run it locally until the WAL cutover."},
	{ID: "m-eng-03", Room: "engineering", Author: "theo", At: seedDate + "T09:10:00Z", Text: "The composer now keeps drafts per room. Storage keys are namespaced, so the preview no longer bleeds state between rooms."},
	{ID: "m-eng-04", Room: "engineering", Author: "lena", At: seedDate + "T09:35:00Z", Text: "Regression suite is green, including the 20k-room scroll test. Frame time holds at 16.7 ms."},
	{ID: "m-eng-05", Room: "engineering", Author: "marcus", At: seedDate + "T09:58:00Z", Text: "Rolling the preview deploy now; I will post the URL when the health checks settle."},
	{ID: "m-thread-eng-01", Room: "engineering", Author: "daniel", At: seedDate + "T10:12:00Z", ReplyTo: "m-eng-01", Text: "Can you share the p99 chart? I want to see the tail after 10k streams."},
	{ID: "m-thread-eng-02", Room: "engineering", Author: "jonas", At: seedDate + "T11:42:00Z", ReplyTo: "m-eng-01", Text: "Posted it in the thread: flat at 42 ms with 10k concurrent streams."},

	// releases, announcements, welcome, critique, backend, dm
	{ID: "m-release-01", Room: "releases", Author: "ada", At: seedDate + "T08:15:00Z", Text: "Changelog 0.9.4: calm palette transitions, per-room drafts, cleaner focus rings."},
	{ID: "m-release-02", Room: "releases", Author: "marcus", At: seedDate + "T09:57:00Z", Text: "Build 2194 deployed to preview. Latency p95 38 ms; bundle delta +1.8 kB."},
	{ID: "m-announce-01", Room: "announcements", Author: "priya", At: seedDate + "T08:00:00Z", Text: "Design preview demo — Friday 15:00, main room. The path is workspace → #design → palette switcher."},
	{ID: "m-welcome-01", Room: "welcome", Author: "alex", At: "2026-12-17T17:00:00Z", Text: "Welcome to Chat. Start in #design for the system work, #engineering for shipping, and drop into a voice room if you want to talk it through."},
	{ID: "m-critique-01", Room: "critique", Author: "maya", At: "2026-12-17T16:20:00Z", Text: "Thursday critique: bring one screen, one tension, and one question. No decks."},
	{ID: "m-backend-01", Room: "backend", Author: "daniel", At: seedDate + "T08:48:00Z", Text: "Snapshot compaction is stable on staging. WAL replay is under 900 ms for the current corpus."},
	{ID: "m-dm-maya-01", Room: "dm-maya", Author: "maya", At: seedDate + "T09:05:00Z", Text: "Do you have five minutes to look at the bubble radius before the review?"},
	{ID: "m-dm-maya-02", Room: "dm-maya", Author: "alex", At: seedDate + "T09:08:00Z", Text: "Yes — 14px outer, 6px inner feels right. The asymmetric corner helps you tell mine from theirs without color."},
	{ID: "m-dm-maya-03", Room: "dm-maya", Author: "maya", At: seedDate + "T09:11:00Z", Text: "Perfect. Also added a voice note with the motion timing.", Kind: chatv1.MessageKind_MESSAGE_KIND_AUDIO, Attachments: []string{"att-voice-motion"}},
}
