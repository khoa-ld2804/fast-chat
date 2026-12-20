package realtime

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"connectrpc.com/connect"
	"google.golang.org/protobuf/proto"

	chatv1 "example.com/chat/gen/go/chat/v1"
)

func errReason(t *testing.T, err error) string {
	t.Helper()
	var ce *connect.Error
	if !errors.As(err, &ce) {
		t.Fatalf("not a connect error: %v", err)
	}
	for _, d := range ce.Details() {
		v, verr := d.Value()
		if verr != nil {
			continue
		}
		if info, ok := v.(*chatv1.ErrorInfo); ok {
			return info.GetReason()
		}
	}
	return ""
}

type testClaimsKey struct{}

type recordingPublisher struct {
	channel string
	data    []byte
}

func (p *recordingPublisher) PublishProto(_ context.Context, channel string, data []byte) error {
	p.channel = channel
	p.data = data
	return nil
}

type stubPresence struct {
	users []string
	err   error
}

func (s stubPresence) Presence(context.Context, string) ([]string, error) {
	return s.users, s.err
}

func newTestService(pub Publisher, rooms ...string) *Service {
	s := NewService(pub, func(ctx context.Context) (string, bool) {
		uid, _ := ctx.Value(testClaimsKey{}).(string)
		return uid, uid != ""
	}, nil, TokenConfig{
		WSURL:       "ws://centrifugo.test:58000/connection/websocket",
		TokenSecret: "test-secret",
		TokenTTL:    10 * time.Minute,
	})
	s.membership = func(_ context.Context, _ string, roomIDs []string) (map[string]struct{}, error) {
		out := map[string]struct{}{}
		for _, id := range roomIDs {
			for _, ok := range rooms {
				if id == ok {
					out[id] = struct{}{}
				}
			}
		}
		return out, nil
	}
	return s
}

func ctxWithUser(uid string) context.Context {
	return context.WithValue(context.Background(), testClaimsKey{}, uid)
}

func verifyHS256(t *testing.T, token, secret string) map[string]any {
	t.Helper()
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		t.Fatalf("token parts = %d, want 3", len(parts))
	}
	headerRaw, _ := base64.RawURLEncoding.DecodeString(parts[0])
	if string(headerRaw) != `{"alg":"HS256","typ":"JWT"}` {
		t.Fatalf("header = %s", headerRaw)
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(parts[0] + "." + parts[1]))
	want := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	if !hmac.Equal([]byte(want), []byte(parts[2])) {
		t.Fatalf("signature mismatch")
	}
	claims, err := ParseClaims(token)
	if err != nil {
		t.Fatalf("ParseClaims: %v", err)
	}
	return claims
}

func TestTokenIssuerClaims(t *testing.T) {
	issuer := NewTokenIssuer("top-secret")
	fixed := time.Unix(1_800_000_000, 0)
	issuer.now = func() time.Time { return fixed }

	conn, channels, exp, err := issuer.MintTokenSet("user-1", []string{"user:user-1", "room:r1"}, 10*time.Minute)
	if err != nil {
		t.Fatalf("MintTokenSet: %v", err)
	}
	if !exp.Equal(fixed.Add(10*time.Minute)) || exp.Unix()%1 != 0 {
		t.Fatalf("expiry = %v", exp)
	}
	cc := verifyHS256(t, conn, "top-secret")
	if cc["sub"] != "user-1" || int64(cc["exp"].(float64)) != exp.Unix() {
		t.Fatalf("connection claims = %v", cc)
	}
	if _, ok := cc["channel"]; ok {
		t.Fatalf("connection token must not carry channel claim: %v", cc)
	}
	if len(channels) != 2 || channels[0].Channel != "user:user-1" || channels[1].Channel != "room:r1" {
		t.Fatalf("channels = %+v", channels)
	}
	for _, ct := range channels {
		sc := verifyHS256(t, ct.Token, "top-secret")
		if sc["sub"] != "user-1" || sc["channel"] != ct.Channel || int64(sc["exp"].(float64)) != exp.Unix() {
			t.Fatalf("subscription claims for %s = %v", ct.Channel, sc)
		}
	}
	if _, _, err := NewTokenIssuer("").ConnectionToken("u", time.Minute); err == nil {
		t.Fatal("expected error for empty secret")
	}
	if _, _, err := issuer.ConnectionToken("", time.Minute); err == nil {
		t.Fatal("expected error for empty user")
	}
	if _, _, err := issuer.ConnectionToken("u", 0); err == nil {
		t.Fatal("expected error for zero ttl")
	}
}

