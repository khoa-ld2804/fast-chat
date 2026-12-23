package forum

// service_events.go owns forum room membership checks and best-effort
// realtime event publication.

import (
	"context"
	"errors"
	"time"

	"connectrpc.com/connect"
	"google.golang.org/protobuf/proto"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/chat"
	"example.com/chat/internal/httpx"
	"example.com/chat/internal/store"
)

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
