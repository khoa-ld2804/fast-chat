package projects

import (
	"context"
	"errors"
	"time"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/httpx"
)

func (s *Service) touchTaskEvent(ctx context.Context, tx pgx.Tx, eff *effects, actorID, projectID, taskID, eventType string, now time.Time) (taskRow, error) {
	if _, err := tx.Exec(ctx, `UPDATE project_tasks SET version = version + 1, updated_at = $2 WHERE id = $1`, taskID, now); err != nil {
		return taskRow{}, err
	}
	updated, err := scanTask(tx.QueryRow(ctx, `
		SELECT `+taskColumnsNoAlias+` FROM project_tasks t JOIN projects p ON p.id = t.project_id WHERE t.id = $1`, taskID))
	if err != nil {
		return taskRow{}, err
	}
	et := chatv1.ProjectEventType_PROJECT_EVENT_TYPE_TASK_UPDATED
	if eventType == "moved" {
		et = chatv1.ProjectEventType_PROJECT_EVENT_TYPE_TASK_MOVED
	}
	if _, err := s.emitActivity(ctx, tx, eff, activityInput{
		ProjectID: projectID, ActorID: actorID, TaskID: taskID,
		EventType: et, Event: taskEventPayload(updated),
	}, now); err != nil {
		return taskRow{}, err
	}
	return updated, nil
}

func (s *Service) AddChecklistItem(ctx context.Context, req *connect.Request[chatv1.AddChecklistItemRequest]) (*connect.Response[chatv1.ChecklistItem], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	m := req.Msg
	resp, eff, err := runIdempotent(ctx, s, p.UserID, "AddChecklistItem", m.ClientRequestId, m, func(tx pgx.Tx, eff *effects) (*chatv1.ChecklistItem, error) {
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
		text, ok := validChecklistText(m.Text)
		if !ok {
			return nil, invalidArg("invalid_checklist_text", "invalid checklist text")
		}
		var count int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM project_checklist_items WHERE task_id = $1`, task.ID).Scan(&count); err != nil {
			return nil, storageErr(err)
		}
		if count >= 50 {
			return nil, httpx.Error(connect.CodeResourceExhausted, "checklist_limit_reached", "checklist limit reached")
		}
		var last *string
		if err := tx.QueryRow(ctx, `
			SELECT rank FROM project_checklist_items WHERE task_id = $1
			ORDER BY rank COLLATE "C" DESC LIMIT 1`, task.ID).Scan(&last); err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return nil, storageErr(err)
		}
		var prev int64
		if last != nil {
			prev = mustDecode(*last)
		}
		rank, ok := computeRank(prev, 0)
		if !ok {
			rank = encodeRank(prev + 1)
		}
		now := s.now()
		item := checklistRow{
			ID: "chk_" + newUUIDv7(), TaskID: task.ID, Text: text, Done: false,
			Rank: rank, Version: 1, CreatedAt: now, UpdatedAt: now,
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO project_checklist_items (id, task_id, text, done, rank, version, created_at, updated_at)
			VALUES ($1, $2, $3, false, $4, 1, $5, $5)`,
			item.ID, item.TaskID, item.Text, item.Rank, now); err != nil {
			return nil, storageErr(err)
		}
		updated, err := s.touchTaskEvent(ctx, tx, eff, p.UserID, project.ID, task.ID, "updated", now)
		if err != nil {
			return nil, storageErr(err)
		}
		out := item.proto()
		out.TaskVersion = updated.Version
		return out, nil
	})
	if err != nil {
		return nil, err
	}
	s.dispatch(ctx, eff)
	return connect.NewResponse(resp), nil
}

func (s *Service) UpdateChecklistItem(ctx context.Context, req *connect.Request[chatv1.UpdateChecklistItemRequest]) (*connect.Response[chatv1.ChecklistItem], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	m := req.Msg
	resp, eff, err := runIdempotent(ctx, s, p.UserID, "UpdateChecklistItem", m.ClientRequestId, m, func(tx pgx.Tx, eff *effects) (*chatv1.ChecklistItem, error) {
		if m.ItemId == "" {
			return nil, invalidArg("invalid_id", "item_id is required")
		}
		var taskID string
		err := tx.QueryRow(ctx, `SELECT task_id FROM project_checklist_items WHERE id = $1`, m.ItemId).Scan(&taskID)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, notFound("checklist_not_found")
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
		item, err := scanChecklist(tx.QueryRow(ctx, `SELECT `+checklistColumns+` FROM project_checklist_items WHERE id = $1 FOR UPDATE`, m.ItemId))
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, notFound("checklist_not_found")
		}
		if err != nil {
			return nil, storageErr(err)
		}
		if err := checkVersion(item.Version, m.BaseVersion); err != nil {
			return nil, err
		}
		text, done := item.Text, item.Done
		if m.Text != nil {
			v, ok := validChecklistText(*m.Text)
			if !ok {
				return nil, invalidArg("invalid_checklist_text", "invalid checklist text")
			}
			text = v
		}
		if m.Done != nil {
			done = *m.Done
		}
		now := s.now()
		if _, err := tx.Exec(ctx, `
			UPDATE project_checklist_items SET text = $2, done = $3, version = version + 1, updated_at = $4 WHERE id = $1`,
			item.ID, text, done, now); err != nil {
			return nil, storageErr(err)
		}
		item.Text, item.Done = text, done
		item.Version++
		item.UpdatedAt = now
		updated, err := s.touchTaskEvent(ctx, tx, eff, p.UserID, project.ID, task.ID, "updated", now)
		if err != nil {
			return nil, storageErr(err)
		}
		out := item.proto()
		out.TaskVersion = updated.Version
		return out, nil
	})
	if err != nil {
		return nil, err
	}
	s.dispatch(ctx, eff)
	return connect.NewResponse(resp), nil
}

func (s *Service) DeleteChecklistItem(ctx context.Context, req *connect.Request[chatv1.DeleteChecklistItemRequest]) (*connect.Response[chatv1.DeleteChecklistItemResponse], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	m := req.Msg
	resp, eff, err := runIdempotent(ctx, s, p.UserID, "DeleteChecklistItem", m.ClientRequestId, m, func(tx pgx.Tx, eff *effects) (*chatv1.DeleteChecklistItemResponse, error) {
		if m.ItemId == "" {
			return nil, invalidArg("invalid_id", "item_id is required")
		}
		var taskID string
		err := tx.QueryRow(ctx, `SELECT task_id FROM project_checklist_items WHERE id = $1`, m.ItemId).Scan(&taskID)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, notFound("checklist_not_found")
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
		item, err := scanChecklist(tx.QueryRow(ctx, `SELECT `+checklistColumns+` FROM project_checklist_items WHERE id = $1 FOR UPDATE`, m.ItemId))
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, notFound("checklist_not_found")
		}
		if err != nil {
			return nil, storageErr(err)
		}
		if err := checkVersion(item.Version, m.BaseVersion); err != nil {
			return nil, err
		}
		now := s.now()
		if _, err := tx.Exec(ctx, `DELETE FROM project_checklist_items WHERE id = $1`, item.ID); err != nil {
			return nil, storageErr(err)
		}
		updated, err := s.touchTaskEvent(ctx, tx, eff, p.UserID, project.ID, task.ID, "updated", now)
		if err != nil {
			return nil, storageErr(err)
		}
		return &chatv1.DeleteChecklistItemResponse{TaskVersion: updated.Version}, nil
	})
	if err != nil {
		return nil, err
	}
	s.dispatch(ctx, eff)
	return connect.NewResponse(resp), nil
}
