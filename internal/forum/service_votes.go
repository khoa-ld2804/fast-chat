package forum

// service_votes.go owns the SetForumVote RPC flow, vote counter deltas, and
// vote-updated realtime events for posts and comments.

import (
	"context"
	"errors"
	"time"

	"connectrpc.com/connect"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/auth"
	"example.com/chat/internal/chat"
	"example.com/chat/internal/httpx"
	"example.com/chat/internal/store"
)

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