func TestGetRealtimeToken(t *testing.T) {
	pub := &recordingPublisher{}
	svc := newTestService(pub, "r1", "r2")

	if _, err := svc.GetRealtimeToken(context.Background(), connect.NewRequest(&chatv1.GetRealtimeTokenRequest{})); connect.CodeOf(err) != connect.CodeUnauthenticated {
		t.Fatalf("unauthenticated code = %v", connect.CodeOf(err))
	}

	resp, err := svc.GetRealtimeToken(ctxWithUser("user-1"), connect.NewRequest(&chatv1.GetRealtimeTokenRequest{
		RoomIds: []string{"r1", "r1", "r2"},
	}))
	if err != nil {
		t.Fatalf("GetRealtimeToken: %v", err)
	}
	msg := resp.Msg
	if msg.WsUrl != "ws://centrifugo.test:58000/connection/websocket" {
		t.Fatalf("ws_url = %q", msg.WsUrl)
	}
	if len(msg.ChannelTokens) != 3 {
		t.Fatalf("channel tokens = %d, want user + 2 rooms", len(msg.ChannelTokens))
	}
	wantChannels := []string{"user:user-1", "room:r1", "room:r2"}
	for i, want := range wantChannels {
		if msg.ChannelTokens[i].Channel != want {
			t.Fatalf("channel[%d] = %q, want %q", i, msg.ChannelTokens[i].Channel, want)
		}
		claims := verifyHS256(t, msg.ChannelTokens[i].Token, "test-secret")
		if claims["channel"] != want || claims["sub"] != "user-1" {
			t.Fatalf("claims[%d] = %v", i, claims)
		}
		if int64(claims["exp"].(float64)*1000) != msg.ExpiresAtMs {
			t.Fatalf("subscription exp != expires_at_ms: claims=%v ms=%d", claims, msg.ExpiresAtMs)
		}
	}
	cc := verifyHS256(t, msg.Token, "test-secret")
	if cc["sub"] != "user-1" || int64(cc["exp"].(float64)*1000) != msg.ExpiresAtMs {
		t.Fatalf("connection claims = %v", cc)
	}

	if _, err := svc.GetRealtimeToken(ctxWithUser("user-1"), connect.NewRequest(&chatv1.GetRealtimeTokenRequest{
		RoomIds: []string{"r1", "secret"},
	})); connect.CodeOf(err) != connect.CodeNotFound || errReason(t, err) != "room_not_found" {
		t.Fatalf("unauthorized room err = %v", err)
	}

	tooMany := make([]string, 201)
	for i := range tooMany {
		tooMany[i] = "r"
	}
	if _, err := svc.GetRealtimeToken(ctxWithUser("user-1"), connect.NewRequest(&chatv1.GetRealtimeTokenRequest{
		RoomIds: tooMany,
	})); connect.CodeOf(err) != connect.CodeInvalidArgument {
		t.Fatalf("too many rooms err = %v", err)
	}
	if _, err := svc.GetRealtimeToken(ctxWithUser("user-1"), connect.NewRequest(&chatv1.GetRealtimeTokenRequest{
		RoomIds: []string{""},
	})); connect.CodeOf(err) != connect.CodeInvalidArgument {
		t.Fatalf("empty room err = %v", err)
	}
}

