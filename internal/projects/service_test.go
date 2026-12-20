package projects

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"connectrpc.com/connect"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/auth"
)

type fakePublisher struct {
	mu     sync.Mutex
	events []published
}

type published struct {
	channel string
	data    []byte
}

func (p *fakePublisher) PublishProto(_ context.Context, channel string, data []byte) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.events = append(p.events, published{channel: channel, data: append([]byte(nil), data...)})
	return nil
}

func (p *fakePublisher) snapshot() []published {
	p.mu.Lock()
	defer p.mu.Unlock()
	return append([]published(nil), p.events...)
}

func TestOrderedPublisherPreservesPerChannelOrder(t *testing.T) {
	fp := &fakePublisher{}
	q := newOrderedPublisher(fp)
	for i := 1; i <= 5; i++ {
		q.enqueue("project:p1", []byte{byte(i)})
	}
	q.enqueue("project:p2", []byte{9})
	deadline := time.Now().Add(time.Second)
	for time.Now().Before(deadline) {
		if len(fp.snapshot()) >= 6 {
			break
		}
		time.Sleep(5 * time.Millisecond)
	}
	evs := fp.snapshot()
	if len(evs) != 6 {
		t.Fatalf("published %d events, want 6", len(evs))
	}
	var p1 []byte
	for _, ev := range evs {
		if ev.channel == "project:p1" {
			p1 = append(p1, ev.data[0])
		}
	}
	if string(p1) != string([]byte{1, 2, 3, 4, 5}) {
		t.Fatalf("project:p1 order = %v", p1)
	}
}

func TestDispatchPublishesProjectAndUserEvents(t *testing.T) {
	fp := &fakePublisher{}
	s := NewService(nil, Options{Publisher: fp, PMEnabled: true})
	eff := newEffects()
	eff.events = append(eff.events,
		&chatv1.ProjectEvent{ProjectId: "p1", Seq: 1, Type: chatv1.ProjectEventType_PROJECT_EVENT_TYPE_PROJECT_UPDATED},
		&chatv1.ProjectEvent{ProjectId: "p2", Seq: 1, Type: chatv1.ProjectEventType_PROJECT_EVENT_TYPE_PROJECT_UPDATED},
	)
	eff.userEvents["maya"] = &chatv1.UserEvent{Version: 1, Type: chatv1.UserEventType_USER_EVENT_TYPE_NOTIFICATION_SUMMARY}
	s.dispatch(context.Background(), eff)
	deadline := time.Now().Add(time.Second)
	for time.Now().Before(deadline) {
		if len(fp.snapshot()) >= 3 {
			break
		}
		time.Sleep(5 * time.Millisecond)
	}
	evs := fp.snapshot()
	if len(evs) != 3 {
		t.Fatalf("published %d events, want 3", len(evs))
	}
	channels := map[string]bool{}
	for _, ev := range evs {
		channels[ev.channel] = true
	}
	if !channels["project:p1"] || !channels["project:p2"] || !channels["user:maya"] {
		t.Fatalf("channels = %v", channels)
	}
}

func TestFeatureFlagOffUnimplemented(t *testing.T) {
	s := NewService(nil, Options{PMEnabled: false})
	ctx := auth.WithPrincipal(context.Background(), auth.Principal{UserID: "alex"})
	_, err := s.CreateProject(ctx, connect.NewRequest(&chatv1.CreateProjectRequest{ClientRequestId: "req", WorkspaceId: "ws", Name: "X"}))
	assertCodeReason(t, err, connect.CodeUnimplemented, "feature_disabled")
	_, err = s.GetProject(ctx, connect.NewRequest(&chatv1.GetProjectRequest{ProjectId: "p"}))
	assertCodeReason(t, err, connect.CodeUnimplemented, "feature_disabled")
	_, err = s.ListTasks(ctx, connect.NewRequest(&chatv1.ListTasksRequest{ProjectId: "p"}))
	assertCodeReason(t, err, connect.CodeUnimplemented, "feature_disabled")
}

func TestInvalidRequestIDRejectedBeforeDB(t *testing.T) {
	s := NewService(nil, Options{PMEnabled: true})
	ctx := auth.WithPrincipal(context.Background(), auth.Principal{UserID: "alex"})
	_, err := s.CreateProject(ctx, connect.NewRequest(&chatv1.CreateProjectRequest{ClientRequestId: "bad id", WorkspaceId: "ws", Name: "X"}))
	assertCodeReason(t, err, connect.CodeInvalidArgument, "invalid_request_id")
}

func assertCodeReason(t *testing.T, err error, code connect.Code, reason string) {
	t.Helper()
	var cerr *connect.Error
	if !errors.As(err, &cerr) {
		t.Fatalf("err = %v, want connect error", err)
	}
	if cerr.Code() != code {
		t.Fatalf("code = %v, want %v", cerr.Code(), code)
	}
	for _, d := range cerr.Details() {
		if v, derr := d.Value(); derr == nil {
			if info, ok := v.(*chatv1.ErrorInfo); ok && info.Reason == reason {
				return
			}
		}
	}
	t.Fatalf("missing reason %q in %v", reason, cerr)
}
