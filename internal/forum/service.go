// Package forum implements ForumService for FORUM rooms.
package forum

// service.go declares the ForumService handler facade; RPC groups live in
// neighboring service_*.go files alongside shared cursor, validation, and
// event helpers.

import (
	"example.com/chat/gen/go/chat/v1/chatv1connect"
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
