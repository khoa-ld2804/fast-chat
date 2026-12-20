package projects

import (
	"context"
	"encoding/base64"
	"errors"
	"strconv"
	"strings"
	"time"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"

	chatv1 "example.com/chat/gen/go/chat/v1"
)

func encodeNotificationCursor(createdAt time.Time, id string) string {
	return base64.RawURLEncoding.EncodeToString([]byte("n:" + strconv.FormatInt(createdAt.UnixNano(), 10) + ":" + id))
}

func decodeNotificationCursor(raw string) (time.Time, string, error) {
	if raw == "" {
		return time.Time{}, "", nil
	}
	b, err := base64.RawURLEncoding.DecodeString(raw)
	if err != nil {
		return time.Time{}, "", errors.New("bad cursor")
	}
	parts := strings.SplitN(string(b), ":", 3)
	if len(parts) != 3 || parts[0] != "n" {
		return time.Time{}, "", errors.New("bad cursor")
	}
	ns, err := strconv.ParseInt(parts[1], 10, 64)
	if err != nil || parts[2] == "" {
		return time.Time{}, "", errors.New("bad cursor")
	}
	return time.Unix(0, ns).UTC(), parts[2], nil
}

func (s *Service) ListNotifications(ctx context.Context, req *connect.Request[chatv1.ListNotificationsRequest]) (*connect.Response[chatv1.ListNotificationsResponse], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	m := req.Msg
	limit := int(m.Limit)
	if limit == 0 {
		limit = 25
	}
	if limit < 0 || limit > 50 {
		return nil, limitError(connect.CodeInvalidArgument, "invalid_limit", "invalid limit", 50)
	}
	cursorTime, cursorID, err := decodeNotificationCursor(m.Cursor)
	if err != nil {
		return nil, invalidArg("invalid_cursor", "invalid cursor")
	}
	args := []any{p.UserID}
	conds := []string{"user_id = $1"}
	add := func(v any) string {
		args = append(args, v)
		return "$" + strconv.Itoa(len(args))
	}
	unreadArgs := []any{p.UserID}
	unreadConds := []string{"user_id = $1", "read_at IS NULL"}
	if m.WorkspaceId != "" {
		conds = append(conds, "workspace_id = "+add(m.WorkspaceId))
		unreadArgs = append(unreadArgs, m.WorkspaceId)
		unreadConds = append(unreadConds, "workspace_id = $2")
	}
	if m.UnreadOnly {
		conds = append(conds, "read_at IS NULL")
	}
	if !cursorTime.IsZero() {
		conds = append(conds, "(created_at, id) < ("+add(cursorTime)+", "+add(cursorID)+")")
	}
	args = append(args, limit+1)
	rows, err := s.st.DB().Query(ctx, `
		SELECT id, user_id, workspace_id, kind, project_id, task_id, comment_id, actor_id, created_at, read_at, version
		FROM notifications WHERE `+strings.Join(conds, " AND ")+`
		ORDER BY created_at DESC, id DESC
		LIMIT $`+strconv.Itoa(len(args)), args...)
	if err != nil {
		return nil, storageErr(err)
	}
	defer rows.Close()
	list := []notificationRow{}
	for rows.Next() {
		var r notificationRow
		if err := rows.Scan(r.scanDest()...); err != nil {
			return nil, storageErr(err)
		}
		list = append(list, r)
	}
	if err := rows.Err(); err != nil {
		return nil, storageErr(err)
	}
	var unread int
	if err := s.st.DB().QueryRow(ctx, `SELECT count(*) FROM notifications WHERE `+strings.Join(unreadConds, " AND "), unreadArgs...).Scan(&unread); err != nil {
		return nil, storageErr(err)
	}
	out := &chatv1.ListNotificationsResponse{UnreadCount: uint32(unread)}
	if len(list) > limit {
		list = list[:limit]
		last := list[len(list)-1]
		out.NextCursor = encodeNotificationCursor(last.CreatedAt, last.ID)
	}
	for _, r := range list {
		out.Notifications = append(out.Notifications, r.proto())
	}
	return connect.NewResponse(out), nil
}

func (s *Service) MarkNotificationsRead(ctx context.Context, req *connect.Request[chatv1.MarkNotificationsReadRequest]) (*connect.Response[chatv1.NotificationsSummary], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	m := req.Msg
	if len(m.Ids) > 100 {
		return nil, limitError(connect.CodeInvalidArgument, "invalid_limit", "at most 100 notification ids per call", 100)
	}
	resp, eff, err := runIdempotent(ctx, s, p.UserID, "MarkNotificationsRead", m.ClientRequestId, m, func(tx pgx.Tx, eff *effects) (*chatv1.NotificationsSummary, error) {
		now := s.now()
		seen := map[string]struct{}{}
		ids := make([]string, 0, len(m.Ids))
		for _, id := range m.Ids {
			if id == "" {
				return nil, notFound("notification_not_found")
			}
			if _, dup := seen[id]; dup {
				continue
			}
			seen[id] = struct{}{}
			ids = append(ids, id)
		}
		if len(ids) > 0 {
			var owned int
			if err := tx.QueryRow(ctx, `
				SELECT count(*) FROM notifications WHERE user_id = $1 AND id = ANY($2)`, p.UserID, ids).Scan(&owned); err != nil {
				return nil, storageErr(err)
			}
			if owned != len(ids) {
				return nil, notFound("notification_not_found")
			}
		}
		var err error
		if m.All {
			_, err = tx.Exec(ctx, `
				UPDATE notifications SET read_at = $2, version = version + 1
				WHERE user_id = $1 AND read_at IS NULL`, p.UserID, now)
		} else if m.ThroughCreatedAt != nil {
			_, err = tx.Exec(ctx, `
				UPDATE notifications SET read_at = $2, version = version + 1
				WHERE user_id = $1 AND read_at IS NULL AND created_at <= $3`, p.UserID, now, m.ThroughCreatedAt.AsTime())
		} else if len(ids) > 0 {
			_, err = tx.Exec(ctx, `
				UPDATE notifications SET read_at = $2, version = version + 1
				WHERE user_id = $1 AND id = ANY($3) AND read_at IS NULL`, p.UserID, now, ids)
		}
		if err != nil {
			return nil, storageErr(err)
		}
		var unread int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM notifications WHERE user_id = $1 AND read_at IS NULL`, p.UserID).Scan(&unread); err != nil {
			return nil, storageErr(err)
		}
		eff.userEvents[p.UserID] = &chatv1.UserEvent{
			Version:  1,
			Type:     chatv1.UserEventType_USER_EVENT_TYPE_NOTIFICATION_SUMMARY,
			SentAtMs: now.UnixMilli(),
			Payload:  &chatv1.UserEvent_NotificationSummary{NotificationSummary: &chatv1.NotificationSummary{UnreadCount: uint32(unread)}},
		}
		return &chatv1.NotificationsSummary{UnreadCount: uint32(unread)}, nil
	})
	if err != nil {
		return nil, err
	}
	s.dispatch(ctx, eff)
	return connect.NewResponse(resp), nil
}
