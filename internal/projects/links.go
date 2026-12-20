package projects

import (
	"context"
	"errors"
	"net/url"
	"strings"
	"unicode/utf8"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/httpx"
)

type rowQuerier interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}

func truncateRunes(s string, max int) string {
	if utf8.RuneCountInString(s) <= max {
		return s
	}
	r := []rune(s)
	return string(r[:max])
}

// resolveLink resolves a stored link against the caller's current permissions.
// Inaccessible or deleted targets return accessible=false with no title/snippet.
func (s *Service) resolveLink(ctx context.Context, q rowQuerier, userID string, l linkRow) (bool, string, string, error) {
	switch l.Kind {
	case int16(chatv1.TaskLinkKind_TASK_LINK_KIND_MESSAGE):
		if l.RefID == nil {
			return false, "", "", nil
		}
		var text string
		err := q.QueryRow(ctx, `
			SELECT m.text FROM messages m
			JOIN room_members rm ON rm.room_id = m.room_id AND rm.user_id = $2
			WHERE m.id = $1 AND m.deleted_at IS NULL`, *l.RefID, userID).Scan(&text)
		if errors.Is(err, pgx.ErrNoRows) {
			return false, "", "", nil
		}
		if err != nil {
			return false, "", "", err
		}
		snippet := strings.TrimSpace(text)
		title := truncateRunes(snippet, 80)
		if title == "" {
			title = "Message"
		}
		return true, title, truncateRunes(snippet, 200), nil
	case int16(chatv1.TaskLinkKind_TASK_LINK_KIND_ROOM):
		if l.RefID == nil {
			return false, "", "", nil
		}
		var name, topic string
		err := q.QueryRow(ctx, `
			SELECT r.name, r.topic FROM rooms r
			JOIN room_members rm ON rm.room_id = r.id AND rm.user_id = $2
			WHERE r.id = $1`, *l.RefID, userID).Scan(&name, &topic)
		if errors.Is(err, pgx.ErrNoRows) {
			return false, "", "", nil
		}
		if err != nil {
			return false, "", "", err
		}
		return true, name, truncateRunes(topic, 200), nil
	case int16(chatv1.TaskLinkKind_TASK_LINK_KIND_DOCUMENT_ROOM):
		if l.RefID == nil {
			return false, "", "", nil
		}
		var name string
		err := q.QueryRow(ctx, `
			SELECT r.name FROM rooms r
			JOIN room_members rm ON rm.room_id = r.id AND rm.user_id = $2
			WHERE r.id = $1 AND r.kind = 4`, *l.RefID, userID).Scan(&name)
		if errors.Is(err, pgx.ErrNoRows) {
			return false, "", "", nil
		}
		if err != nil {
			return false, "", "", err
		}
		return true, name, "", nil
	case int16(chatv1.TaskLinkKind_TASK_LINK_KIND_FORUM_POST):
		if l.RefID == nil {
			return false, "", "", nil
		}
		var title, body string
		err := q.QueryRow(ctx, `
			SELECT fp.title, fp.body FROM forum_posts fp
			JOIN room_members rm ON rm.room_id = fp.room_id AND rm.user_id = $2
			WHERE fp.id = $1 AND fp.deleted_at IS NULL`, *l.RefID, userID).Scan(&title, &body)
		if errors.Is(err, pgx.ErrNoRows) {
			return false, "", "", nil
		}
		if err != nil {
			return false, "", "", err
		}
		return true, title, truncateRunes(strings.TrimSpace(body), 200), nil
	case int16(chatv1.TaskLinkKind_TASK_LINK_KIND_EXTERNAL_URL):
		if l.URL == nil {
			return false, "", "", nil
		}
		u, err := url.Parse(*l.URL)
		if err != nil {
			return true, *l.URL, "", nil
		}
		title := u.Host + u.EscapedPath()
		return true, title, "", nil
	default:
		return false, "", "", nil
	}
}

