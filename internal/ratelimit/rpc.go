package ratelimit

import (
	"context"
	"errors"
	"math"
	"time"

	"connectrpc.com/connect"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/auth"
)

type rpcRule struct {
	bucket  string
	policy  Policy
	perUser bool
	roomKey bool
}

// rpcPolicies maps unary RPC procedures to their documented rate-limit bucket.
var rpcPolicies = map[string]rpcRule{
	"/chat.v1.MessageService/SendMessage":   {bucket: "message.send", policy: SendMessagePolicy},
	"/chat.v1.MessageService/EditMessage":   {bucket: "message.edit_delete", policy: EditDeletePolicy},
	"/chat.v1.MessageService/DeleteMessage": {bucket: "message.edit_delete", policy: EditDeletePolicy},

	"/chat.v1.ForumService/CreateForumPost":    {bucket: "forum.write", policy: ForumWritePolicy},
	"/chat.v1.ForumService/DeleteForumPost":    {bucket: "forum.write", policy: ForumWritePolicy},
	"/chat.v1.ForumService/CreateForumComment": {bucket: "forum.write", policy: ForumWritePolicy},
	"/chat.v1.ForumService/DeleteForumComment": {bucket: "forum.write", policy: ForumWritePolicy},
	"/chat.v1.ForumService/SetForumVote":       {bucket: "forum.vote", policy: ForumVotePolicy},

	"/chat.v1.DocumentService/UpdateDocument": {bucket: "document.write", policy: DocumentWritePolicy},

	"/chat.v1.RoomService/CreateRoom":    {bucket: "room.ops", policy: RoomOpsPolicy},
	"/chat.v1.RoomService/JoinRoom":      {bucket: "room.ops", policy: RoomOpsPolicy},
	"/chat.v1.RoomService/LeaveRoom":     {bucket: "room.ops", policy: RoomOpsPolicy},
	"/chat.v1.RoomService/ListRooms":     {bucket: "room.ops", policy: RoomOpsPolicy},
	"/chat.v1.RoomService/GetRoom":       {bucket: "room.ops", policy: RoomOpsPolicy},
	"/chat.v1.RoomService/GetReadStates": {bucket: "room.ops", policy: RoomOpsPolicy},
	"/chat.v1.RoomService/MarkRead":      {bucket: "room.mark_read", policy: MarkReadPolicy, roomKey: true},

	"/chat.v1.AuthService/UpdatePreferences": {bucket: "preferences.write", policy: PreferencesPolicy, perUser: true},

	"/chat.v1.ProjectService/CreateProject":         {bucket: "pm.project_create", policy: ProjectCreatePolicy},
	"/chat.v1.ProjectService/CreateTaskComment":     {bucket: "pm.comment_create", policy: PMCommentPolicy},
	"/chat.v1.ProjectService/MarkNotificationsRead": {bucket: "pm.notifications_read", policy: PMNotificationReadPolicy},
	"/chat.v1.ProjectService/UpdateProject":         {bucket: "pm.write", policy: PMWritePolicy},
	"/chat.v1.ProjectService/ArchiveProject":        {bucket: "pm.write", policy: PMWritePolicy},
	"/chat.v1.ProjectService/UnarchiveProject":      {bucket: "pm.write", policy: PMWritePolicy},
	"/chat.v1.ProjectService/DeleteProject":         {bucket: "pm.write", policy: PMWritePolicy},
	"/chat.v1.ProjectService/JoinProject":           {bucket: "pm.write", policy: PMWritePolicy},
	"/chat.v1.ProjectService/SetProjectMember":      {bucket: "pm.write", policy: PMWritePolicy},
	"/chat.v1.ProjectService/RemoveProjectMember":   {bucket: "pm.write", policy: PMWritePolicy},
	"/chat.v1.ProjectService/CreateSection":         {bucket: "pm.write", policy: PMWritePolicy},
	"/chat.v1.ProjectService/UpdateSection":         {bucket: "pm.write", policy: PMWritePolicy},
	"/chat.v1.ProjectService/MoveSection":           {bucket: "pm.write", policy: PMWritePolicy},
	"/chat.v1.ProjectService/DeleteSection":         {bucket: "pm.write", policy: PMWritePolicy},
	"/chat.v1.ProjectService/CreateLabel":           {bucket: "pm.write", policy: PMWritePolicy},
	"/chat.v1.ProjectService/UpdateLabel":           {bucket: "pm.write", policy: PMWritePolicy},
	"/chat.v1.ProjectService/DeleteLabel":           {bucket: "pm.write", policy: PMWritePolicy},
	"/chat.v1.ProjectService/CreateTask":            {bucket: "pm.write", policy: PMWritePolicy},
	"/chat.v1.ProjectService/UpdateTask":            {bucket: "pm.write", policy: PMWritePolicy},
	"/chat.v1.ProjectService/MoveTask":              {bucket: "pm.write", policy: PMWritePolicy},
	"/chat.v1.ProjectService/DeleteTask":            {bucket: "pm.write", policy: PMWritePolicy},
	"/chat.v1.ProjectService/ToggleTaskWatch":       {bucket: "pm.write", policy: PMWritePolicy},
	"/chat.v1.ProjectService/AddChecklistItem":      {bucket: "pm.write", policy: PMWritePolicy},
	"/chat.v1.ProjectService/UpdateChecklistItem":   {bucket: "pm.write", policy: PMWritePolicy},
	"/chat.v1.ProjectService/DeleteChecklistItem":   {bucket: "pm.write", policy: PMWritePolicy},
	"/chat.v1.ProjectService/UpdateTaskComment":     {bucket: "pm.write", policy: PMWritePolicy},
	"/chat.v1.ProjectService/DeleteTaskComment":     {bucket: "pm.write", policy: PMWritePolicy},
	"/chat.v1.ProjectService/BindTaskAttachment":    {bucket: "pm.write", policy: PMWritePolicy},
	"/chat.v1.ProjectService/UnbindTaskAttachment":  {bucket: "pm.write", policy: PMWritePolicy},
	"/chat.v1.ProjectService/AddTaskLink":           {bucket: "pm.write", policy: PMWritePolicy},
	"/chat.v1.ProjectService/RemoveTaskLink":        {bucket: "pm.write", policy: PMWritePolicy},
	"/chat.v1.ProjectService/CreateTaskFromMessage": {bucket: "pm.write", policy: PMWritePolicy},
}