func TestSendTypingPublishesProto(t *testing.T) {
	svc := newTestService(&recordingPublisher{}, "r1")
	pub := &recordingPublisher{}
	svc.pub = pub
	svc.now = func() time.Time { return time.UnixMilli(12345) }

	if _, err := svc.SendTyping(ctxWithUser("user-1"), connect.NewRequest(&chatv1.SendTypingRequest{RoomId: "secret", Typing: true})); connect.CodeOf(err) != connect.CodeNotFound {
		t.Fatalf("unauthorized typing err = %v", err)
	}
	if _, err := svc.SendTyping(ctxWithUser("user-1"), connect.NewRequest(&chatv1.SendTypingRequest{RoomId: ""})); connect.CodeOf(err) != connect.CodeInvalidArgument {
		t.Fatalf("empty room typing err = %v", err)
	}
	if _, err := svc.SendTyping(context.Background(), connect.NewRequest(&chatv1.SendTypingRequest{RoomId: "r1"})); connect.CodeOf(err) != connect.CodeUnauthenticated {
		t.Fatalf("unauthenticated typing err = %v", err)
	}
	if _, err := svc.SendTyping(ctxWithUser("user-1"), connect.NewRequest(&chatv1.SendTypingRequest{RoomId: "r1", Typing: true})); err != nil {
		t.Fatalf("SendTyping: %v", err)
	}
	if pub.channel != "room:r1" {
		t.Fatalf("published channel = %q", pub.channel)
	}
	var ev chatv1.TypingEvent
	if err := proto.Unmarshal(pub.data, &ev); err != nil {
		t.Fatalf("unmarshal typing event: %v", err)
	}
	if ev.RoomId != "r1" || ev.UserId != "user-1" || !ev.Typing || ev.SentAtMs != 12345 {
		t.Fatalf("typing event room=%q user=%q typing=%v sent_at=%d", ev.RoomId, ev.UserId, ev.Typing, ev.SentAtMs)
	}
	// Ensure payload is protobuf, not JSON.
	if json.Valid(pub.data) {
		t.Fatalf("pub data unexpectedly valid JSON: %s", pub.data)
	}
}

func TestGetPresence(t *testing.T) {
	svc := newTestService(&recordingPublisher{}, "r1")
	svc.now = func() time.Time { return time.UnixMilli(999) }
	svc.presence = stubPresence{users: []string{"a", "b"}}

	resp, err := svc.GetPresence(ctxWithUser("user-1"), connect.NewRequest(&chatv1.GetPresenceRequest{RoomId: "r1"}))
	if err != nil {
		t.Fatalf("GetPresence: %v", err)
	}
	if resp.Msg.RoomId != "r1" || len(resp.Msg.UserIds) != 2 || resp.Msg.UserIds[0] != "a" || resp.Msg.UserIds[1] != "b" || resp.Msg.UpdatedAtMs != 999 {
		t.Fatalf("presence = %+v", resp.Msg)
	}
	if _, err := svc.GetPresence(ctxWithUser("user-1"), connect.NewRequest(&chatv1.GetPresenceRequest{RoomId: "secret"})); connect.CodeOf(err) != connect.CodeNotFound || errReason(t, err) != "room_not_found" {
		t.Fatalf("unauthorized presence err = %v", err)
	}
	if _, err := svc.GetPresence(context.Background(), connect.NewRequest(&chatv1.GetPresenceRequest{RoomId: "r1"})); connect.CodeOf(err) != connect.CodeUnauthenticated {
		t.Fatalf("unauthenticated presence err = %v", err)
	}
	svc.presence = stubPresence{err: errors.New("down")}
	if _, err := svc.GetPresence(ctxWithUser("user-1"), connect.NewRequest(&chatv1.GetPresenceRequest{RoomId: "r1"})); connect.CodeOf(err) != connect.CodeUnavailable {
		t.Fatalf("presence backend error code = %v", connect.CodeOf(err))
	}
}