// validateLinkTarget checks the caller can read the target at add time without
// leaking hidden target existence.
func (s *Service) validateLinkTarget(ctx context.Context, tx pgx.Tx, userID string, kind chatv1.TaskLinkKind, refID, rawURL string) (ref, url *string, err error) {
	if kind == chatv1.TaskLinkKind_TASK_LINK_KIND_EXTERNAL_URL {
		if refID != "" {
			return nil, nil, invalidArg("invalid_link_url", "external URL links must not set ref_id")
		}
		u, ok := validExternalURL(rawURL)
		if !ok {
			return nil, nil, invalidArg("invalid_link_url", "invalid external URL")
		}
		return nil, &u, nil
	}
	if rawURL != "" {
		return nil, nil, invalidArg("invalid_link_url", "url is only valid for EXTERNAL_URL links")
	}
	if refID == "" {
		return nil, nil, notFound("link_target_not_found")
	}
	var one int
	var q string
	switch kind {
	case chatv1.TaskLinkKind_TASK_LINK_KIND_MESSAGE:
		q = `SELECT 1 FROM messages m JOIN room_members rm ON rm.room_id = m.room_id AND rm.user_id = $2 WHERE m.id = $1 AND m.deleted_at IS NULL`
	case chatv1.TaskLinkKind_TASK_LINK_KIND_ROOM:
		q = `SELECT 1 FROM rooms r JOIN room_members rm ON rm.room_id = r.id AND rm.user_id = $2 WHERE r.id = $1`
	case chatv1.TaskLinkKind_TASK_LINK_KIND_DOCUMENT_ROOM:
		q = `SELECT 1 FROM rooms r JOIN room_members rm ON rm.room_id = r.id AND rm.user_id = $2 WHERE r.id = $1 AND r.kind = 4`
	case chatv1.TaskLinkKind_TASK_LINK_KIND_FORUM_POST:
		q = `SELECT 1 FROM forum_posts fp JOIN room_members rm ON rm.room_id = fp.room_id AND rm.user_id = $2 WHERE fp.id = $1 AND fp.deleted_at IS NULL`
	default:
		return nil, nil, invalidArg("invalid_link_kind", "invalid link kind")
	}
	err = tx.QueryRow(ctx, q, refID, userID).Scan(&one)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil, notFound("link_target_not_found")
	}
	if err != nil {
		return nil, nil, storageErr(err)
	}
	return &refID, nil, nil
}

