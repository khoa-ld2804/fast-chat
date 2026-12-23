package chat

// messages.go keeps the MessageService type, constructor, limits, and the
// best-effort room event publisher; RPC handlers, rows, attachments, and
// validators live in the neighboring messages_*.go files.

import (
	"context"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/gen/go/chat/v1/chatv1connect"
	"example.com/chat/internal/realtime"
	"example.com/chat/internal/store"
)

const (
	maxMessageTextBytes = 16 * 1024
	maxAttachments      = 10
)

// MessageService implements MessageService.
type MessageService struct {
	chatv1connect.UnimplementedMessageServiceHandler
	st  *store.Store
	pub realtime.Publisher
}

// NewMessageService builds the MessageService handler.
func NewMessageService(st *store.Store, pub realtime.Publisher) *MessageService {
	if pub == nil {
		pub = realtime.NopPublisher{}
	}
	return &MessageService{st: st, pub: pub}
}

// REWRITE FLOW 1 (realtime publish): disabled in repo dev code; old body is
// kept commented below as reference, not deleted.
//
// WHY this shape: the message row is committed first and Centrifugo fan-out is
// best-effort. Realtime delivery is only a low-latency hint; durable room_seq
// history remains the source of truth so clients can fill gaps/reconnects via
// GetHistory. Publishing uses a detached timeout because a client disconnect
// must not cancel fan-out after the DB commit, and publish errors are ignored so
// a Centrifugo outage never fails a successfully stored message.
func (s *MessageService) publishRoomEvent(ctx context.Context, roomID string, ev *chatv1.RoomEvent) {
	/*
		raw, err := proto.Marshal(ev)
		if err != nil {
			return
		}
		pctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
		defer cancel()
		_ = s.pub.PublishProto(pctx, "room:"+roomID, raw)
	*/
	_ = s
	_ = ctx
	_ = roomID
	_ = ev
}