func TestCentrifugoPublisherHTTP(t *testing.T) {
	var gotMethod, gotKey string
	var gotParams map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotKey = r.Header.Get("X-API-Key")
		var req struct {
			Method string         `json:"method"`
			Params map[string]any `json:"params"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			t.Errorf("decode request: %v", err)
		}
		gotMethod, gotParams = req.Method, req.Params
		w.Header().Set("Content-Type", "application/json")
		switch req.Method {
		case "publish":
			_, _ = w.Write([]byte(`{"result":{}}`))
		case "presence":
			_, _ = w.Write([]byte(`{"result":{"presence":{"c1":{"user":"bob"},"c2":{"user":"alice"},"c3":{"user":"bob"}}}}`))
		default:
			t.Errorf("unexpected method %q", req.Method)
		}
	}))
	defer srv.Close()

	pub := NewCentrifugoPublisher(srv.URL+"/api", "secret-key")
	if err := pub.PublishProto(context.Background(), "room:r1", []byte{0x08, 0x01}); err != nil {
		t.Fatalf("PublishProto: %v", err)
	}
	if gotMethod != "publish" || gotKey != "secret-key" || gotParams["channel"] != "room:r1" || gotParams["b64data"] != "CAE=" {
		t.Fatalf("publish request method=%q key=%q params=%v", gotMethod, gotKey, gotParams)
	}
	users, err := pub.Presence(context.Background(), "room:r1")
	if err != nil {
		t.Fatalf("Presence: %v", err)
	}
	if gotMethod != "presence" || gotParams["channel"] != "room:r1" {
		t.Fatalf("presence request method=%q params=%v", gotMethod, gotParams)
	}
	if len(users) != 2 || users[0] != "alice" || users[1] != "bob" {
		t.Fatalf("presence users = %v", users)
	}

	bad := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusUnauthorized)
		_, _ = w.Write([]byte(`{"error":{"code":101,"message":"bad key"}}`))
	}))
	defer bad.Close()
	if err := NewCentrifugoPublisher(bad.URL, "x").PublishProto(context.Background(), "room:r1", []byte{1}); err == nil {
		t.Fatal("expected publish error on non-2xx")
	}
	if _, err := NewCentrifugoPublisher(bad.URL, "x").Presence(context.Background(), "room:r1"); err == nil {
		t.Fatal("expected presence error on non-2xx")
	}
	if err := pub.PublishProto(context.Background(), "", []byte{1}); err == nil {
		t.Fatal("expected error for empty channel")
	}
	if _, err := pub.Presence(context.Background(), ""); err == nil {
		t.Fatal("expected error for empty channel")
	}
}

func TestErrorReasons(t *testing.T) {
	svc := newTestService(&recordingPublisher{}, "r1")
	_, err := svc.GetRealtimeToken(ctxWithUser("u"), connect.NewRequest(&chatv1.GetRealtimeTokenRequest{RoomIds: []string{"nope"}}))
	if connect.CodeOf(err) != connect.CodeNotFound {
		t.Fatalf("code = %v", connect.CodeOf(err))
	}
	if reason := errReason(t, err); reason != "room_not_found" {
		t.Fatalf("reason = %q, want room_not_found", reason)
	}
}

func TestSendTypingDebounceAndRateLimit(t *testing.T) {
	pub := &recordingPublisher{}
	svc := newTestService(pub, "r1")
	now := time.UnixMilli(100_000)
	svc.now = func() time.Time { return now }
	ctx := ctxWithUser("user-1")
	req := connect.NewRequest(&chatv1.SendTypingRequest{RoomId: "r1", Typing: true})
	if _, err := svc.SendTyping(ctx, req); err != nil {
		t.Fatalf("first SendTyping: %v", err)
	}
	first := append([]byte(nil), pub.data...)
	now = now.Add(time.Second)
	if _, err := svc.SendTyping(ctx, req); err != nil {
		t.Fatalf("debounced SendTyping: %v", err)
	}
	if string(pub.data) != string(first) {
		t.Fatal("typing republished within 2s debounce window")
	}
	now = now.Add(time.Second)
	if _, err := svc.SendTyping(ctx, req); err != nil {
		t.Fatalf("post-debounce SendTyping: %v", err)
	}
	var ev chatv1.TypingEvent
	if err := proto.Unmarshal(pub.data, &ev); err != nil || ev.SentAtMs != 102_000 {
		t.Fatalf("republished event = %+v, err=%v", &ev, err)
	}
	// Session burst is 30; 1s refills 0.5 token, so 28 more at t=102s exhaust it.
	for i := 0; i < 28; i++ {
		if _, err := svc.SendTyping(ctx, req); err != nil {
			t.Fatalf("typing burst %d: %v", i, err)
		}
	}
	_, err := svc.SendTyping(ctx, req)
	if connect.CodeOf(err) != connect.CodeResourceExhausted || errReason(t, err) != "rate_limited" {
		t.Fatalf("typing over burst: code=%v reason=%q err=%v", connect.CodeOf(err), errReason(t, err), err)
	}
}
