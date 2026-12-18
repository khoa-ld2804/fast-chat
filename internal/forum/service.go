// Package forum implements ForumService for FORUM rooms.
package forum

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"connectrpc.com/connect"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/timestamppb"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/gen/go/chat/v1/chatv1connect"
	"example.com/chat/internal/auth"
	"example.com/chat/internal/chat"
	"example.com/chat/internal/httpx"
	"example.com/chat/internal/realtime"
	"example.com/chat/internal/store"
)

// Service implements ForumService.
type Service struct {
	chatv1connect.UnimplementedForumServiceHandler
	st  *store.Store
	pub realtime.Publisher
}

// NewService builds the ForumService handler.
func NewService(st *store.Store, pub realtime.Publisher) *Service {
	if pub == nil {
		pub = realtime.NopPublisher{}
	}
	return &Service{st: st, pub: pub}
}

type postCursor struct {
	Score     int64  `json:"s,omitempty"`
	CreatedMs int64  `json:"c"`
	ID        string `json:"i"`
}

type commentCursor struct {
	RoomSeq int64 `json:"q"`
}

func encodeCursor(v any) string {
	raw, _ := json.Marshal(v)
	return base64.RawURLEncoding.EncodeToString(raw)
}

func decodeCursor(raw string, v any) error {
	if raw == "" || len(raw) > 512 {
		return errors.New("invalid cursor")
	}
	b, err := base64.RawURLEncoding.DecodeString(strings.TrimRight(raw, "="))
	if err != nil {
		return err
	}
	return json.Unmarshal(b, v)
}

func voteValue(v int16) chatv1.ForumVoteValue {
	switch v {
	case 1:
		return chatv1.ForumVoteValue_FORUM_VOTE_VALUE_UP
	case 2:
		return chatv1.ForumVoteValue_FORUM_VOTE_VALUE_DOWN
	default:
		return chatv1.ForumVoteValue_FORUM_VOTE_VALUE_NONE
	}
}

func (s *Service) publish(ctx context.Context, roomID string, ev *chatv1.RoomEvent) {
	raw, err := proto.Marshal(ev)
	if err != nil {
		return
	}
	pctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
	defer cancel()
	_ = s.pub.PublishProto(pctx, "room:"+roomID, raw)
}

