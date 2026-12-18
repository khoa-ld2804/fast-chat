package chat

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	chatv1 "example.com/chat/gen/go/chat/v1"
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

// RequireRoomMember checks that userID is a member of roomID and returns room
// metadata. Non-members and missing rooms both yield ErrRoomHidden.
func RequireRoomMember(ctx context.Context, pool *pgxpool.Pool, roomID, userID string) (RoomAccess, error) {
	if roomID == "" || userID == "" {
		return RoomAccess{}, ErrRoomHidden
	}
	var (
		kind int16
		role int16
		last int64
	)
	err := pool.QueryRow(ctx, `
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
