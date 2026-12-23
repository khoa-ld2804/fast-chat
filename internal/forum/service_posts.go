package forum

// service_posts.go owns forum post listing pagination, creation, soft-delete,
// post row scanning, and post proto conversion.

import (
	"context"
	"errors"
	"strings"
	"time"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"
	"google.golang.org/protobuf/types/known/timestamppb"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/auth"
	"example.com/chat/internal/chat"
	"example.com/chat/internal/httpx"
	"example.com/chat/internal/store"
)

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
