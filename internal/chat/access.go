package chat

import (
	"context"
	"errors"
	"fmt"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/httpx"
)

// ErrRoomHidden is returned for nonexistent and non-member rooms alike so
// callers cannot enumerate rooms (docs/10 §2).
var ErrRoomHidden = errors.New("room not found")

// RoomAccess is the caller's visibility and role in a room.
type RoomAccess struct {
	Kind    chatv1.RoomKind
	LastSeq int64
	Role    chatv1.MemberRole
}

type roomQuerier interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}

// RequireRoomMember checks that userID is a member of roomID and returns room
// metadata. Non-members and missing rooms both yield ErrRoomHidden.
func RequireRoomMember(ctx context.Context, pool *pgxpool.Pool, roomID, userID string) (RoomAccess, error) {
	return queryRoomAccess(ctx, pool, roomID, userID)
}

func queryRoomAccess(ctx context.Context, q roomQuerier, roomID, userID string) (RoomAccess, error) {
	if roomID == "" || userID == "" {
		return RoomAccess{}, ErrRoomHidden
	}
	var (
		kind int16
		role int16
		last int64
	)
	err := q.QueryRow(ctx, `
		SELECT r.kind, m.role, r.last_seq
		FROM rooms r JOIN room_members m ON m.room_id = r.id
		WHERE r.id = $1 AND m.user_id = $2`, roomID, userID).Scan(&kind, &role, &last)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return RoomAccess{}, ErrRoomHidden
		}
		return RoomAccess{}, fmt.Errorf("check room membership: %w", err)
	}
	return RoomAccess{Kind: chatv1.RoomKind(kind), LastSeq: last, Role: chatv1.MemberRole(role)}, nil
}

// isMessageRoomKind reports whether message RPCs are valid in kind.
func isMessageRoomKind(kind chatv1.RoomKind) bool {
	return kind == chatv1.RoomKind_ROOM_KIND_GROUP || kind == chatv1.RoomKind_ROOM_KIND_DIRECT
}

// requireMessageRoom resolves membership and enforces the GROUP/DIRECT binding
// for message RPCs. Hidden/missing rooms map to missingReason.
func requireMessageRoom(ctx context.Context, q roomQuerier, roomID, userID, missingReason string) (RoomAccess, error) {
	access, err := queryRoomAccess(ctx, q, roomID, userID)
	if errors.Is(err, ErrRoomHidden) {
		message := "room not found"
		if missingReason == "message_not_found" {
			message = "message not found"
		}
		return RoomAccess{}, httpx.Error(connect.CodeNotFound, missingReason, message)
	}
	if err != nil {
		return RoomAccess{}, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if !isMessageRoomKind(access.Kind) {
		return RoomAccess{}, httpx.Error(connect.CodeFailedPrecondition, "room_kind_mismatch", "message RPCs require a GROUP or DIRECT room")
	}
	return access, nil
}
