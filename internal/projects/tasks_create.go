package projects

// tasks_create.go owns the CreateTask RPC: request validation, client_task_id
// idempotency replay, task insertion, label linking, watcher/notification side
// effects, and task creation activity emission.

import (
	"context"
	"errors"
	"time"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/httpx"
)

func (s *Service) CreateTask(ctx context.Context, req *connect.Request[chatv1.CreateTaskRequest]) (*connect.Response[chatv1.Task], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	m := req.Msg
	res, eff, err := runIdempotent(ctx, s, p.UserID, "CreateTask", m.ClientRequestId, m, func(tx pgx.Tx, eff *effects) (*chatv1.Task, error) {
		if m.ClientTaskId != "" && !validRequestID(m.ClientTaskId) {
			return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_client_task_id", "invalid client_task_id")
		}
		project, err := loadProjectAccess(ctx, tx, p.UserID, m.ProjectId, true)
		if err != nil {
			return nil, err
		}
		if err := requirePerm(project, permEdit); err != nil {
			return nil, err
		}
		if err := requireActive(project); err != nil {
			return nil, err
		}
		title, ok := normalizeText(m.Title, maxTaskTitleRunes)
		if !ok {
			return nil, limitError(connect.CodeInvalidArgument, "invalid_task_title", "invalid task title", maxTaskTitleRunes)
		}
		desc, ok := validTaskDescription(m.DescriptionMarkdown)
		if !ok {
			return nil, limitError(connect.CodeInvalidArgument, "invalid_task_description", "invalid task description", maxTaskDescBytes)
		}
		priority := m.Priority
		if priority == chatv1.TaskPriority_TASK_PRIORITY_NONE && m.Priority != chatv1.TaskPriority_TASK_PRIORITY_NONE {
			priority = chatv1.TaskPriority_TASK_PRIORITY_NONE
		}
		if !validPriority(priority) {
			return nil, invalidArg("invalid_priority", "invalid task priority")
		}
		var dueDate *time.Time
		dueStr := ""
		if m.DueDate != "" {
			d, t, ok := parseDueDate(m.DueDate)
			if !ok {
				return nil, invalidArg("invalid_due_date", "invalid due date")
			}
			dueDate = &t
			dueStr = d
		}
		if err := s.validateAssignee(ctx, tx, project, m.AssigneeId); err != nil {
			return nil, err
		}
		labelIDs, err := s.validateLabelIDs(ctx, tx, project.ID, m.LabelIds)
		if err != nil {
			return nil, err
		}
		var sec sectionRow
		if m.SectionId == "" {
			sec, err = s.defaultTodoSection(ctx, tx, project.ID)
		} else {
			sec, err = s.loadSectionInProject(ctx, tx, project.ID, m.SectionId, false)
		}
		if err != nil {
			return nil, err
		}
		if m.ClientTaskId != "" {
			hash := hashTaskCreate(taskCreatePayload{Title: title, Description: desc, Assignee: m.AssigneeId, Priority: int32(priority), DueDate: dueStr, SectionID: sec.ID, LabelIDs: labelIDs})
			var existingID string
			var existingHash []byte
			var existingDeleted *time.Time
			err := tx.QueryRow(ctx, `
				SELECT id, client_task_hash, deleted_at FROM project_tasks
				WHERE project_id = $1 AND client_task_id = $2`, project.ID, m.ClientTaskId).Scan(&existingID, &existingHash, &existingDeleted)
			if err == nil {
				if existingDeleted != nil {
					return nil, notFound("task_not_found")
				}
				if string(existingHash) != string(hash) {
					return nil, httpx.Error(connect.CodeAlreadyExists, "idempotency_key_reuse", "client_task_id reused with a different payload")
				}
				existing, err := scanTask(tx.QueryRow(ctx, `
					SELECT `+taskColumnsNoAlias+` FROM project_tasks t JOIN projects p ON p.id = t.project_id WHERE t.id = $1`, existingID))
				if err != nil {
					return nil, storageErr(err)
				}
				s.withWatch(ctx, tx, p.UserID, &existing)
				return existing.proto(), nil
			} else if !errors.Is(err, pgx.ErrNoRows) {
				return nil, storageErr(err)
			}
		}
		var taskCount int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM project_tasks WHERE project_id = $1 AND deleted_at IS NULL`, project.ID).Scan(&taskCount); err != nil {
			return nil, storageErr(err)
		}
		if taskCount >= 5000 {
			return nil, httpx.Error(connect.CodeResourceExhausted, "task_limit_reached", "task limit reached")
		}
		number, err := s.nextTaskNumber(ctx, tx, project.ID)
		if err != nil {
			return nil, storageErr(err)
		}
		rank, err := s.appendTaskRank(ctx, tx, sec.ID)
		if err != nil {
			return nil, storageErr(err)
		}
		now := s.now()
		taskID := "tsk_" + newUUIDv7()
		var completedAt *time.Time
		if sec.Kind == sectionDone {
			completedAt = &now
		}
		var clientTaskID *string
		var clientTaskHash []byte
		if m.ClientTaskId != "" {
			clientTaskID = &m.ClientTaskId
			clientTaskHash = hashTaskCreate(taskCreatePayload{Title: title, Description: desc, Assignee: m.AssigneeId, Priority: int32(priority), DueDate: dueStr, SectionID: sec.ID, LabelIDs: labelIDs})
		}
		var assignee *string
		if m.AssigneeId != "" {
			assignee = &m.AssigneeId
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO project_tasks (id, project_id, section_id, number, title, description_markdown,
			 assignee_id, priority, due_date, rank, completed_at, version, created_by, created_at, updated_at,
			 client_task_id, client_task_hash)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 1, $12, $13, $13, $14, $15)`,
			taskID, project.ID, sec.ID, number, title, desc, assignee, int16(priority), dueDate, rank,
			completedAt, p.UserID, now, clientTaskID, clientTaskHash); err != nil {
			if isUniqueViolation(err) {
				return nil, httpx.Error(connect.CodeAlreadyExists, "idempotency_key_reuse", "client_task_id reused with a different payload")
			}
			return nil, storageErr(err)
		}
		for _, lid := range labelIDs {
			if _, err := tx.Exec(ctx, `INSERT INTO project_task_labels (task_id, label_id) VALUES ($1, $2)`, taskID, lid); err != nil {
				return nil, storageErr(err)
			}
		}
		_ = s.addWatcher(ctx, tx, taskID, p.UserID, now)
		if m.AssigneeId != "" {
			_ = s.addWatcher(ctx, tx, taskID, m.AssigneeId, now)
			if err := s.notify(ctx, tx, eff, project, p.UserID, chatv1.NotificationKind_NOTIFICATION_KIND_ASSIGNED, m.AssigneeId, taskID, "", now); err != nil {
				return nil, storageErr(err)
			}
		}
		mentioned, err := s.resolveMentionedUsers(ctx, tx, project, desc)
		if err != nil {
			return nil, storageErr(err)
		}
		for _, uid := range mentioned {
			_ = s.addWatcher(ctx, tx, taskID, uid, now)
			if err := s.notify(ctx, tx, eff, project, p.UserID, chatv1.NotificationKind_NOTIFICATION_KIND_MENTIONED, uid, taskID, "", now); err != nil {
				return nil, storageErr(err)
			}
		}
		task, err := scanTask(tx.QueryRow(ctx, `
			SELECT `+taskColumnsNoAlias+` FROM project_tasks t JOIN projects p ON p.id = t.project_id WHERE t.id = $1`, taskID))
		if err != nil {
			return nil, storageErr(err)
		}
		if _, err := s.emitActivity(ctx, tx, eff, activityInput{
			ProjectID: project.ID, ActorID: p.UserID, TaskID: taskID,
			EventType: chatv1.ProjectEventType_PROJECT_EVENT_TYPE_TASK_CREATED,
			Event:     taskEventPayload(task),
		}, now); err != nil {
			return nil, storageErr(err)
		}
		s.withWatch(ctx, tx, p.UserID, &task)
		return task.proto(), nil
	})
	if err != nil {
		return nil, err
	}
	s.dispatch(ctx, eff)
	return connect.NewResponse(res), nil
}
