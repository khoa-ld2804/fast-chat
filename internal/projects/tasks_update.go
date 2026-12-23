package projects

// tasks_update.go owns task mutation RPCs: UpdateTask field and label updates
// with assignee/mention notifications, MoveTask section/rank placement with
// completion state changes, and DeleteTask soft deletion.

import (
	"context"
	"errors"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"

	chatv1 "example.com/chat/gen/go/chat/v1"
)

func (s *Service) UpdateTask(ctx context.Context, req *connect.Request[chatv1.UpdateTaskRequest]) (*connect.Response[chatv1.Task], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	m := req.Msg
	res, eff, err := runIdempotent(ctx, s, p.UserID, "UpdateTask", m.ClientRequestId, m, func(tx pgx.Tx, eff *effects) (*chatv1.Task, error) {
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
		if err := checkVersion(task.Version, m.BaseVersion); err != nil {
			return nil, err
		}
		title, desc := task.Title, task.Description
		if m.Title != nil {
			v, ok := normalizeText(*m.Title, maxTaskTitleRunes)
			if !ok {
				return nil, limitError(connect.CodeInvalidArgument, "invalid_task_title", "invalid task title", maxTaskTitleRunes)
			}
			title = v
		}
		descChanged := false
		if m.DescriptionMarkdown != nil {
			v, ok := validTaskDescription(*m.DescriptionMarkdown)
			if !ok {
				return nil, limitError(connect.CodeInvalidArgument, "invalid_task_description", "invalid task description", maxTaskDescBytes)
			}
			if v != task.Description {
				descChanged = true
			}
			desc = v
		}
		assignee := task.AssigneeID
		assigneeChanged := false
		if m.ClearAssignee {
			assignee = nil
			assigneeChanged = task.AssigneeID != nil
		} else if m.AssigneeId != nil {
			if *m.AssigneeId == "" {
				return nil, invalidArg("invalid_assignee", "invalid assignee")
			}
			if err := s.validateAssignee(ctx, tx, project, *m.AssigneeId); err != nil {
				return nil, err
			}
			assignee = m.AssigneeId
			assigneeChanged = task.AssigneeID == nil || *task.AssigneeID != *m.AssigneeId
		}
		priority := task.Priority
		if m.Priority != nil {
			if !validPriority(*m.Priority) {
				return nil, invalidArg("invalid_priority", "invalid task priority")
			}
			priority = int16(*m.Priority)
		}
		dueDate := task.DueDate
		if m.ClearDueDate {
			dueDate = nil
		} else if m.DueDate != nil {
			_, t, ok := parseDueDate(*m.DueDate)
			if !ok {
				return nil, invalidArg("invalid_due_date", "invalid due date")
			}
			dueDate = &t
		}
		replaceLabels := false
		var labelIDs []string
		if len(m.LabelIds) > 0 {
			ids, err := s.validateLabelIDs(ctx, tx, project.ID, m.LabelIds)
			if err != nil {
				return nil, err
			}
			labelIDs = ids
			replaceLabels = true
		} else if m.ClearLabels {
			replaceLabels = true
		}
		now := s.now()
		if _, err := tx.Exec(ctx, `
			UPDATE project_tasks SET title = $2, description_markdown = $3, assignee_id = $4, priority = $5,
			 due_date = $6, version = version + 1, updated_at = $7 WHERE id = $1`,
			task.ID, title, desc, assignee, priority, dueDate, now); err != nil {
			return nil, storageErr(err)
		}
		if replaceLabels {
			if _, err := tx.Exec(ctx, `DELETE FROM project_task_labels WHERE task_id = $1`, task.ID); err != nil {
				return nil, storageErr(err)
			}
			for _, lid := range labelIDs {
				if _, err := tx.Exec(ctx, `INSERT INTO project_task_labels (task_id, label_id) VALUES ($1, $2)`, task.ID, lid); err != nil {
					return nil, storageErr(err)
				}
			}
		}
		if assigneeChanged && assignee != nil {
			_ = s.addWatcher(ctx, tx, task.ID, *assignee, now)
			if err := s.notify(ctx, tx, eff, project, p.UserID, chatv1.NotificationKind_NOTIFICATION_KIND_ASSIGNED, *assignee, task.ID, "", now); err != nil {
				return nil, storageErr(err)
			}
		}
		if descChanged {
			mentioned, err := s.resolveMentionedUsers(ctx, tx, project, desc)
			if err != nil {
				return nil, storageErr(err)
			}
			for _, uid := range mentioned {
				_ = s.addWatcher(ctx, tx, task.ID, uid, now)
				if err := s.notify(ctx, tx, eff, project, p.UserID, chatv1.NotificationKind_NOTIFICATION_KIND_MENTIONED, uid, task.ID, "", now); err != nil {
					return nil, storageErr(err)
				}
			}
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
		s.withWatch(ctx, tx, p.UserID, &updated)
		return updated.proto(), nil
	})
	if err != nil {
		return nil, err
	}
	s.dispatch(ctx, eff)
	return connect.NewResponse(res), nil
}

func (s *Service) MoveTask(ctx context.Context, req *connect.Request[chatv1.MoveTaskRequest]) (*connect.Response[chatv1.Task], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	m := req.Msg
	res, eff, err := runIdempotent(ctx, s, p.UserID, "MoveTask", m.ClientRequestId, m, func(tx pgx.Tx, eff *effects) (*chatv1.Task, error) {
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
		if err := checkVersion(task.Version, m.BaseVersion); err != nil {
			return nil, err
		}
		target, err := s.loadSectionInProject(ctx, tx, project.ID, m.TargetSectionId, false)
		if err != nil {
			return nil, err
		}
		if m.AfterTaskId == task.ID {
			s.withWatch(ctx, tx, p.UserID, &task)
			return task.proto(), nil
		}
		if m.AfterTaskId != "" {
			var one int
			err := tx.QueryRow(ctx, `
				SELECT 1 FROM project_tasks
				WHERE id = $1 AND project_id = $2 AND section_id = $3 AND deleted_at IS NULL`,
				m.AfterTaskId, project.ID, target.ID).Scan(&one)
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, abortConflict()
			}
			if err != nil {
				return nil, storageErr(err)
			}
		}
		rank, err := s.taskRankAfter(ctx, tx, target.ID, m.AfterTaskId, task.ID)
		if errors.Is(err, errAnchorMissing) {
			return nil, abortConflict()
		}
		if err != nil {
			return nil, storageErr(err)
		}
		now := s.now()
		wasDone := task.CompletedAt != nil
		nowDone := target.Kind == sectionDone
		completedAt := task.CompletedAt
		if nowDone && !wasDone {
			completedAt = &now
		} else if !nowDone {
			completedAt = nil
		}
		if _, err := tx.Exec(ctx, `
			UPDATE project_tasks SET section_id = $2, rank = $3, completed_at = $4,
			 version = version + 1, updated_at = $5 WHERE id = $1`,
			task.ID, target.ID, rank, completedAt, now); err != nil {
			return nil, storageErr(err)
		}
		updated, err := scanTask(tx.QueryRow(ctx, `
			SELECT `+taskColumnsNoAlias+` FROM project_tasks t JOIN projects p ON p.id = t.project_id WHERE t.id = $1`, task.ID))
		if err != nil {
			return nil, storageErr(err)
		}
		if _, err := s.emitActivity(ctx, tx, eff, activityInput{
			ProjectID: project.ID, ActorID: p.UserID, TaskID: task.ID,
			EventType: chatv1.ProjectEventType_PROJECT_EVENT_TYPE_TASK_MOVED,
			Event:     taskEventPayload(updated),
		}, now); err != nil {
			return nil, storageErr(err)
		}
		if nowDone && !wasDone {
			recipients := map[string]struct{}{}
			if updated.AssigneeID != nil {
				recipients[*updated.AssigneeID] = struct{}{}
			}
			recipients[updated.CreatedBy] = struct{}{}
			watchers, err := s.watcherIDs(ctx, tx, updated.ID)
			if err != nil {
				return nil, storageErr(err)
			}
			for _, uid := range watchers {
				recipients[uid] = struct{}{}
			}
			for uid := range recipients {
				if err := s.notify(ctx, tx, eff, project, p.UserID, chatv1.NotificationKind_NOTIFICATION_KIND_COMPLETED, uid, updated.ID, "", now); err != nil {
					return nil, storageErr(err)
				}
			}
		}
		s.withWatch(ctx, tx, p.UserID, &updated)
		return updated.proto(), nil
	})
	if err != nil {
		return nil, err
	}
	s.dispatch(ctx, eff)
	return connect.NewResponse(res), nil
}

