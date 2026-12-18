package seed

type seedForumPost struct {
	ID           string
	Room         string
	Seq          int64
	Author       string
	ClientPostID string
	Title        string
	Body         string
	Tags         []string
	Score        int64
	Upvotes      int32
	Downvotes    int32
	CommentCount int32
	Pinned       bool
	At           string
	EditedAt     string
	DeletedAt    string
}

type seedForumComment struct {
	ID              string
	Room            string
	Post            string
	Seq             int64
	Author          string
	ClientCommentID string
	Parent          string
	Depth           int16
	Body            string
	Score           int64
	Upvotes         int32
	Downvotes       int32
	ReplyCount      int32
	At              string
	DeletedAt       string
}

const responsiveBody = "We are prototyping a **forum channel** for longer threads: tags, reactions and replies that stay readable on a phone.\n\nThoughts on indentation and where nesting should stop?\n\n- Keep actions under the content\n- Cap visual indent at 4 levels\n- Leave the reading column full-width"

const detailsBody = "A running list for the live slice. Vote for the ones that matter.\n\n1. Clear **Post** button once the title has text\n2. Reaction chips inline before Reply\n3. A calm tombstone that keeps the conversation readable\n4. `@mention` and #design links stay accessible\n\n> Compact chrome, full-width reading column.\n\nRaw HTML such as <script>alert(1)</script> must render as text, never run.\n\n[Docs](https://example.com/forum) · [Legacy](http://example.com/old) · [Blocked](javascript:alert(1))"

const checklistBody = "## Before we ship\n\n- Optimistic post, comment and vote states\n- Rollback on terminal errors\n- Collapse branch keeps hidden count\n- Tombstones keep their children\n\n```ts\nconst sort: ForumPostSort = \"top\";\n```"

var seedForumPosts = []seedForumPost{
	{ID: "post-release-checklist", Room: "design-review", Seq: 1, Author: "kenji", ClientPostID: "11111111-1111-7111-8111-000000000001", Title: "Release checklist for the forum slice", Body: checklistBody, Tags: []string{"bug", "idea"}, Score: 9, Upvotes: 12, Downvotes: 3, At: seedDate + "T05:45:00Z"},
	{ID: "post-responsive-replies", Room: "design-review", Seq: 2, Author: "maya", ClientPostID: "11111111-1111-7111-8111-000000000002", Title: "How should nested replies feel in a 390px channel?", Body: responsiveBody, Tags: []string{"design", "mobile", "forum"}, Score: 184, Upvotes: 190, Downvotes: 6, CommentCount: 4, Pinned: true, At: seedDate + "T08:20:00Z"},
	{ID: "post-composer-details", Room: "design-review", Seq: 8, Author: "priya", ClientPostID: "11111111-1111-7111-8111-000000000003", Title: "Small UX details that make a forum feel finished", Body: detailsBody, Tags: []string{"question", "showcase"}, Score: 27, Upvotes: 29, Downvotes: 2, CommentCount: 1, At: seedDate + "T09:05:00Z"},
}

var seedForumComments = []seedForumComment{
	{ID: "comment-jonas-root", Room: "design-review", Post: "post-responsive-replies", Seq: 3, Author: "jonas", ClientCommentID: "22222222-2222-7222-8222-000000000001", Depth: 1, Body: "Should a pinned post sort above everything, or only inside the current filter?", Score: 17, Upvotes: 19, Downvotes: 2, ReplyCount: 1, At: seedDate + "T08:40:00Z"},
	{ID: "comment-deleted-tomas", Room: "design-review", Post: "post-responsive-replies", Seq: 4, Author: "deleted", ClientCommentID: "22222222-2222-7222-8222-000000000002", Parent: "comment-jonas-root", Depth: 2, Body: "", Score: 0, Upvotes: 0, Downvotes: 0, ReplyCount: 1, At: seedDate + "T08:52:00Z", DeletedAt: seedDate + "T09:52:00Z"},
	{ID: "comment-sofia-child", Room: "design-review", Post: "post-responsive-replies", Seq: 5, Author: "sofia", ClientCommentID: "22222222-2222-7222-8222-000000000003", Parent: "comment-deleted-tomas", Depth: 3, Body: "Inside the filter only. Pins should never jump the sort you picked.", Score: 9, Upvotes: 10, Downvotes: 1, At: seedDate + "T08:56:00Z"},
	{ID: "comment-priya", Room: "design-review", Post: "post-responsive-replies", Seq: 6, Author: "priya", ClientCommentID: "22222222-2222-7222-8222-000000000004", Parent: "comment-jonas-root", Depth: 2, Body: "Inside the current filter, with a quiet pin mark next to the title.", Score: 11, Upvotes: 12, Downvotes: 1, At: seedDate + "T09:01:00Z"},
	{ID: "comment-sofia-root", Room: "design-review", Post: "post-responsive-replies", Seq: 7, Author: "sofia", ClientCommentID: "22222222-2222-7222-8222-000000000005", Depth: 1, Body: "Small ask: let tags filter the feed straight from the post card.", Score: 5, Upvotes: 6, Downvotes: 1, At: seedDate + "T09:05:00Z"},
	{ID: "comment-removed-empty", Room: "design-review", Post: "post-composer-details", Seq: 9, Author: "deleted", ClientCommentID: "22222222-2222-7222-8222-000000000006", Depth: 1, Body: "", Score: 0, At: seedDate + "T09:07:00Z", DeletedAt: seedDate + "T09:15:00Z"},
	{ID: "comment-theo-root", Room: "design-review", Post: "post-composer-details", Seq: 10, Author: "theo", ClientCommentID: "22222222-2222-7222-8222-000000000007", Depth: 1, Body: "Voting for all four. The tombstone keeps the tree intact without pretending the message is still there.", Score: 8, Upvotes: 9, Downvotes: 1, At: seedDate + "T09:30:00Z"},
}

const seedDocumentTitle = "Q4 launch brief"

const seedDocumentBody = "# Q4 launch brief\n\nA single shared page for the **desktop launch**: what we ship, how we tell the story, and what stays out of scope. Edit freely — *Save* is explicit so nothing lands until you mean it.\n\n## What ships\n\n- Forum channels with **nested replies**, votes and reactions\n- Document pages backed by one editable *Markdown source*\n- Shared safe Markdown rendering across messages, forum and docs\n\n1. Polish the narrow layout at `390px`\n2. Verify optimistic save and **revision conflicts**\n3. Update the #design-review checklist with @maya\n\n> Keep the reading column full-width and the chrome compact. No centered tuck, no editor chrome that outweighs the page.\n\n## Preview checklist\n\n- Raw HTML renders as plain text — never as elements or links\n- Tables are deferred in this Markdown subset\n- Unsupported link schemes stay inert literal text\n\n```ts\nconst revision = baseRevision === current ? current + 1 : \"conflict\";\n```\n\nLinks follow the shared policy: [Design files](https://example.com/design) open normally, [Legacy dashboard](http://example.com/legacy) is marked unsafe, and [blocked links](javascript:alert(1)) stay inert text.\n\nRaw HTML renders as text: <script>alert(\"not executed\")</script> and <iframe src=\"https://example.com\"></iframe>.\n\n---\n\nQuestions? Drop a comment in #design-review or ping @alex."
