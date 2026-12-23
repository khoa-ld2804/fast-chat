package forum

// service_comments.go owns forum comment row scanning, proto conversion, and
// the list/create/delete comment RPC flows with reply-count maintenance.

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
