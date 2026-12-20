// Package chat implements RoomService and MessageService.
package chat

import (
	"context"
	"errors"
	"strings"
	"time"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"
	"google.golang.org/protobuf/types/known/timestamppb"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/gen/go/chat/v1/chatv1connect"
	"example.com/chat/internal/auth"
	"example.com/chat/internal/httpx"
	"example.com/chat/internal/store"
)

// RoomService implements RoomService read/read-state RPCs. Create/Join/Leave
// are stubbed for the rooms feature worker.
type RoomService struct {
	chatv1connect.UnimplementedRoomServiceHandler
	st *store.Store
}

// NewRoomService builds the RoomService handler.
func NewRoomService(st *store.Store) *RoomService { return &RoomService{st: st} }

func (s *RoomService) ListRooms(ctx context.Context, req *connect.Request[chatv1.ListRoomsRequest]) (*connect.Response[chatv1.ListRoomsResponse], error) {
	p, ok := auth.PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	limit := int(req.Msg.PageSize)
	if limit == 0 {
		limit = 50
	}
	if limit > 200 {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_page_size", "page_size must be <= 200")
	}
	var (
		cursorAt *time.Time
		cursorID string
	)
	if req.Msg.Cursor != "" {
		cur, err := decodeRoomCursor(req.Msg.Cursor)
		if err != nil {
			return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_cursor", "invalid cursor")
		}
		at := time.UnixMicro(cur.ActivityAtUs).UTC()
		cursorAt, cursorID = &at, cur.ID
	}
	workspaceFilter := strings.TrimSpace(req.Msg.WorkspaceId)
	rows, err := s.st.DB().Query(ctx, `
		SELECT r.id, r.kind, r.name, r.topic, r.owner_id, r.last_seq,
		       r.last_activity_at, r.created_at, COALESCE(r.workspace_id, ''),
		       COALESCE(rs.last_read_seq, 0), rs.updated_at
		FROM rooms r
		JOIN room_members m ON m.room_id = r.id AND m.user_id = $1
		LEFT JOIN read_states rs ON rs.room_id = r.id AND rs.user_id = $1
		WHERE ($2::timestamptz IS NULL OR (r.last_activity_at, r.id) < ($2, $3))
		  AND ($5 = '' OR r.workspace_id = $5)
		ORDER BY r.last_activity_at DESC, r.id DESC
		LIMIT $4`, p.UserID, cursorAt, cursorID, limit+1, workspaceFilter)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer rows.Close()

	resp := &chatv1.ListRoomsResponse{}
	var (
		lastActivity time.Time
		lastID       string
	)
	for rows.Next() {
		var (
			r                     chatv1.Room
			kind                  int16
			activityAt, createdAt time.Time
			lastRead              int64
			readUpdatedAt         *time.Time
		)
		if err := rows.Scan(&r.Id, &kind, &r.Name, &r.Topic, &r.OwnerId, &r.LastSeq,
			&activityAt, &createdAt, &r.WorkspaceId, &lastRead, &readUpdatedAt); err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
		if len(resp.Rooms) == limit {
			resp.NextCursor = encodeRoomCursor(lastActivity, lastID)
			break
		}
		lastActivity, lastID = activityAt, r.Id
		r.Kind = chatv1.RoomKind(kind)
		r.LastActivityAtMs = activityAt.UnixMilli()
		r.CreatedAt = timestamppb.New(createdAt)
		resp.Rooms = append(resp.Rooms, &r)
		if readUpdatedAt != nil {
			resp.ReadStates = append(resp.ReadStates, &chatv1.ReadState{
				RoomId:      r.Id,
				UserId:      p.UserID,
				LastReadSeq: lastRead,
				UpdatedAt:   timestamppb.New(*readUpdatedAt),
			})
		}
	}
	if err := rows.Err(); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	return connect.NewResponse(resp), nil
}

