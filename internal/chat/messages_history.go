package chat

// messages_history.go owns the GetHistory RPC flow for durable room_seq
// pagination and reaction hydration.

import (
	"context"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/auth"
	"example.com/chat/internal/httpx"
)

func (s *MessageService) GetHistory(ctx context.Context, req *connect.Request[chatv1.GetHistoryRequest]) (*connect.Response[chatv1.GetHistoryResponse], error) {
	p, ok := auth.PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	limit := int(req.Msg.Limit)
	if limit == 0 {
		limit = 50
	}
	if limit < 0 || limit > 200 {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_limit", "limit must be 1..200")
	}
	if req.Msg.AfterSeq < 0 || req.Msg.BeforeSeq < 0 || (req.Msg.AfterSeq > 0 && req.Msg.BeforeSeq > 0 && req.Msg.AfterSeq >= req.Msg.BeforeSeq) {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_range", "invalid history range")
	}
	if _, err := requireMessageRoom(ctx, s.st.DB(), req.Msg.RoomId, p.UserID, "room_not_found"); err != nil {
		return nil, err
	}

	var (
		rows pgx.Rows
		err  error
	)
	if req.Msg.BeforeSeq > 0 {
		rows, err = s.st.DB().Query(ctx, `SELECT `+messageColumns+` FROM messages
			WHERE room_id = $1 AND room_seq < $2 AND ($3 = 0 OR room_seq > $3)
			ORDER BY room_seq DESC LIMIT $4`, req.Msg.RoomId, req.Msg.BeforeSeq, req.Msg.AfterSeq, limit+1)
	} else {
		rows, err = s.st.DB().Query(ctx, `SELECT `+messageColumns+` FROM messages
			WHERE room_id = $1 AND room_seq > $2
			ORDER BY room_seq ASC LIMIT $3`, req.Msg.RoomId, req.Msg.AfterSeq, limit+1)
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer rows.Close()

	var collected []messageRow
	for rows.Next() {
		row, err := scanMessageRow(rows)
		if err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
		collected = append(collected, row)
	}
	if err := rows.Err(); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	hasMore := len(collected) > limit
	if hasMore {
		collected = collected[:limit]
	}
	if req.Msg.BeforeSeq > 0 {
		for i, j := 0, len(collected)-1; i < j; i, j = i+1, j-1 {
			collected[i], collected[j] = collected[j], collected[i]
		}
	}
	resp := &chatv1.GetHistoryResponse{HasMore: hasMore}
	for _, row := range collected {
		pm, err := row.proto()
		if err != nil {
			return nil, httpx.Error(connect.CodeInternal, "internal", "failed to decode stored message")
		}
		resp.Messages = append(resp.Messages, pm)
	}
	if err := attachReactions(ctx, s.st.DB(), resp.Messages, p.UserID); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if n := len(resp.Messages); n > 0 {
		resp.FirstSeq = resp.Messages[0].RoomSeq
		resp.LastSeq = resp.Messages[n-1].RoomSeq
	}
	return connect.NewResponse(resp), nil
}
