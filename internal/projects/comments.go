package projects

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"strconv"
	"strings"
	"time"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"

	chatv1 "example.com/chat/gen/go/chat/v1"
)

func encodeCommentCursor(createdAt time.Time, id string) string {
	return base64.RawURLEncoding.EncodeToString([]byte("c:" + strconv.FormatInt(createdAt.UnixNano(), 10) + ":" + id))
}

func decodeCommentCursor(raw string) (time.Time, string, error) {
	if raw == "" {
		return time.Time{}, "", nil
	}
	b, err := base64.RawURLEncoding.DecodeString(raw)
	if err != nil {
		return time.Time{}, "", errors.New("bad cursor")
	}
	parts := strings.SplitN(string(b), ":", 3)
	if len(parts) != 3 || parts[0] != "c" {
		return time.Time{}, "", errors.New("bad cursor")
	}
	ns, err := strconv.ParseInt(parts[1], 10, 64)
	if err != nil || parts[2] == "" {
		return time.Time{}, "", errors.New("bad cursor")
	}
	return time.Unix(0, ns).UTC(), parts[2], nil
}

func commentHash(body string) []byte {
	h := sha256.Sum256([]byte(body))
	return h[:]
}

func (s *Service) loadCommentRow(ctx context.Context, q rowQuerier, commentID string) (commentRow, error) {
	row, err := scanComment(q.QueryRow(ctx, `
		SELECT `+commentColumns+`
		FROM project_comments c JOIN users u ON u.id = c.author_id
		WHERE c.id = $1`, commentID))
	if errors.Is(err, pgx.ErrNoRows) {
		return commentRow{}, notFound("comment_not_found")
	}
	if err != nil {
		return commentRow{}, storageErr(err)
	}
	return row, nil
}

func (s *Service) commentTaskID(ctx context.Context, tx pgx.Tx, commentID string, forUpdate bool) (string, error) {
	if commentID == "" {
		return "", invalidArg("invalid_id", "comment_id is required")
	}
	q := `SELECT task_id FROM project_comments WHERE id = $1`
	if forUpdate {
		q += ` FOR UPDATE`
	}
	var taskID string
	err := tx.QueryRow(ctx, q, commentID).Scan(&taskID)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", notFound("comment_not_found")
	}
	if err != nil {
		return "", storageErr(err)
	}
	return taskID, nil
}

func (s *Service) ListTaskComments(ctx context.Context, req *connect.Request[chatv1.ListTaskCommentsRequest]) (*connect.Response[chatv1.ListTaskCommentsResponse], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	m := req.Msg
	if m.TaskId == "" {
		return nil, invalidArg("invalid_id", "task_id is required")
	}
	limit := int(m.Limit)
	if limit == 0 {
		limit = 50
	}
	if limit < 0 || limit > maxPageLimit {
		return nil, limitError(connect.CodeInvalidArgument, "invalid_limit", "invalid limit", maxPageLimit)
	}
	cursorTime, cursorID, err := decodeCommentCursor(m.Cursor)
	if err != nil {
		return nil, invalidArg("invalid_cursor", "invalid cursor")
	}
	if _, _, err := s.loadTaskRead(ctx, s.st.DB(), p.UserID, m.TaskId); err != nil {
		return nil, err
	}
	args := []any{m.TaskId}
	where := `c.task_id = $1`
	if !cursorTime.IsZero() {
		args = append(args, cursorTime, cursorID)
		where += ` AND (c.created_at, c.id) > ($2, $3)`
	}
	args = append(args, limit+1)
	rows, err := s.st.DB().Query(ctx, `
		SELECT `+commentColumns+`
		FROM project_comments c JOIN users u ON u.id = c.author_id
		WHERE `+where+`
		ORDER BY c.created_at ASC, c.id ASC
		LIMIT $`+strconv.Itoa(len(args)), args...)
	if err != nil {
		return nil, storageErr(err)
	}
	defer rows.Close()
	list := []commentRow{}
	for rows.Next() {
		r, err := scanComment(rows)
		if err != nil {
			return nil, storageErr(err)
		}
		list = append(list, r)
	}
	if err := rows.Err(); err != nil {
		return nil, storageErr(err)
	}
	out := &chatv1.ListTaskCommentsResponse{}
	if len(list) > limit {
		list = list[:limit]
		last := list[len(list)-1]
		out.NextCursor = encodeCommentCursor(last.CreatedAt, last.ID)
	}
	for _, r := range list {
		out.Comments = append(out.Comments, r.proto())
	}
	return connect.NewResponse(out), nil
}

