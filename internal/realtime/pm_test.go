package realtime

import (
	"context"
	"strconv"
	"testing"
	"time"

	"connectrpc.com/connect"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/auth"
)

func tokenReq(projects ...string) *connect.Request[chatv1.GetRealtimeTokenRequest] {
	return connect.NewRequest(&chatv1.GetRealtimeTokenRequest{ProjectIds: projects})
}

func TestProjectChannelsFeatureFlagAndAuth(t *testing.T) {
	ctx := auth.WithPrincipal(context.Background(), auth.Principal{UserID: "alex"})
	cfg := TokenConfig{WSURL: "ws://x", TokenSecret: "secret", TokenTTL: time.Minute}
	svc := NewService(NopPublisher{}, func(context.Context) (string, bool) { return "alex", true }, nil, cfg)
	_, err := svc.GetRealtimeToken(ctx, tokenReq("prj_1"))
	var cerr *connect.Error
	if err == nil || !asConnect(err, &cerr) || cerr.Code() != connect.CodeUnimplemented {
		t.Fatalf("flag off err = %v, want unimplemented", err)
	}

	calls := 0
	cfg.PMEnabled = true
	cfg.ProjectAccess = func(_ context.Context, uid string, ids []string) (map[string]struct{}, error) {
		calls++
		if uid != "alex" {
			t.Fatalf("unexpected uid %q", uid)
		}
		return map[string]struct{}{ids[0]: {}}, nil
	}
	svc = NewService(NopPublisher{}, func(context.Context) (string, bool) { return "alex", true }, nil, cfg)
	resp, err := svc.GetRealtimeToken(ctx, tokenReq("prj_1"))
	if err != nil {
		t.Fatalf("authorized project token: %v", err)
	}
	found := false
	for _, ct := range resp.Msg.ChannelTokens {
		if ct.Channel == "project:prj_1" {
			found = true
		}
	}
	if !found || calls != 1 {
		t.Fatalf("project channel missing or access not checked: %v calls=%d", resp.Msg.ChannelTokens, calls)
	}
	// One hidden project rejects the whole request, no partial auth.
	_, err = svc.GetRealtimeToken(ctx, tokenReq("prj_1", "prj_hidden"))
	if cerr == nil || !asConnect(err, &cerr) || cerr.Code() != connect.CodeNotFound {
		t.Fatalf("hidden project err = %v, want not_found", err)
	}
	// >50 project channels.
	ids := make([]string, 51)
	for i := range ids {
		ids[i] = "p" + strconv.Itoa(i)
	}
	_, err = svc.GetRealtimeToken(ctx, tokenReq(ids...))
	if cerr == nil || !asConnect(err, &cerr) || cerr.Code() != connect.CodeResourceExhausted {
		t.Fatalf("too many projects err = %v, want resource_exhausted", err)
	}
}

func asConnect(err error, out **connect.Error) bool {
	if err == nil {
		return false
	}
	if ce, ok := err.(*connect.Error); ok {
		*out = ce
		return true
	}
	return false
}
