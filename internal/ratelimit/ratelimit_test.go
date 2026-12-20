package ratelimit

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"connectrpc.com/connect"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/gen/go/chat/v1/chatv1connect"
	"example.com/chat/internal/auth"
)

func TestLimiterBurstRefillAndRetryAfter(t *testing.T) {
	now := time.Unix(1000, 0)
	l := New(WithClock(func() time.Time { return now }))
	p := Policy{RatePerSec: 10, Burst: 20}
	for i := 0; i < 20; i++ {
		wait, ok := l.Allow("session-a", p)
		if !ok || wait != 0 {
			t.Fatalf("burst call %d: ok=%v wait=%v", i, ok, wait)
		}
	}
	wait, ok := l.Allow("session-a", p)
	if ok || wait != 100*time.Millisecond {
		t.Fatalf("21st call: ok=%v wait=%v, want false 100ms", ok, wait)
	}
	if wait, ok := l.Allow("session-b", p); !ok || wait != 0 {
		t.Fatalf("isolated key rejected: ok=%v wait=%v", ok, wait)
	}
	now = now.Add(100 * time.Millisecond)
	if wait, ok := l.Allow("session-a", p); !ok || wait != 0 {
		t.Fatalf("after refill: ok=%v wait=%v", ok, wait)
	}
	now = now.Add(time.Second)
	for i := 0; i < 10; i++ {
		if wait, ok := l.Allow("session-a", p); !ok || wait != 0 {
			t.Fatalf("capped refill %d: ok=%v wait=%v", i, ok, wait)
		}
	}
	if wait, ok := l.Allow("session-a", p); ok || wait != 100*time.Millisecond {
		t.Fatalf("refill burst cap: ok=%v wait=%v", ok, wait)
	}
}

type fakeMessageService struct {
	chatv1connect.UnimplementedMessageServiceHandler
	calls int
}

func (f *fakeMessageService) SendMessage(context.Context, *connect.Request[chatv1.SendMessageRequest]) (*connect.Response[chatv1.Message], error) {
	f.calls++
	return connect.NewResponse(&chatv1.Message{}), nil
}

func TestUnaryInterceptorRateLimitContract(t *testing.T) {
	now := time.Unix(2000, 0)
	l := New(WithClock(func() time.Time { return now }))
	principal := connect.UnaryInterceptorFunc(func(next connect.UnaryFunc) connect.UnaryFunc {
		return func(ctx context.Context, req connect.AnyRequest) (connect.AnyResponse, error) {
			session := req.Header().Get("X-Test-Session")
			return next(auth.WithPrincipal(ctx, auth.Principal{UserID: "u1", SessionID: session}), req)
		}
	})
	fake := &fakeMessageService{}
	path, handler := chatv1connect.NewMessageServiceHandler(fake,
		connect.WithInterceptors(principal, UnaryInterceptor(l)))
	mux := http.NewServeMux()
	mux.Handle(path, handler)
	srv := httptest.NewServer(mux)
	defer srv.Close()
	client := chatv1connect.NewMessageServiceClient(srv.Client(), srv.URL)
	send := func(session string) error {
		req := connect.NewRequest(&chatv1.SendMessageRequest{})
		req.Header().Set("X-Test-Session", session)
		_, err := client.SendMessage(context.Background(), req)
		return err
	}
	for i := 0; i < 20; i++ {
		if err := send("s1"); err != nil {
			t.Fatalf("burst request %d: %v", i, err)
		}
	}
	err := send("s1")
	if connect.CodeOf(err) != connect.CodeResourceExhausted {
		t.Fatalf("21st code = %v, want resource_exhausted (%v)", connect.CodeOf(err), err)
	}
	var ce *connect.Error
	if !errors.As(err, &ce) {
		t.Fatalf("not connect error: %T", err)
	}
	var info *chatv1.ErrorInfo
	for _, d := range ce.Details() {
		v, derr := d.Value()
		if derr != nil {
			continue
		}
		if got, ok := v.(*chatv1.ErrorInfo); ok {
			info = got
		}
	}
	if info == nil || info.Reason != "rate_limited" || !info.Retryable || info.RetryAfterMs != 100 || info.Limit != 0 {
		t.Fatalf("rate limit detail = %+v", info)
	}
	if fake.calls != 20 {
		t.Fatalf("handler called %d times, want 20", fake.calls)
	}
	if err := send("s2"); err != nil {
		t.Fatalf("different session limited: %v", err)
	}
}

type fakeRoomService struct {
	chatv1connect.UnimplementedRoomServiceHandler
}

func (fakeRoomService) MarkRead(context.Context, *connect.Request[chatv1.MarkReadRequest]) (*connect.Response[chatv1.ReadState], error) {
	return connect.NewResponse(&chatv1.ReadState{}), nil
}

func TestMarkReadBucketIsPerSessionAndRoom(t *testing.T) {
	now := time.Unix(3000, 0)
	l := New(WithClock(func() time.Time { return now }))
	principal := connect.UnaryInterceptorFunc(func(next connect.UnaryFunc) connect.UnaryFunc {
		return func(ctx context.Context, req connect.AnyRequest) (connect.AnyResponse, error) {
			return next(auth.WithPrincipal(ctx, auth.Principal{UserID: "u1", SessionID: "s1"}), req)
		}
	})
	path, handler := chatv1connect.NewRoomServiceHandler(fakeRoomService{},
		connect.WithInterceptors(principal, UnaryInterceptor(l)))
	mux := http.NewServeMux()
	mux.Handle(path, handler)
	srv := httptest.NewServer(mux)
	defer srv.Close()
	client := chatv1connect.NewRoomServiceClient(srv.Client(), srv.URL)
	send := func(room string) error {
		_, err := client.MarkRead(context.Background(), connect.NewRequest(&chatv1.MarkReadRequest{RoomId: room}))
		return err
	}
	for i := 0; i < 20; i++ {
		if err := send("r1"); err != nil {
			t.Fatalf("room r1 burst %d: %v", i, err)
		}
	}
	if err := send("r1"); connect.CodeOf(err) != connect.CodeResourceExhausted {
		t.Fatalf("r1 21st code = %v", connect.CodeOf(err))
	}
	if err := send("r2"); err != nil {
		t.Fatalf("r2 isolated room bucket limited: %v", err)
	}
}