func (s *RoomService) GetRoom(ctx context.Context, req *connect.Request[chatv1.GetRoomRequest]) (*connect.Response[chatv1.Room], error) {
	p, ok := auth.PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	var (
		r                       chatv1.Room
		kind                    int16
		lastActivity, createdAt time.Time
	)
	err := s.st.DB().QueryRow(ctx, `
		SELECT r.id, r.kind, r.name, r.topic, r.owner_id, r.last_seq, r.last_activity_at, r.created_at, COALESCE(r.workspace_id, '')
		FROM rooms r JOIN room_members m ON m.room_id = r.id AND m.user_id = $2
		WHERE r.id = $1`, req.Msg.RoomId, p.UserID).Scan(
		&r.Id, &kind, &r.Name, &r.Topic, &r.OwnerId, &r.LastSeq, &lastActivity, &createdAt, &r.WorkspaceId)
	if store.IsNoRows(err) {
		return nil, httpx.Error(connect.CodeNotFound, "room_not_found", "room not found")
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	r.Kind = chatv1.RoomKind(kind)
	r.LastActivityAtMs = lastActivity.UnixMilli()
	r.CreatedAt = timestamppb.New(createdAt)
	return connect.NewResponse(&r), nil
}

func (s *RoomService) MarkRead(ctx context.Context, req *connect.Request[chatv1.MarkReadRequest]) (*connect.Response[chatv1.ReadState], error) {
	p, ok := auth.PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	if req.Msg.UpToSeq < 0 {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_up_to_seq", "up_to_seq must be >= 0")
	}
	access, err := RequireRoomMember(ctx, s.st.DB(), req.Msg.RoomId, p.UserID)
	if errors.Is(err, ErrRoomHidden) {
		return nil, httpx.Error(connect.CodeNotFound, "room_not_found", "room not found")
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	seq := min(req.Msg.UpToSeq, access.LastSeq)
	var updatedAt time.Time
	err = s.st.DB().QueryRow(ctx, `
		INSERT INTO read_states (room_id, user_id, last_read_seq, updated_at)
		VALUES ($1, $2, $3, now())
		ON CONFLICT (room_id, user_id) DO UPDATE
		SET last_read_seq = GREATEST(read_states.last_read_seq, EXCLUDED.last_read_seq),
		    updated_at = now()
		RETURNING last_read_seq, updated_at`, req.Msg.RoomId, p.UserID, seq).Scan(&seq, &updatedAt)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	return connect.NewResponse(&chatv1.ReadState{
		RoomId:      req.Msg.RoomId,
		UserId:      p.UserID,
		LastReadSeq: seq,
		UpdatedAt:   timestamppb.New(updatedAt),
	}), nil
}

func (s *RoomService) GetReadStates(ctx context.Context, req *connect.Request[chatv1.GetReadStatesRequest]) (*connect.Response[chatv1.GetReadStatesResponse], error) {
	p, ok := auth.PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	rows, err := s.st.DB().Query(ctx, `
		SELECT rs.room_id, rs.last_read_seq, rs.updated_at
		FROM read_states rs
		JOIN room_members m ON m.room_id = rs.room_id AND m.user_id = $1
		WHERE rs.user_id = $1
		  AND (cardinality($2::text[]) = 0 OR rs.room_id = ANY($2))
		ORDER BY rs.room_id ASC`, p.UserID, req.Msg.RoomIds)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer rows.Close()
	resp := &chatv1.GetReadStatesResponse{}
	for rows.Next() {
		var (
			rs        chatv1.ReadState
			updatedAt time.Time
		)
		if err := rows.Scan(&rs.RoomId, &rs.LastReadSeq, &updatedAt); err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
		rs.UserId = p.UserID
		rs.UpdatedAt = timestamppb.New(updatedAt)
		resp.ReadStates = append(resp.ReadStates, &rs)
	}
	if err := rows.Err(); err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	return connect.NewResponse(resp), nil
}