func (s *Service) CreateTaskComment(ctx context.Context, req *connect.Request[chatv1.CreateTaskCommentRequest]) (*connect.Response[chatv1.TaskComment], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	m := req.Msg
	resp, eff, err := runIdempotent(ctx, s, p.UserID, "CreateTaskComment", m.ClientRequestId, m, func(tx pgx.Tx, eff *effects) (*chatv1.TaskComment, error) {
		if !validRequestID(m.ClientCommentId) {
			return nil, httpxError(connect.CodeInvalidArgument, "invalid_client_comment_id", "invalid client_comment_id")
		}
		project, task, err := s.loadTaskAccess(ctx, tx, p.UserID, m.TaskId, true, false)
		if err != nil {
			return nil, err
		}
		if err := requirePerm(project, permEdit); err != nil {
			return nil, err
		}
		if err := requireActive(project); err != nil {
			return nil, err
		}
		body, ok := validCommentBody(m.BodyMarkdown)
		if !ok {
			return nil, limitError(connect.CodeInvalidArgument, "invalid_comment_body", "invalid comment body", maxCommentBytes)
		}
		hash := commentHash(body)
		var existingID string
		var existingHash []byte
		err = tx.QueryRow(ctx, `
			SELECT id, client_comment_hash FROM project_comments
			WHERE task_id = $1 AND author_id = $2 AND client_comment_id = $3`,
			task.ID, p.UserID, m.ClientCommentId).Scan(&existingID, &existingHash)
		if err == nil {
			if string(existingHash) != string(hash) {
				return nil, httpxError(connect.CodeAlreadyExists, "idempotency_key_reuse", "client_comment_id reused with a different payload")
			}
			row, err := s.loadCommentRow(ctx, tx, existingID)
			if err != nil {
				return nil, err
			}
			return row.proto(), nil
		} else if !errors.Is(err, pgx.ErrNoRows) {
			return nil, storageErr(err)
		}
		now := s.now()
		id := "cmt_" + newUUIDv7()
		if _, err := tx.Exec(ctx, `
			INSERT INTO project_comments (id, task_id, author_id, client_comment_id, body_markdown,
			 client_comment_hash, version, created_at)
			VALUES ($1, $2, $3, $4, $5, $6, 1, $7)`,
			id, task.ID, p.UserID, m.ClientCommentId, body, hash, now); err != nil {
			if isUniqueViolation(err) {
				return nil, httpxError(connect.CodeAlreadyExists, "idempotency_key_reuse", "client_comment_id reused with a different payload")
			}
			return nil, storageErr(err)
		}
		_ = s.addWatcher(ctx, tx, task.ID, p.UserID, now)
		// Mentions first so mentioned watchers receive MENTIONED rather than COMMENTED.
		mentioned, err := s.resolveMentionedUsers(ctx, tx, project, body)
		if err != nil {
			return nil, storageErr(err)
		}
		for _, uid := range mentioned {
			_ = s.addWatcher(ctx, tx, task.ID, uid, now)
			if err := s.notify(ctx, tx, eff, project, p.UserID, chatv1.NotificationKind_NOTIFICATION_KIND_MENTIONED, uid, task.ID, id, now); err != nil {
				return nil, storageErr(err)
			}
		}
		watchers, err := s.watcherIDs(ctx, tx, task.ID)
		if err != nil {
			return nil, storageErr(err)
		}
		for _, uid := range watchers {
			if err := s.notify(ctx, tx, eff, project, p.UserID, chatv1.NotificationKind_NOTIFICATION_KIND_COMMENTED, uid, task.ID, id, now); err != nil {
				return nil, storageErr(err)
			}
		}
		row, err := s.loadCommentRow(ctx, tx, id)
		if err != nil {
			return nil, err
		}
		proto := row.proto()
		if _, err := s.emitActivity(ctx, tx, eff, activityInput{
			ProjectID: project.ID, ActorID: p.UserID, TaskID: task.ID, CommentID: id,
			EventType: chatv1.ProjectEventType_PROJECT_EVENT_TYPE_COMMENT_CREATED,
			Event:     &chatv1.ProjectEvent{Payload: &chatv1.ProjectEvent_Comment{Comment: proto}},
		}, now); err != nil {
			return nil, storageErr(err)
		}
		return proto, nil
	})
	if err != nil {
		return nil, err
	}
	s.dispatch(ctx, eff)
	return connect.NewResponse(resp), nil
}

