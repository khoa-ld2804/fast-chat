// live_e2e_fixture_test.go owns the shared clients, identifiers, and auth
// header helper passed to live end-to-end test phases.
package auth

import (
	"context"
	"net/http"

	chatv1connect "example.com/chat/gen/go/chat/v1/chatv1connect"
)

type liveE2EClients struct {
	base    string
	mailpit string
	uniq    string
	ctx     context.Context
	authC   chatv1connect.AuthServiceClient
	sessC   chatv1connect.SessionServiceClient
	roomC   chatv1connect.RoomServiceClient
	msgC    chatv1connect.MessageServiceClient
	forumC  chatv1connect.ForumServiceClient
	docC    chatv1connect.DocumentServiceClient
	pushC   chatv1connect.PushServiceClient
}

func withLiveAuth(tok string, req interface{ Header() http.Header }) {
	req.Header().Set("Authorization", "Bearer "+tok)
}
