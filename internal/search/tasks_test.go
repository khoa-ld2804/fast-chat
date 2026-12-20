package search

import (
	"context"
	"testing"

	"connectrpc.com/connect"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/auth"
)

func TestSearchTasksFeatureFlagDisabled(t *testing.T) {
	svc := NewService(nil, nil)
	ctx := auth.WithPrincipal(context.Background(), auth.Principal{UserID: "alex"})
	_, err := svc.SearchTasks(ctx, connect.NewRequest(&chatv1.SearchTasksRequest{Query: "hello"}))
	cerr, ok := err.(*connect.Error)
	if !ok || cerr.Code() != connect.CodeUnimplemented {
		t.Fatalf("err = %v, want unimplemented", err)
	}
	found := false
	for _, d := range cerr.Details() {
		if v, derr := d.Value(); derr == nil {
			if info, ok := v.(*chatv1.ErrorInfo); ok && info.Reason == "feature_disabled" {
				found = true
			}
		}
	}
	if !found {
		t.Fatal("missing feature_disabled reason")
	}
}