func (s *Service) UpdateTaskComment(ctx context.Context, req *connect.Request[chatv1.UpdateTaskCommentRequest]) (*connect.Response[chatv1.TaskComment], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	m := req.Msg
	resp, eff, err := runIdempotent(ctx, s, p.UserID, "UpdateTaskComment", m.ClientRequestId, m, func(tx pgx.Tx, eff *effects) (*chatv1.TaskComment, error) {
		taskID, err := s.commentTaskID(ctx, tx, m.CommentId, true)
		if err != nil {
			return nil, err
		}
		project, task, err := s.loadTaskAccess(ctx, tx, p.UserID, taskID, true, false)
		if err != nil {
			return nil, err
		}
		if err := requirePerm(project, permEdit); err != nil {
			return nil, err
		}
		if err := requireActive(project); err != nil {
			return nil, err
		}
		row, err := s.loadCommentRow(ctx, tx, m.CommentId)
		if err != nil {
			return nil, err
		}
		if row.AuthorID != p.UserID {
			return nil, httpxError(connect.CodePermissionDenied, "not_comment_author", "only the comment author may edit this comment")
		}
		if row.DeletedAt != nil {
			return nil, httpxError(connect.CodeFailedPrecondition, "comment_deleted", "comment has been deleted")
		}
		if err := checkVersion(row.Version, m.BaseVersion); err != nil {
			return nil, err
		}
		body, ok := validCommentBody(m.BodyMarkdown)
		if !ok {
			return nil, limitError(connect.CodeInvalidArgument, "invalid_comment_body", "invalid comment body", maxCommentBytes)
		}
		now := s.now()
		if _, err := tx.Exec(ctx, `
			UPDATE project_comments SET body_markdown = $2, version = version + 1, edited_at = $3 WHERE id = $1`,
			row.ID, body, now); err != nil {
			return nil, storageErr(err)
		}
		mentioned, err := s.resolveMentionedUsers(ctx, tx, project, body)
		if err != nil {
			return nil, storageErr(err)
		}
		for _, uid := range mentioned {
			_ = s.addWatcher(ctx, tx, task.ID, uid, now)
			if err := s.notify(ctx, tx, eff, project, p.UserID, chatv1.NotificationKind_NOTIFICATION_KIND_MENTIONED, uid, task.ID, row.ID, now); err != nil {
				return nil, storageErr(err)
			}
		}
		row.Body = body
		row.Version++
		row.EditedAt = &now
		proto := row.proto()
		if _, err := s.emitActivity(ctx, tx, eff, activityInput{
			ProjectID: project.ID, ActorID: p.UserID, TaskID: task.ID, CommentID: row.ID,
			EventType: chatv1.ProjectEventType_PROJECT_EVENT_TYPE_COMMENT_UPDATED,
			Event:     &chatv1.ProjectEvent{Payload: &chatv1.ProjectEvent_Comment{Comment: proto}},
		}, now); err != nil {
			return nil, storageErr(err)
		}
		return proto, nil
	})
	if err != nil {
		return nil, err
	}
	s.dispatch(ctx, eff)
	return connect.NewResponse(resp), nil
}

func (s *Service) DeleteTaskComment(ctx context.Context, req *connect.Request[chatv1.DeleteTaskCommentRequest]) (*connect.Response[chatv1.TaskComment], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	m := req.Msg
	resp, eff, err := runIdempotent(ctx, s, p.UserID, "DeleteTaskComment", m.ClientRequestId, m, func(tx pgx.Tx, eff *effects) (*chatv1.TaskComment, error) {
		taskID, err := s.commentTaskID(ctx, tx, m.CommentId, true)
		if err != nil {
			return nil, err
		}
		project, task, err := s.loadTaskAccess(ctx, tx, p.UserID, taskID, true, false)
		if err != nil {
			return nil, err
		}
		if err := requirePerm(project, permView); err != nil {
			return nil, err
		}
		if err := requireActive(project); err != nil {
			return nil, err
		}
		row, err := s.loadCommentRow(ctx, tx, m.CommentId)
		if err != nil {
			return nil, err
		}
		isAuthor := row.AuthorID == p.UserID
		isModerator := project.Perms&permCommentModerate != 0
		if !isAuthor && !isModerator {
			return nil, permissionDenied()
		}
		if row.DeletedAt != nil {
			return nil, httpxError(connect.CodeFailedPrecondition, "comment_deleted", "comment has been deleted")
		}
		if err := checkVersion(row.Version, m.BaseVersion); err != nil {
			return nil, err
		}
		now := s.now()
		if _, err := tx.Exec(ctx, `
			UPDATE project_comments SET deleted_at = $2, body_markdown = '', version = version + 1 WHERE id = $1`,
			row.ID, now); err != nil {
			return nil, storageErr(err)
		}
		if isModerator && !isAuthor {
			if err := s.audit(ctx, tx, project, p.UserID, "comment_deleted_by_moderator", "comment", row.ID, now); err != nil {
				return nil, storageErr(err)
			}
		}
		row.Body = ""
		row.Version++
		row.DeletedAt = &now
		proto := row.proto()
		if _, err := s.emitActivity(ctx, tx, eff, activityInput{
			ProjectID: project.ID, ActorID: p.UserID, TaskID: task.ID, CommentID: row.ID,
			EventType: chatv1.ProjectEventType_PROJECT_EVENT_TYPE_COMMENT_DELETED,
			Event:     &chatv1.ProjectEvent{Payload: &chatv1.ProjectEvent_Comment{Comment: proto}},
		}, now); err != nil {
			return nil, storageErr(err)
		}
		return proto, nil
	})
	if err != nil {
		return nil, err
	}
	s.dispatch(ctx, eff)
	return connect.NewResponse(resp), nil
}