func requireForum(ctx context.Context, pool *store.Store, roomID, userID string) (chat.RoomAccess, error) {
	access, err := chat.RequireRoomMember(ctx, pool.DB(), roomID, userID)
	if errors.Is(err, chat.ErrRoomHidden) {
		return chat.RoomAccess{}, httpx.Error(connect.CodeNotFound, "room_not_found", "room not found")
	}
	if err != nil {
		return chat.RoomAccess{}, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if access.Kind != chatv1.RoomKind_ROOM_KIND_FORUM {
		return chat.RoomAccess{}, httpx.Error(connect.CodeFailedPrecondition, "room_kind_mismatch", "forum RPCs require a FORUM room")
	}
	return access, nil
}

func validBody(body string, max int) (int, bool) {
	if len(body) > max {
		return max, false
	}
	if !utf8.ValidString(body) {
		return 0, false
	}
	for _, r := range body {
		if r == '\n' || r == '\t' {
			continue
		}
		if r < 0x20 || r == 0x7f {
			return 0, false
		}
	}
	return 0, true
}

func validTitle(raw string) (string, string) {
	title := strings.TrimSpace(raw)
	if n := utf8.RuneCountInString(title); n < 1 || n > 160 {
		return "", "post_title_too_long"
	}
	for _, r := range title {
		if r < 0x20 || r == 0x7f {
			return "", "invalid_post_title"
		}
	}
	return title, ""
}

func normalizeTags(tags []string) ([]string, bool) {
	if len(tags) > 5 {
		return nil, false
	}
	seen := make(map[string]struct{}, len(tags))
	out := make([]string, 0, len(tags))
	for _, raw := range tags {
		t := strings.TrimSpace(raw)
		if n := utf8.RuneCountInString(t); n < 1 || n > 24 {
			return nil, false
		}
		if strings.ContainsAny(t, " \t\n\r") {
			return nil, false
		}
		for _, r := range t {
			if r < 0x20 || r == 0x7f {
				return nil, false
			}
		}
		if _, dup := seen[t]; dup {
			return nil, false
		}
		seen[t] = struct{}{}
		out = append(out, t)
	}
	return out, true
}

func validUUIDv7(raw string) (string, bool) {
	id := strings.ToLower(strings.TrimSpace(raw))
	u, err := uuid.Parse(id)
	if err != nil || u.Version() != 7 || len(id) != 36 {
		return "", false
	}
	return u.String(), true
}

const postColumns = `p.id, p.room_id, p.room_seq, p.author_id, p.client_post_id, p.title, p.body,
	p.tags, p.score, p.upvotes, p.downvotes, p.comment_count, p.pinned, p.created_at, p.edited_at, p.deleted_at`

type postRow struct {
	ID, RoomID, AuthorID, ClientPostID, Title, Body string
	RoomSeq                                         int64
	Tags                                            []string
	Score                                           int64
	Upvotes, Downvotes, CommentCount                int32
	Pinned                                          bool
	CreatedAt                                       time.Time
	EditedAt, DeletedAt                             *time.Time
}

func scanPost(row pgx.Row) (postRow, error) {
	var p postRow
	err := row.Scan(&p.ID, &p.RoomID, &p.RoomSeq, &p.AuthorID, &p.ClientPostID, &p.Title, &p.Body,
		&p.Tags, &p.Score, &p.Upvotes, &p.Downvotes, &p.CommentCount, &p.Pinned, &p.CreatedAt, &p.EditedAt, &p.DeletedAt)
	return p, err
}

func (p postRow) proto(myVote chatv1.ForumVoteValue) *chatv1.ForumPost {
	out := &chatv1.ForumPost{
		Id:           p.ID,
		RoomId:       p.RoomID,
		RoomSeq:      p.RoomSeq,
		AuthorId:     p.AuthorID,
		ClientPostId: p.ClientPostID,
		Title:        p.Title,
		Body:         p.Body,
		Score:        p.Score,
		Upvotes:      uint32(p.Upvotes),
		Downvotes:    uint32(p.Downvotes),
		MyVote:       myVote,
		CommentCount: uint32(p.CommentCount),
		Pinned:       p.Pinned,
		Tags:         p.Tags,
		CreatedAt:    timestamppb.New(p.CreatedAt),
	}
	if p.EditedAt != nil {
		out.EditedAt = timestamppb.New(*p.EditedAt)
	}
	if p.DeletedAt != nil {
		out.DeletedAt = timestamppb.New(*p.DeletedAt)
	}
	return out
}

func (s *Service) ListForumPosts(ctx context.Context, req *connect.Request[chatv1.ListForumPostsRequest]) (*connect.Response[chatv1.ListForumPostsResponse], error) {
	p, ok := auth.PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	if _, err := requireForum(ctx, s.st, req.Msg.RoomId, p.UserID); err != nil {
		return nil, err
	}
	limit := int(req.Msg.Limit)
	if limit == 0 {
		limit = 50
	}
	if limit < 0 || limit > 50 {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_limit", "limit must be 1..50")
	}
	sort := req.Msg.Sort
	if sort == chatv1.ForumPostSort_FORUM_POST_SORT_UNSPECIFIED {
		sort = chatv1.ForumPostSort_FORUM_POST_SORT_TOP
	}
	if sort != chatv1.ForumPostSort_FORUM_POST_SORT_TOP && sort != chatv1.ForumPostSort_FORUM_POST_SORT_NEW {
		return nil, httpx.Error(connect.CodeInvalidArgument, "unsupported_value", "unsupported sort")
	}
	var cur postCursor
	hasCursor := req.Msg.Cursor != ""
	if hasCursor {
		if err := decodeCursor(req.Msg.Cursor, &cur); err != nil || cur.ID == "" || cur.CreatedMs == 0 {
			return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_cursor", "invalid cursor")
		}
	}

	var (
		rows pgx.Rows
		err  error
	)
	if sort == chatv1.ForumPostSort_FORUM_POST_SORT_NEW {
		rows, err = s.st.DB().Query(ctx, `
			SELECT `+postColumns+`, COALESCE(v.value, 0)
			FROM forum_posts p
			LEFT JOIN forum_votes v ON v.target_type = 1 AND v.target_id = p.id AND v.user_id = $2
			WHERE p.room_id = $1 AND p.deleted_at IS NULL
			  AND ($3::timestamptz IS NULL OR (p.created_at, p.id) < ($3, $4))
			ORDER BY p.created_at DESC, p.id DESC LIMIT $5`,
			req.Msg.RoomId, p.UserID, cursorTime(hasCursor, cur.CreatedMs), cur.ID, limit+1)
	} else {
		rows, err = s.st.DB().Query(ctx, `
			SELECT `+postColumns+`, COALESCE(v.value, 0)
			FROM forum_posts p
			LEFT JOIN forum_votes v ON v.target_type = 1 AND v.target_id = p.id AND v.user_id = $2
			WHERE p.room_id = $1 AND p.deleted_at IS NULL
			  AND ($3::bigint IS NULL OR (p.score, p.created_at, p.id) < ($3, $4, $5))
			ORDER BY p.score DESC, p.created_at DESC, p.id DESC LIMIT $6`,
			req.Msg.RoomId, p.UserID, cursorScore(hasCursor, cur.Score), cursorTime(hasCursor, cur.CreatedMs), cur.ID, limit+1)
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer rows.Close()

	resp := &chatv1.ListForumPostsResponse{}
	var last *postRow
	for rows.Next() {
		var (
			pr     postRow
			myVote int16
		)
		if err := rows.Scan(&pr.ID, &pr.RoomID, &pr.RoomSeq, &pr.AuthorID, &pr.ClientPostID, &pr.Title, &pr.Body,
			&pr.Tags, &pr.Score, &pr.Upvotes, &pr.Downvotes, &pr.CommentCount, &pr.Pinned,
			&pr.CreatedAt, &pr.EditedAt, &pr.DeletedAt, &myVote); err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
		if len(resp.Posts) == limit {
			resp.NextCursor = encodeCursor(postCursor{Score: last.Score, CreatedMs: last.CreatedAt.UnixMilli(), ID: last.ID})
			break
		}
		resp.Posts = append(resp.Posts, pr.proto(voteValue(myVote)))
		cp := pr
		last = &cp
	}
	if err := rows.Err(); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	return connect.NewResponse(resp), nil
}

func cursorTime(enabled bool, ms int64) *time.Time {
	if !enabled {
		return nil
	}
	t := time.UnixMilli(ms).UTC()
	return &t
}

func cursorScore(enabled bool, score int64) *int64 {
	if !enabled {
		return nil
	}
	return &score
}

func (s *Service) CreateForumPost(ctx context.Context, req *connect.Request[chatv1.CreateForumPostRequest]) (*connect.Response[chatv1.ForumPost], error) {
	p, ok := auth.PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	clientID, ok := validUUIDv7(req.Msg.ClientPostId)
	if !ok {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_id", "client_post_id must be a UUIDv7")
	}
	title, reason := validTitle(req.Msg.Title)
	if reason != "" {
		return nil, httpx.Error(connect.CodeInvalidArgument, reason, "invalid post title")
	}
	if _, ok := validBody(req.Msg.Body, 10_000); !ok {
		return nil, httpx.Error(connect.CodeInvalidArgument, "post_body_too_long", "invalid post body")
	}
	tags, ok := normalizeTags(req.Msg.Tags)
	if !ok {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_tag", "invalid tags")
	}
	if _, err := requireForum(ctx, s.st, req.Msg.RoomId, p.UserID); err != nil {
		return nil, err
	}

	tx, err := s.st.DB().Begin(ctx)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	existing, err := scanPost(tx.QueryRow(ctx, `SELECT `+postColumns+` FROM forum_posts p
		WHERE p.room_id = $1 AND p.author_id = $2 AND p.client_post_id = $3`, req.Msg.RoomId, p.UserID, clientID))
	if err == nil {
		if existing.Title != title || existing.Body != req.Msg.Body || strings.Join(existing.Tags, ",") != strings.Join(tags, ",") {
			return nil, httpx.Error(connect.CodeAlreadyExists, "idempotency_key_reused", "client_post_id reused with a different payload")
		}
		return connect.NewResponse(existing.proto(chatv1.ForumVoteValue_FORUM_VOTE_VALUE_NONE)), nil
	}
	if !store.IsNoRows(err) {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}

	var lastSeq int64
	if err := tx.QueryRow(ctx, `SELECT last_seq FROM rooms WHERE id = $1 FOR UPDATE`, req.Msg.RoomId).Scan(&lastSeq); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	seq := lastSeq + 1
	now := time.Now().UTC()
	id := newUUIDv7()
	if _, err := tx.Exec(ctx, `
		INSERT INTO forum_posts (id, room_id, room_seq, author_id, client_post_id, title, body, tags, created_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
		id, req.Msg.RoomId, seq, p.UserID, clientID, title, req.Msg.Body, tags, now); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if _, err := tx.Exec(ctx, `UPDATE rooms SET last_seq = $2, last_activity_at = $3 WHERE id = $1`, req.Msg.RoomId, seq, now); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}

	row, err := scanPost(s.st.DB().QueryRow(ctx, `SELECT `+postColumns+` FROM forum_posts p WHERE p.id = $1`, id))
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	post := row.proto(chatv1.ForumVoteValue_FORUM_VOTE_VALUE_NONE)
	s.publish(ctx, req.Msg.RoomId, &chatv1.RoomEvent{
		Version: 1, RoomId: req.Msg.RoomId, RoomSeq: seq,
		Type:          chatv1.EventType_EVENT_TYPE_FORUM_POST_CREATED,
		CommittedAtMs: now.UnixMilli(),
		Payload:       &chatv1.RoomEvent_ForumPost{ForumPost: post},
	})
	return connect.NewResponse(post), nil
}

func (s *Service) DeleteForumPost(ctx context.Context, req *connect.Request[chatv1.DeleteForumPostRequest]) (*connect.Response[chatv1.ForumPost], error) {
	p, ok := auth.PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	if req.Msg.PostId == "" {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_id", "post_id is required")
	}
	tx, err := s.st.DB().Begin(ctx)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	row, err := scanPost(tx.QueryRow(ctx, `SELECT `+postColumns+` FROM forum_posts p WHERE p.id = $1 FOR UPDATE`, req.Msg.PostId))
	if store.IsNoRows(err) {
		return nil, httpx.Error(connect.CodeNotFound, "post_not_found", "post not found")
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	access, err := chat.RequireRoomMember(ctx, s.st.DB(), row.RoomID, p.UserID)
	if errors.Is(err, chat.ErrRoomHidden) {
		return nil, httpx.Error(connect.CodeNotFound, "post_not_found", "post not found")
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if access.Kind != chatv1.RoomKind_ROOM_KIND_FORUM {
		return nil, httpx.Error(connect.CodeFailedPrecondition, "room_kind_mismatch", "forum RPCs require a FORUM room")
	}
	if row.AuthorID != p.UserID && access.Role != chatv1.MemberRole_MEMBER_ROLE_ADMIN && access.Role != chatv1.MemberRole_MEMBER_ROLE_OWNER {
		return nil, httpx.Error(connect.CodePermissionDenied, "not_allowed", "not allowed to delete post")
	}
	if row.DeletedAt != nil {
		return connect.NewResponse(row.proto(chatv1.ForumVoteValue_FORUM_VOTE_VALUE_NONE)), nil
	}
	now := time.Now().UTC()
	if _, err := tx.Exec(ctx, `UPDATE forum_posts SET deleted_at = $2 WHERE id = $1`, row.ID, now); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	var lastSeq int64
	if err := tx.QueryRow(ctx, `SELECT last_seq FROM rooms WHERE id = $1 FOR UPDATE`, row.RoomID).Scan(&lastSeq); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	seq := lastSeq + 1
	if _, err := tx.Exec(ctx, `UPDATE rooms SET last_seq = $2, last_activity_at = $3 WHERE id = $1`, row.RoomID, seq, now); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	row.DeletedAt = &now
	post := row.proto(chatv1.ForumVoteValue_FORUM_VOTE_VALUE_NONE)
	s.publish(ctx, row.RoomID, &chatv1.RoomEvent{
		Version: 1, RoomId: row.RoomID, RoomSeq: seq,
		Type:          chatv1.EventType_EVENT_TYPE_FORUM_POST_DELETED,
		CommittedAtMs: now.UnixMilli(),
		Payload:       &chatv1.RoomEvent_ForumPost{ForumPost: post},
	})
	return connect.NewResponse(post), nil
}

const commentColumns = `c.id, c.room_id, c.post_id, c.room_seq, c.author_id, c.client_comment_id,
	COALESCE(c.parent_comment_id, ''), c.depth, c.body, c.score, c.upvotes, c.downvotes,
	c.reply_count, c.created_at, c.edited_at, c.deleted_at`

type commentRow struct {
	ID, RoomID, PostID, AuthorID, ClientCommentID, ParentID, Body string
	RoomSeq                                                       int64
	Depth                                                         uint32
	Score                                                         int64
	Upvotes, Downvotes, ReplyCount                                int32
	CreatedAt                                                     time.Time
	EditedAt, DeletedAt                                           *time.Time
}

func scanComment(row pgx.Row) (commentRow, error) {
	var c commentRow
	err := row.Scan(&c.ID, &c.RoomID, &c.PostID, &c.RoomSeq, &c.AuthorID, &c.ClientCommentID,
		&c.ParentID, &c.Depth, &c.Body, &c.Score, &c.Upvotes, &c.Downvotes,
		&c.ReplyCount, &c.CreatedAt, &c.EditedAt, &c.DeletedAt)
	return c, err
}

func (c commentRow) proto(myVote chatv1.ForumVoteValue) *chatv1.ForumComment {
	out := &chatv1.ForumComment{
		Id:              c.ID,
		RoomId:          c.RoomID,
		PostId:          c.PostID,
		RoomSeq:         c.RoomSeq,
		AuthorId:        c.AuthorID,
		ClientCommentId: c.ClientCommentID,
		ParentCommentId: c.ParentID,
		Depth:           c.Depth,
		Body:            c.Body,
		Score:           c.Score,
		Upvotes:         uint32(c.Upvotes),
		Downvotes:       uint32(c.Downvotes),
		MyVote:          myVote,
		ReplyCount:      uint32(c.ReplyCount),
		CreatedAt:       timestamppb.New(c.CreatedAt),
	}
	if c.EditedAt != nil {
		out.EditedAt = timestamppb.New(*c.EditedAt)
	}
	if c.DeletedAt != nil {
		out.DeletedAt = timestamppb.New(*c.DeletedAt)
	}
	return out
}

func (s *Service) ListForumComments(ctx context.Context, req *connect.Request[chatv1.ListForumCommentsRequest]) (*connect.Response[chatv1.ListForumCommentsResponse], error) {
	p, ok := auth.PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	if req.Msg.PostId == "" {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_id", "post_id is required")
	}
	limit := int(req.Msg.Limit)
	if limit == 0 {
		limit = 100
	}
	if limit < 0 || limit > 100 {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_limit", "limit must be 1..100")
	}
	var (
		roomID  string
		postDel *time.Time
	)
	err := s.st.DB().QueryRow(ctx, `SELECT room_id, deleted_at FROM forum_posts WHERE id = $1`, req.Msg.PostId).Scan(&roomID, &postDel)
	if store.IsNoRows(err) {
		return nil, httpx.Error(connect.CodeNotFound, "post_not_found", "post not found")
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if _, err := requireForum(ctx, s.st, roomID, p.UserID); err != nil {
		return nil, err
	}
	var cur commentCursor
	hasCursor := req.Msg.Cursor != ""
	if hasCursor {
		if err := decodeCursor(req.Msg.Cursor, &cur); err != nil || cur.RoomSeq <= 0 {
			return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_cursor", "invalid cursor")
		}
	}
	var parentParam *string
	if req.Msg.ParentCommentId != "" {
		parentParam = &req.Msg.ParentCommentId
	}
	rows, err := s.st.DB().Query(ctx, `
		SELECT `+commentColumns+`, COALESCE(v.value, 0)
		FROM forum_comments c
		LEFT JOIN forum_votes v ON v.target_type = 2 AND v.target_id = c.id AND v.user_id = $3
		WHERE c.post_id = $1
		  AND (($2::text IS NULL AND c.parent_comment_id IS NULL) OR c.parent_comment_id = $2)
		  AND ($4::bigint = 0 OR c.room_seq > $4)
		ORDER BY c.room_seq ASC LIMIT $5`, req.Msg.PostId, parentParam, p.UserID, cursorSeq(hasCursor, cur.RoomSeq), limit+1)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer rows.Close()
	resp := &chatv1.ListForumCommentsResponse{}
	var lastSeq int64
	for rows.Next() {
		var (
			c      commentRow
			myVote int16
		)
		if err := rows.Scan(&c.ID, &c.RoomID, &c.PostID, &c.RoomSeq, &c.AuthorID, &c.ClientCommentID,
			&c.ParentID, &c.Depth, &c.Body, &c.Score, &c.Upvotes, &c.Downvotes,
			&c.ReplyCount, &c.CreatedAt, &c.EditedAt, &c.DeletedAt, &myVote); err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
		if len(resp.Comments) == limit {
			resp.NextCursor = encodeCursor(commentCursor{RoomSeq: lastSeq})
			break
		}
		resp.Comments = append(resp.Comments, c.proto(voteValue(myVote)))
		lastSeq = c.RoomSeq
	}
	if err := rows.Err(); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	return connect.NewResponse(resp), nil
}

func cursorSeq(enabled bool, seq int64) int64 {
	if !enabled {
		return 0
	}
	return seq
}

func (s *Service) CreateForumComment(ctx context.Context, req *connect.Request[chatv1.CreateForumCommentRequest]) (*connect.Response[chatv1.ForumComment], error) {
	p, ok := auth.PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	clientID, ok := validUUIDv7(req.Msg.ClientCommentId)
	if !ok {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_id", "client_comment_id must be a UUIDv7")
	}
	if len(req.Msg.Body) > 4000 || strings.TrimSpace(req.Msg.Body) == "" {
		return nil, httpx.Error(connect.CodeInvalidArgument, "comment_body_empty", "comment body must be 1..4000 bytes")
	}
	if _, ok := validBody(req.Msg.Body, 4000); !ok {
		return nil, httpx.Error(connect.CodeInvalidArgument, "comment_body_too_long", "invalid comment body")
	}
	tx, err := s.st.DB().Begin(ctx)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	var (
		roomID  string
		postDel *time.Time
	)
	err = tx.QueryRow(ctx, `SELECT room_id, deleted_at FROM forum_posts WHERE id = $1 FOR SHARE`, req.Msg.PostId).Scan(&roomID, &postDel)
	if store.IsNoRows(err) {
		return nil, httpx.Error(connect.CodeNotFound, "post_not_found", "post not found")
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	access, err := chat.RequireRoomMember(ctx, s.st.DB(), roomID, p.UserID)
	if errors.Is(err, chat.ErrRoomHidden) {
		return nil, httpx.Error(connect.CodeNotFound, "post_not_found", "post not found")
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if access.Kind != chatv1.RoomKind_ROOM_KIND_FORUM {
		return nil, httpx.Error(connect.CodeFailedPrecondition, "room_kind_mismatch", "forum RPCs require a FORUM room")
	}
	if postDel != nil {
		return nil, httpx.Error(connect.CodeFailedPrecondition, "post_deleted", "post is deleted")
	}

	parentID := ""
	depth := uint32(1)
	if req.Msg.ParentCommentId != "" {
		var (
			parentPostID string
			parentDel    *time.Time
		)
		err := tx.QueryRow(ctx, `SELECT post_id, depth, deleted_at FROM forum_comments WHERE id = $1 FOR SHARE`, req.Msg.ParentCommentId).Scan(&parentPostID, &depth, &parentDel)
		if store.IsNoRows(err) {
			return nil, httpx.Error(connect.CodeNotFound, "comment_not_found", "parent comment not found")
		}
		if err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
		if parentPostID != req.Msg.PostId {
			return nil, httpx.Error(connect.CodeInvalidArgument, "parent_post_mismatch", "parent comment belongs to another post")
		}
		if parentDel != nil {
			return nil, httpx.Error(connect.CodeFailedPrecondition, "comment_deleted", "parent comment is deleted")
		}
		depth++
		if depth > 8 {
			return nil, httpx.Error(connect.CodeFailedPrecondition, "max_depth_exceeded", "comment depth exceeds 8")
		}
		parentID = req.Msg.ParentCommentId
	}

	existing, err := scanComment(tx.QueryRow(ctx, `SELECT `+commentColumns+` FROM forum_comments c
		WHERE c.post_id = $1 AND c.author_id = $2 AND c.client_comment_id = $3`, req.Msg.PostId, p.UserID, clientID))
	if err == nil {
		if existing.Body != req.Msg.Body || existing.ParentID != parentID {
			return nil, httpx.Error(connect.CodeAlreadyExists, "idempotency_key_reused", "client_comment_id reused with a different payload")
		}
		return connect.NewResponse(existing.proto(chatv1.ForumVoteValue_FORUM_VOTE_VALUE_NONE)), nil
	}
	if !store.IsNoRows(err) {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}

	var lastSeq int64
	if err := tx.QueryRow(ctx, `SELECT last_seq FROM rooms WHERE id = $1 FOR UPDATE`, roomID).Scan(&lastSeq); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	seq := lastSeq + 1
	now := time.Now().UTC()
	id := newUUIDv7()
	var parentParam *string
	if parentID != "" {
		parentParam = &parentID
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO forum_comments (id, room_id, post_id, room_seq, author_id, client_comment_id,
		                            parent_comment_id, depth, body, created_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
		id, roomID, req.Msg.PostId, seq, p.UserID, clientID, parentParam, depth, req.Msg.Body, now); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if parentParam != nil {
		if _, err := tx.Exec(ctx, `
			UPDATE forum_comments SET reply_count = (
				SELECT count(*) FROM forum_comments WHERE parent_comment_id = $1 AND deleted_at IS NULL
			) WHERE id = $1`, *parentParam); err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
	}
	if _, err := tx.Exec(ctx, `
		UPDATE forum_posts SET comment_count = (
			SELECT count(*) FROM forum_comments WHERE post_id = $1 AND deleted_at IS NULL
		) WHERE id = $1`, req.Msg.PostId); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if _, err := tx.Exec(ctx, `UPDATE rooms SET last_seq = $2, last_activity_at = $3 WHERE id = $1`, roomID, seq, now); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	row, err := scanComment(s.st.DB().QueryRow(ctx, `SELECT `+commentColumns+` FROM forum_comments c WHERE c.id = $1`, id))
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	comment := row.proto(chatv1.ForumVoteValue_FORUM_VOTE_VALUE_NONE)
	s.publish(ctx, roomID, &chatv1.RoomEvent{
		Version: 1, RoomId: roomID, RoomSeq: seq,
		Type:          chatv1.EventType_EVENT_TYPE_FORUM_COMMENT_CREATED,
		CommittedAtMs: now.UnixMilli(),
		Payload:       &chatv1.RoomEvent_ForumComment{ForumComment: comment},
	})
	return connect.NewResponse(comment), nil
}

func (s *Service) DeleteForumComment(ctx context.Context, req *connect.Request[chatv1.DeleteForumCommentRequest]) (*connect.Response[chatv1.ForumComment], error) {
	p, ok := auth.PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	if req.Msg.CommentId == "" {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_id", "comment_id is required")
	}
	tx, err := s.st.DB().Begin(ctx)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	row, err := scanComment(tx.QueryRow(ctx, `SELECT `+commentColumns+` FROM forum_comments c WHERE c.id = $1 FOR UPDATE`, req.Msg.CommentId))
	if store.IsNoRows(err) {
		return nil, httpx.Error(connect.CodeNotFound, "comment_not_found", "comment not found")
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	access, err := chat.RequireRoomMember(ctx, s.st.DB(), row.RoomID, p.UserID)
	if errors.Is(err, chat.ErrRoomHidden) {
		return nil, httpx.Error(connect.CodeNotFound, "comment_not_found", "comment not found")
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if access.Kind != chatv1.RoomKind_ROOM_KIND_FORUM {
		return nil, httpx.Error(connect.CodeFailedPrecondition, "room_kind_mismatch", "forum RPCs require a FORUM room")
	}
	if row.AuthorID != p.UserID && access.Role != chatv1.MemberRole_MEMBER_ROLE_ADMIN && access.Role != chatv1.MemberRole_MEMBER_ROLE_OWNER {
		return nil, httpx.Error(connect.CodePermissionDenied, "not_allowed", "not allowed to delete comment")
	}
	if row.DeletedAt != nil {
		return connect.NewResponse(row.proto(chatv1.ForumVoteValue_FORUM_VOTE_VALUE_NONE)), nil
	}
	now := time.Now().UTC()
	if _, err := tx.Exec(ctx, `UPDATE forum_comments SET deleted_at = $2 WHERE id = $1`, row.ID, now); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if row.ParentID != "" {
		if _, err := tx.Exec(ctx, `
			UPDATE forum_comments SET reply_count = (
				SELECT count(*) FROM forum_comments WHERE parent_comment_id = $1 AND deleted_at IS NULL
			) WHERE id = $1`, row.ParentID); err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
	}
	if _, err := tx.Exec(ctx, `
		UPDATE forum_posts SET comment_count = (
			SELECT count(*) FROM forum_comments WHERE post_id = $1 AND deleted_at IS NULL
		) WHERE id = $1`, row.PostID); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	var lastSeq int64
	if err := tx.QueryRow(ctx, `SELECT last_seq FROM rooms WHERE id = $1 FOR UPDATE`, row.RoomID).Scan(&lastSeq); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	seq := lastSeq + 1
	if _, err := tx.Exec(ctx, `UPDATE rooms SET last_seq = $2, last_activity_at = $3 WHERE id = $1`, row.RoomID, seq, now); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	row.DeletedAt = &now
	comment := row.proto(chatv1.ForumVoteValue_FORUM_VOTE_VALUE_NONE)
	s.publish(ctx, row.RoomID, &chatv1.RoomEvent{
		Version: 1, RoomId: row.RoomID, RoomSeq: seq,
		Type:          chatv1.EventType_EVENT_TYPE_FORUM_COMMENT_DELETED,
		CommittedAtMs: now.UnixMilli(),
		Payload:       &chatv1.RoomEvent_ForumComment{ForumComment: comment},
	})
	return connect.NewResponse(comment), nil
}

func (s *Service) SetForumVote(ctx context.Context, req *connect.Request[chatv1.SetForumVoteRequest]) (*connect.Response[chatv1.ForumVoteResult], error) {
	p, ok := auth.PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	targetType := int16(req.Msg.TargetType)
	if targetType != 1 && targetType != 2 {
		return nil, httpx.Error(connect.CodeInvalidArgument, "unsupported_value", "unsupported target_type")
	}
	switch req.Msg.Value {
	case chatv1.ForumVoteValue_FORUM_VOTE_VALUE_UP, chatv1.ForumVoteValue_FORUM_VOTE_VALUE_DOWN, chatv1.ForumVoteValue_FORUM_VOTE_VALUE_NONE:
	default:
		return nil, httpx.Error(connect.CodeInvalidArgument, "unsupported_value", "unsupported vote value")
	}
	if req.Msg.TargetId == "" {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_id", "target_id is required")
	}
	tx, err := s.st.DB().Begin(ctx)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	var (
		table, roomID, postID string
		notFoundReason        string
		deletedReason         string
		del                   *time.Time
	)
	if targetType == 1 {
		table, notFoundReason, deletedReason = "forum_posts", "post_not_found", "post_deleted"
		err = tx.QueryRow(ctx, `SELECT room_id, deleted_at FROM forum_posts WHERE id = $1 FOR UPDATE`, req.Msg.TargetId).Scan(&roomID, &del)
	} else {
		table, notFoundReason, deletedReason = "forum_comments", "comment_not_found", "comment_deleted"
		err = tx.QueryRow(ctx, `SELECT room_id, post_id, deleted_at FROM forum_comments WHERE id = $1 FOR UPDATE`, req.Msg.TargetId).Scan(&roomID, &postID, &del)
	}
	if store.IsNoRows(err) {
		return nil, httpx.Error(connect.CodeNotFound, notFoundReason, "vote target not found")
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	access, err := chat.RequireRoomMember(ctx, s.st.DB(), roomID, p.UserID)
	if errors.Is(err, chat.ErrRoomHidden) {
		return nil, httpx.Error(connect.CodeNotFound, notFoundReason, "vote target not found")
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if access.Kind != chatv1.RoomKind_ROOM_KIND_FORUM {
		return nil, httpx.Error(connect.CodeFailedPrecondition, "room_kind_mismatch", "forum RPCs require a FORUM room")
	}
	if del != nil {
		return nil, httpx.Error(connect.CodeFailedPrecondition, deletedReason, "vote target is deleted")
	}

	var oldValue int16
	err = tx.QueryRow(ctx, `SELECT value FROM forum_votes WHERE target_type = $1 AND target_id = $2 AND user_id = $3`,
		targetType, req.Msg.TargetId, p.UserID).Scan(&oldValue)
	if err != nil && !store.IsNoRows(err) {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	desired := int16(0)
	if req.Msg.Value == chatv1.ForumVoteValue_FORUM_VOTE_VALUE_UP {
		desired = 1
	} else if req.Msg.Value == chatv1.ForumVoteValue_FORUM_VOTE_VALUE_DOWN {
		desired = 2
	}

	var (
		upvotes, downvotes int32
	)
	query := `SELECT upvotes, downvotes FROM ` + table + ` WHERE id = $1`
	if oldValue == desired {
		if err := tx.QueryRow(ctx, query, req.Msg.TargetId).Scan(&upvotes, &downvotes); err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
		return connect.NewResponse(&chatv1.ForumVoteResult{
			Score:     int64(upvotes) - int64(downvotes),
			Upvotes:   uint32(upvotes),
			Downvotes: uint32(downvotes),
			MyVote:    voteValue(oldValue),
		}), nil
	}
	if desired == 0 {
		if _, err := tx.Exec(ctx, `DELETE FROM forum_votes WHERE target_type = $1 AND target_id = $2 AND user_id = $3`,
			targetType, req.Msg.TargetId, p.UserID); err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
	} else if _, err := tx.Exec(ctx, `
		INSERT INTO forum_votes (target_type, target_id, user_id, value, updated_at)
		VALUES ($1, $2, $3, $4, now())
		ON CONFLICT (target_type, target_id, user_id)
		DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
		targetType, req.Msg.TargetId, p.UserID, desired); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}

	now := time.Now().UTC()
	if err := tx.QueryRow(ctx, `UPDATE `+table+` SET upvotes = upvotes + $2::int, downvotes = downvotes + $3::int, score = (upvotes + $2::int) - (downvotes + $3::int) WHERE id = $1 RETURNING upvotes, downvotes`,
		req.Msg.TargetId, delta(oldValue, desired, 1), delta(oldValue, desired, 2)).Scan(&upvotes, &downvotes); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	var lastSeq int64
	if err := tx.QueryRow(ctx, `SELECT last_seq FROM rooms WHERE id = $1 FOR UPDATE`, roomID).Scan(&lastSeq); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	seq := lastSeq + 1
	if _, err := tx.Exec(ctx, `UPDATE rooms SET last_seq = $2, last_activity_at = $3 WHERE id = $1`, roomID, seq, now); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}

	result := &chatv1.ForumVoteResult{
		Score:     int64(upvotes) - int64(downvotes),
		Upvotes:   uint32(upvotes),
		Downvotes: uint32(downvotes),
		MyVote:    voteValue(desired),
	}
	eventVote := desired
	if eventVote == 0 {
		// ForumVoteValue NONE = 3 in events.
		eventVote = 3
	}
	s.publish(ctx, roomID, &chatv1.RoomEvent{
		Version: 1, RoomId: roomID, RoomSeq: seq,
		Type:          chatv1.EventType_EVENT_TYPE_FORUM_VOTE_UPDATED,
		CommittedAtMs: now.UnixMilli(),
		Payload: &chatv1.RoomEvent_ForumVoteUpdated{ForumVoteUpdated: &chatv1.ForumVoteUpdated{
			TargetType: req.Msg.TargetType,
			TargetId:   req.Msg.TargetId,
			PostId:     postID,
			ActorId:    p.UserID,
			Value:      chatv1.ForumVoteValue(eventVote),
			Score:      result.Score,
			Upvotes:    result.Upvotes,
			Downvotes:  result.Downvotes,
		}},
	})
	return connect.NewResponse(result), nil
}

// delta calculates the change to the upvote (kind=1) or downvote (kind=2)
// counter when a voter moves from old to new.
func delta(old, new, kind int16) int32 {
	var d int32
	if old == kind {
		d--
	}
	if new == kind {
		d++
	}
	return d
}

func newUUIDv7() string {
	if id, err := uuid.NewV7(); err == nil {
		return id.String()
	}
	return uuid.NewString()
}