func (s *Service) DeleteTask(ctx context.Context, req *connect.Request[chatv1.DeleteTaskRequest]) (*connect.Response[chatv1.DeleteTaskResponse], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	m := req.Msg
	resp, eff, err := runIdempotent(ctx, s, p.UserID, "DeleteTask", m.ClientRequestId, m, func(tx pgx.Tx, eff *effects) (*chatv1.DeleteTaskResponse, error) {
		project, task, err := s.loadTaskAccess(ctx, tx, p.UserID, m.TaskId, true, true)
		if err != nil {
			return nil, err
		}
		if err := requirePerm(project, permEdit); err != nil {
			return nil, err
		}
		if err := requireActive(project); err != nil {
			return nil, err
		}
		if task.DeletedAt != nil {
			return &chatv1.DeleteTaskResponse{}, nil
		}
		if err := checkVersion(task.Version, m.BaseVersion); err != nil {
			return nil, err
		}
		now := s.now()
		if _, err := tx.Exec(ctx, `
			UPDATE project_tasks SET deleted_at = $2, version = version + 1, updated_at = $2 WHERE id = $1`,
			task.ID, now); err != nil {
			return nil, storageErr(err)
		}
		if err := s.audit(ctx, tx, project, p.UserID, "task_deleted", "task", task.ID, now); err != nil {
			return nil, storageErr(err)
		}
		del := &chatv1.TaskDeleted{TaskId: task.ID, ProjectId: project.ID, Version: task.Version + 1, DeletedAtMs: now.UnixMilli()}
		if _, err := s.emitActivity(ctx, tx, eff, activityInput{
			ProjectID: project.ID, ActorID: p.UserID, TaskID: task.ID,
			EventType: chatv1.ProjectEventType_PROJECT_EVENT_TYPE_TASK_DELETED,
			Event:     &chatv1.ProjectEvent{Payload: &chatv1.ProjectEvent_TaskDeleted{TaskDeleted: del}},
		}, now); err != nil {
			return nil, storageErr(err)
		}
		return &chatv1.DeleteTaskResponse{}, nil
	})
	if err != nil {
		return nil, err
	}
	s.dispatch(ctx, eff)
	return connect.NewResponse(resp), nil
}