func (s *Service) AddTaskLink(ctx context.Context, req *connect.Request[chatv1.AddTaskLinkRequest]) (*connect.Response[chatv1.TaskLink], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	m := req.Msg
	resp, eff, err := runIdempotent(ctx, s, p.UserID, "AddTaskLink", m.ClientRequestId, m, func(tx pgx.Tx, eff *effects) (*chatv1.TaskLink, error) {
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
		if !validLinkKind(m.Kind) {
			return nil, invalidArg("invalid_link_kind", "invalid link kind")
		}
		ref, url, err := s.validateLinkTarget(ctx, tx, p.UserID, m.Kind, m.RefId, m.Url)
		if err != nil {
			return nil, err
		}
		var count int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM project_task_links WHERE task_id = $1`, task.ID).Scan(&count); err != nil {
			return nil, storageErr(err)
		}
		if count >= 20 {
			return nil, httpx.Error(connect.CodeResourceExhausted, "link_limit_reached", "link limit reached")
		}
		if ref != nil {
			var exists int
			err := tx.QueryRow(ctx, `SELECT 1 FROM project_task_links WHERE task_id = $1 AND kind = $2 AND ref_id = $3`, task.ID, int16(m.Kind), *ref).Scan(&exists)
			if err == nil {
				return nil, httpx.Error(connect.CodeAlreadyExists, "link_exists", "link already exists")
			} else if !errors.Is(err, pgx.ErrNoRows) {
				return nil, storageErr(err)
			}
		}
		now := s.now()
		id := "lnk_" + newUUIDv7()
		if _, err := tx.Exec(ctx, `
			INSERT INTO project_task_links (id, task_id, kind, ref_id, url, created_by, created_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7)`,
			id, task.ID, int16(m.Kind), ref, url, p.UserID, now); err != nil {
			if isUniqueViolation(err) {
				return nil, httpx.Error(connect.CodeAlreadyExists, "link_exists", "link already exists")
			}
			return nil, storageErr(err)
		}
		if _, err := tx.Exec(ctx, `UPDATE project_tasks SET version = version + 1, updated_at = $2 WHERE id = $1`, task.ID, now); err != nil {
			return nil, storageErr(err)
		}
		updated, err := scanTask(tx.QueryRow(ctx, `
			SELECT `+taskColumnsNoAlias+` FROM project_tasks t JOIN projects p ON p.id = t.project_id WHERE t.id = $1`, task.ID))
		if err != nil {
			return nil, storageErr(err)
		}
		if _, err := s.emitActivity(ctx, tx, eff, activityInput{
			ProjectID: project.ID, ActorID: p.UserID, TaskID: task.ID,
			EventType: chatv1.ProjectEventType_PROJECT_EVENT_TYPE_TASK_UPDATED,
			Event:     taskEventPayload(updated),
		}, now); err != nil {
			return nil, storageErr(err)
		}
		lr := linkRow{ID: id, TaskID: task.ID, Kind: int16(m.Kind), RefID: ref, URL: url, CreatedBy: p.UserID, CreatedAt: now}
		accessible, title, snippet, err := s.resolveLink(ctx, tx, p.UserID, lr)
		if err != nil {
			return nil, storageErr(err)
		}
		out := linkProto(lr, accessible, title, snippet)
		out.TaskVersion = updated.Version
		return out, nil
	})
	if err != nil {
		return nil, err
	}
	s.dispatch(ctx, eff)
	return connect.NewResponse(resp), nil
}

func (s *Service) RemoveTaskLink(ctx context.Context, req *connect.Request[chatv1.RemoveTaskLinkRequest]) (*connect.Response[chatv1.RemoveTaskLinkResponse], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	m := req.Msg
	resp, eff, err := runIdempotent(ctx, s, p.UserID, "RemoveTaskLink", m.ClientRequestId, m, func(tx pgx.Tx, eff *effects) (*chatv1.RemoveTaskLinkResponse, error) {
		if m.LinkId == "" {
			return nil, invalidArg("invalid_id", "link_id is required")
		}
		var taskID string
		err := tx.QueryRow(ctx, `SELECT task_id FROM project_task_links WHERE id = $1`, m.LinkId).Scan(&taskID)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, notFound("link_not_found")
		}
		if err != nil {
			return nil, storageErr(err)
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
		if _, err := tx.Exec(ctx, `DELETE FROM project_task_links WHERE id = $1`, m.LinkId); err != nil {
			return nil, storageErr(err)
		}
		now := s.now()
		if _, err := tx.Exec(ctx, `UPDATE project_tasks SET version = version + 1, updated_at = $2 WHERE id = $1`, task.ID, now); err != nil {
			return nil, storageErr(err)
		}
		updated, err := scanTask(tx.QueryRow(ctx, `
			SELECT `+taskColumnsNoAlias+` FROM project_tasks t JOIN projects p ON p.id = t.project_id WHERE t.id = $1`, task.ID))
		if err != nil {
			return nil, storageErr(err)
		}
		if _, err := s.emitActivity(ctx, tx, eff, activityInput{
			ProjectID: project.ID, ActorID: p.UserID, TaskID: task.ID,
			EventType: chatv1.ProjectEventType_PROJECT_EVENT_TYPE_TASK_UPDATED,
			Event:     taskEventPayload(updated),
		}, now); err != nil {
			return nil, storageErr(err)
		}
		return &chatv1.RemoveTaskLinkResponse{TaskVersion: updated.Version}, nil
	})
	if err != nil {
		return nil, err
	}
	s.dispatch(ctx, eff)
	return connect.NewResponse(resp), nil
}