// UnaryInterceptor enforces per-session/user RPC rate limits. It must run
// after the auth interceptor so the caller principal is in context.
func UnaryInterceptor(l *Limiter) connect.UnaryInterceptorFunc {
	return func(next connect.UnaryFunc) connect.UnaryFunc {
		return func(ctx context.Context, req connect.AnyRequest) (connect.AnyResponse, error) {
			rule, ok := rpcPolicies[req.Spec().Procedure]
			if !ok {
				return next(ctx, req)
			}
			p, ok := auth.PrincipalFromContext(ctx)
			if !ok {
				return next(ctx, req)
			}
			scope := p.SessionID
			if rule.perUser {
				scope = "user:" + p.UserID
			} else if scope == "" {
				scope = "user:" + p.UserID
			}
			key := rule.bucket + "|" + scope
			if rule.roomKey {
				roomID := ""
				if msg, ok := req.Any().(interface{ GetRoomId() string }); ok {
					roomID = msg.GetRoomId()
				}
				key += "|room:" + roomID
			}
			wait, allowed := l.Allow(key, rule.policy)
			if !allowed {
				return nil, RateLimited(wait)
			}
			return next(ctx, req)
		}
	}
}

// RateLimited builds the documented RESOURCE_EXHAUSTED/rate_limited error.
func RateLimited(wait time.Duration) *connect.Error {
	ms := wait.Milliseconds()
	if wait > 0 && ms == 0 {
		ms = 1
	}
	if ms > math.MaxUint32 {
		ms = math.MaxUint32
	}
	err := connect.NewError(connect.CodeResourceExhausted, errors.New("rate limit exceeded"))
	if detail, derr := connect.NewErrorDetail(&chatv1.ErrorInfo{
		Reason:       "rate_limited",
		Retryable:    true,
		RetryAfterMs: uint32(ms),
	}); derr == nil {
		err.AddDetail(detail)
	}
	return err
}
