package projects

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"time"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/httpx"
)

func (s *Service) loadTaskAccess(ctx context.Context, tx pgx.Tx, userID, taskID string, forUpdate, allowDeleted bool) (projectRow, taskRow, error) {
	if taskID == "" {
		return projectRow{}, taskRow{}, invalidArg("invalid_id", "task_id is required")
	}
	var projectID string
	var deletedAt *time.Time
	err := tx.QueryRow(ctx, `SELECT project_id, deleted_at FROM project_tasks WHERE id = $1`, taskID).Scan(&projectID, &deletedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return projectRow{}, taskRow{}, notFound("task_not_found")
	}
	if err != nil {
		return projectRow{}, taskRow{}, storageErr(err)
	}
	project, err := loadProjectAccess(ctx, tx, userID, projectID, forUpdate)
	if err != nil {
		return projectRow{}, taskRow{}, err
	}
	if deletedAt != nil && !allowDeleted {
		return projectRow{}, taskRow{}, notFound("task_not_found")
	}
	task, err := scanTask(tx.QueryRow(ctx, `
		SELECT `+taskColumnsNoAlias+`
		FROM project_tasks t JOIN projects p ON p.id = t.project_id
		WHERE t.id = $1`, taskID))
	if errors.Is(err, pgx.ErrNoRows) {
		return projectRow{}, taskRow{}, notFound("task_not_found")
	}
	if err != nil {
		return projectRow{}, taskRow{}, storageErr(err)
	}
	return project, task, nil
}

func (s *Service) loadTaskRead(ctx context.Context, q queryRower, userID, taskID string) (projectRow, taskRow, error) {
	if taskID == "" {
		return projectRow{}, taskRow{}, invalidArg("invalid_id", "task_id is required")
	}
	var projectID string
	err := q.QueryRow(ctx, `SELECT project_id FROM project_tasks WHERE id = $1 AND deleted_at IS NULL`, taskID).Scan(&projectID)
	if errors.Is(err, pgx.ErrNoRows) {
		return projectRow{}, taskRow{}, notFound("task_not_found")
	}
	if err != nil {
		return projectRow{}, taskRow{}, storageErr(err)
	}
	project, err := loadProjectAccessRead(ctx, q, userID, projectID)
	if err != nil {
		return projectRow{}, taskRow{}, err
	}
	task, err := scanTask(q.QueryRow(ctx, `
		SELECT `+taskColumnsNoAlias+`
		FROM project_tasks t JOIN projects p ON p.id = t.project_id
		WHERE t.id = $1`, taskID))
	if errors.Is(err, pgx.ErrNoRows) {
		return projectRow{}, taskRow{}, notFound("task_not_found")
	}
	if err != nil {
		return projectRow{}, taskRow{}, storageErr(err)
	}
	return project, task, nil
}

func (s *Service) withWatch(ctx context.Context, q queryRower, userID string, task *taskRow) {
	task.Watching = s.isWatching(ctx, q, task.ID, userID)
}

func (s *Service) loadSectionInProject(ctx context.Context, tx pgx.Tx, projectID, sectionID string, forUpdate bool) (sectionRow, error) {
	if sectionID == "" {
		return sectionRow{}, notFound("section_not_found")
	}
	q := `SELECT ` + sectionColumns + ` FROM project_sections WHERE id = $1 AND project_id = $2`
	if forUpdate {
		q += ` FOR UPDATE`
	}
	sec, err := scanSection(tx.QueryRow(ctx, q, sectionID, projectID))
	if errors.Is(err, pgx.ErrNoRows) {
		return sectionRow{}, notFound("section_not_found")
	}
	if err != nil {
		return sectionRow{}, storageErr(err)
	}
	return sec, nil
}

func (s *Service) defaultTodoSection(ctx context.Context, tx pgx.Tx, projectID string) (sectionRow, error) {
	sec, err := scanSection(tx.QueryRow(ctx, `
		SELECT `+sectionColumns+` FROM project_sections
		WHERE project_id = $1 AND kind = 1 ORDER BY rank COLLATE "C", id LIMIT 1`, projectID))
	if errors.Is(err, pgx.ErrNoRows) {
		return sectionRow{}, httpx.Error(connect.CodeFailedPrecondition, "section_not_found", "project has no TODO section")
	}
	if err != nil {
		return sectionRow{}, storageErr(err)
	}
	return sec, nil
}

func (s *Service) validateAssignee(ctx context.Context, tx pgx.Tx, project projectRow, assigneeID string) error {
	if assigneeID == "" {
		return nil
	}
	var wsRole string
	err := tx.QueryRow(ctx, `
		SELECT role FROM workspace_members WHERE workspace_id = $1 AND user_id = $2`,
		project.WorkspaceID, assigneeID).Scan(&wsRole)
	if errors.Is(err, pgx.ErrNoRows) {
		return invalidArg("invalid_assignee", "invalid assignee")
	}
	if err != nil {
		return storageErr(err)
	}
	if project.Visibility == visibilityPrivate && wsRole != "owner" && wsRole != "admin" {
		var one int
		err := tx.QueryRow(ctx, `SELECT 1 FROM project_members WHERE project_id = $1 AND user_id = $2`, project.ID, assigneeID).Scan(&one)
		if errors.Is(err, pgx.ErrNoRows) {
			return invalidArg("invalid_assignee", "invalid assignee")
		}
		if err != nil {
			return storageErr(err)
		}
	}
	return nil
}

func (s *Service) validateLabelIDs(ctx context.Context, tx pgx.Tx, projectID string, raw []string) ([]string, error) {
	if len(raw) == 0 {
		return nil, nil
	}
	seen := map[string]struct{}{}
	ids := make([]string, 0, len(raw))
	for _, id := range raw {
		if id == "" {
			return nil, limitError(connect.CodeInvalidArgument, "invalid_labels", "invalid labels", 5)
		}
		if _, dup := seen[id]; dup {
			continue
		}
		seen[id] = struct{}{}
		ids = append(ids, id)
	}
	if len(ids) > 5 {
		return nil, limitError(connect.CodeInvalidArgument, "invalid_labels", "too many labels", 5)
	}
	var count int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM project_labels WHERE project_id = $1 AND id = ANY($2)`, projectID, ids).Scan(&count); err != nil {
		return nil, storageErr(err)
	}
	if count != len(ids) {
		return nil, limitError(connect.CodeInvalidArgument, "invalid_labels", "invalid labels", 5)
	}
	return ids, nil
}

func (s *Service) nextTaskNumber(ctx context.Context, tx pgx.Tx, projectID string) (int64, error) {
	var n int64
	err := tx.QueryRow(ctx, `SELECT COALESCE(MAX(number), 0) + 1 FROM project_tasks WHERE project_id = $1`, projectID).Scan(&n)
	return n, err
}

func (s *Service) appendTaskRank(ctx context.Context, tx pgx.Tx, sectionID string) (string, error) {
	var last *string
	err := tx.QueryRow(ctx, `
		SELECT rank FROM project_tasks WHERE section_id = $1 AND deleted_at IS NULL
		ORDER BY rank COLLATE "C" DESC LIMIT 1`, sectionID).Scan(&last)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return "", err
	}
	if last == nil {
		return encodeRank(rankSpacing), nil
	}
	prev := mustDecode(*last)
	r, ok := computeRank(prev, 0)
	if ok {
		return r, nil
	}
	// Rebalance this section.
	rows, err := tx.Query(ctx, `
		SELECT id FROM project_tasks WHERE section_id = $1 AND deleted_at IS NULL
		ORDER BY rank COLLATE "C", id`, sectionID)
	if err != nil {
		return "", err
	}
	ids, err := scanIDs(rows)
	if err != nil {
		return "", err
	}
	for i, id := range ids {
		if _, err := tx.Exec(ctx, `UPDATE project_tasks SET rank = $2 WHERE id = $1`, id, encodeRank(int64(i+1)*rankSpacing)); err != nil {
			return "", err
		}
	}
	return encodeRank(int64(len(ids)+1) * rankSpacing), nil
}

// taskRankAfter computes a rank in targetSection positioned after anchorID
// (empty = front). Moving taskID is excluded from adjacency.
func (s *Service) taskRankAfter(ctx context.Context, tx pgx.Tx, targetSectionID, anchorID, movingTaskID string) (string, error) {
	var prevRank int64
	if anchorID != "" {
		var anchorSection string
		var anchorRank string
		var anchorDeleted *time.Time
		err := tx.QueryRow(ctx, `
			SELECT section_id, rank, deleted_at FROM project_tasks
			WHERE id = $1 AND project_id = (SELECT project_id FROM project_sections WHERE id = $2)`,
			anchorID, targetSectionID).Scan(&anchorSection, &anchorRank, &anchorDeleted)
		if errors.Is(err, pgx.ErrNoRows) || (err == nil && (anchorDeleted != nil || anchorSection != targetSectionID)) {
			return "", errAnchorMissing
		}
		if err != nil {
			return "", err
		}
		prevRank = mustDecode(anchorRank)
	}
	var next *string
	var err error
	if anchorID == "" {
		err = tx.QueryRow(ctx, `
			SELECT rank FROM project_tasks
			WHERE section_id = $1 AND deleted_at IS NULL AND id <> $2
			ORDER BY rank COLLATE "C" ASC LIMIT 1`, targetSectionID, movingTaskID).Scan(&next)
	} else {
		err = tx.QueryRow(ctx, `
			SELECT rank FROM project_tasks
			WHERE section_id = $1 AND deleted_at IS NULL AND id <> $2 AND rank COLLATE "C" > $3 COLLATE "C"
			ORDER BY rank COLLATE "C" ASC LIMIT 1`, targetSectionID, movingTaskID, encodeRank(prevRank)).Scan(&next)
	}
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return "", err
	}
	var nextRank int64
	if next != nil {
		nextRank = mustDecode(*next)
	}
	r, ok := computeRank(prevRank, nextRank)
	if ok {
		return r, nil
	}
	// Rebalance the target section (excluding the moving task, which is not in
	// its final position yet).
	rows, err := tx.Query(ctx, `
		SELECT id FROM project_tasks
		WHERE section_id = $1 AND deleted_at IS NULL AND id <> $2
		ORDER BY rank COLLATE "C", id`, targetSectionID, movingTaskID)
	if err != nil {
		return "", err
	}
	ids, err := scanIDs(rows)
	if err != nil {
		return "", err
	}
	ranks := make(map[string]int64, len(ids))
	for i, id := range ids {
		v := int64(i+1) * rankSpacing
		ranks[id] = v
		if _, err := tx.Exec(ctx, `UPDATE project_tasks SET rank = $2 WHERE id = $1`, id, encodeRank(v)); err != nil {
			return "", err
		}
	}
	if anchorID != "" {
		prevRank = ranks[anchorID]
	}
	// Recompute next as first item (in new ordering) after prevRank.
	var nextVal int64
	found := false
	ordered := make([]int64, 0, len(ranks))
	for _, v := range ranks {
		ordered = append(ordered, v)
	}
	sort.Slice(ordered, func(i, j int) bool { return ordered[i] < ordered[j] })
	for _, v := range ordered {
		if v > prevRank {
			nextVal = v
			found = true
			break
		}
	}
	if !found {
		nextVal = 0
	}
	r, ok = computeRank(prevRank, nextVal)
	if !ok {
		return "", abortConflict()
	}
	return r, nil
}

func taskSnapshot(t taskRow) *chatv1.Task {
	p := t.proto()
	p.Watching = false
	return p
}

func taskEventPayload(t taskRow) *chatv1.ProjectEvent {
	return &chatv1.ProjectEvent{Payload: &chatv1.ProjectEvent_Task{Task: taskSnapshot(t)}}
}

type taskCreatePayload struct {
	Title       string   `json:"title"`
	Description string   `json:"description"`
	Assignee    string   `json:"assignee"`
	Priority    int32    `json:"priority"`
	DueDate     string   `json:"due_date"`
	SectionID   string   `json:"section_id"`
	LabelIDs    []string `json:"label_ids"`
}

func hashTaskCreate(p taskCreatePayload) []byte {
	labels := append([]string(nil), p.LabelIDs...)
	sort.Strings(labels)
	p.LabelIDs = labels
	b := []byte(fmt.Sprintf("%s\x00%s\x00%s\x00%d\x00%s\x00%s\x00%s", p.Title, p.Description, p.Assignee, p.Priority, p.DueDate, p.SectionID, strings.Join(labels, ",")))
	h := sha256.Sum256(b)
	return h[:]
}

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

func (s *Service) ToggleTaskWatch(ctx context.Context, req *connect.Request[chatv1.ToggleTaskWatchRequest]) (*connect.Response[chatv1.TaskWatchState], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	m := req.Msg
	resp, eff, err := runIdempotent(ctx, s, p.UserID, "ToggleTaskWatch", m.ClientRequestId, m, func(tx pgx.Tx, eff *effects) (*chatv1.TaskWatchState, error) {
		project, task, err := s.loadTaskAccess(ctx, tx, p.UserID, m.TaskId, false, false)
		if err != nil {
			return nil, err
		}
		if err := requirePerm(project, permView); err != nil {
			return nil, err
		}
		if err := requireActive(project); err != nil {
			return nil, err
		}
		now := s.now()
		if m.Watching {
			if _, err := tx.Exec(ctx, `
				INSERT INTO project_task_watchers (task_id, user_id, created_at) VALUES ($1, $2, $3)
				ON CONFLICT DO NOTHING`, task.ID, p.UserID, now); err != nil {
				return nil, storageErr(err)
			}
		} else {
			if _, err := tx.Exec(ctx, `DELETE FROM project_task_watchers WHERE task_id = $1 AND user_id = $2`, task.ID, p.UserID); err != nil {
				return nil, storageErr(err)
			}
		}
		return &chatv1.TaskWatchState{TaskId: task.ID, Watching: m.Watching}, nil
	})
	if err != nil {
		return nil, err
	}
	s.dispatch(ctx, eff)
	return connect.NewResponse(resp), nil
}

func encodeOffsetCursor(offset int) string {
	return base64.RawURLEncoding.EncodeToString([]byte("o:" + strconv.Itoa(offset)))
}

func decodeOffsetCursor(raw string) (int, error) {
	if raw == "" {
		return 0, nil
	}
	b, err := base64.RawURLEncoding.DecodeString(raw)
	if err != nil || !strings.HasPrefix(string(b), "o:") {
		return 0, errors.New("bad cursor")
	}
	n, err := strconv.Atoi(strings.TrimPrefix(string(b), "o:"))
	if err != nil || n < 0 {
		return 0, errors.New("bad cursor")
	}
	return n, nil
}

func (s *Service) markWatchingBulk(ctx context.Context, q interface {
	Query(context.Context, string, ...any) (pgx.Rows, error)
}, userID string, tasks []taskRow) error {
	if len(tasks) == 0 {
		return nil
	}
	ids := make([]string, 0, len(tasks))
	for _, t := range tasks {
		ids = append(ids, t.ID)
	}
	rows, err := q.Query(ctx, `SELECT task_id FROM project_task_watchers WHERE user_id = $1 AND task_id = ANY($2)`, userID, ids)
	if err != nil {
		return err
	}
	watched, err := scanIDs(rows)
	if err != nil {
		return err
	}
	set := make(map[string]struct{}, len(watched))
	for _, id := range watched {
		set[id] = struct{}{}
	}
	for i := range tasks {
		_, tasks[i].Watching = set[tasks[i].ID]
	}
	return nil
}

func (s *Service) ListTasks(ctx context.Context, req *connect.Request[chatv1.ListTasksRequest]) (*connect.Response[chatv1.ListTasksResponse], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	m := req.Msg
	if m.ProjectId == "" {
		return nil, invalidArg("invalid_id", "project_id is required")
	}
	limit := int(m.Limit)
	if limit == 0 {
		limit = 100
	}
	if limit < 0 || limit > maxPageLimit {
		return nil, limitError(connect.CodeInvalidArgument, "invalid_limit", "invalid limit", maxPageLimit)
	}
	offset, err := decodeOffsetCursor(m.Cursor)
	if err != nil {
		return nil, invalidArg("invalid_cursor", "invalid cursor")
	}
	if _, err := loadProjectAccessRead(ctx, s.st.DB(), p.UserID, m.ProjectId); err != nil {
		return nil, err
	}
	args := []any{m.ProjectId}
	conds := []string{"t.project_id = $1", "t.deleted_at IS NULL"}
	add := func(v any) string {
		args = append(args, v)
		return "$" + strconv.Itoa(len(args))
	}
	if m.SectionId != "" {
		conds = append(conds, "t.section_id = "+add(m.SectionId))
	}
	if m.AssigneeId != "" {
		conds = append(conds, "t.assignee_id = "+add(m.AssigneeId))
	}
	if m.LabelId != "" {
		conds = append(conds, "EXISTS (SELECT 1 FROM project_task_labels tl WHERE tl.task_id = t.id AND tl.label_id = "+add(m.LabelId)+")")
	}
	if m.Priority != nil {
		if !validPriority(*m.Priority) {
			return nil, invalidArg("invalid_priority", "invalid task priority")
		}
		conds = append(conds, "t.priority = "+add(int16(*m.Priority)))
	}
	if m.Status != chatv1.TaskStatusFilter_TASK_STATUS_FILTER_UNSPECIFIED {
		switch m.Status {
		case chatv1.TaskStatusFilter_TASK_STATUS_FILTER_OPEN:
			conds = append(conds, "t.completed_at IS NULL")
		case chatv1.TaskStatusFilter_TASK_STATUS_FILTER_COMPLETED:
			conds = append(conds, "t.completed_at IS NOT NULL")
		case chatv1.TaskStatusFilter_TASK_STATUS_FILTER_ALL:
		default:
			return nil, invalidArg("invalid_status", "invalid status filter")
		}
	}
	if m.DueBefore != "" {
		if _, _, ok := parseDueDate(m.DueBefore); !ok {
			return nil, invalidArg("invalid_due_date", "invalid due date")
		}
		conds = append(conds, "t.due_date IS NOT NULL AND t.due_date <= "+add(m.DueBefore)+"::date")
	}
	if m.DueAfter != "" {
		if _, _, ok := parseDueDate(m.DueAfter); !ok {
			return nil, invalidArg("invalid_due_date", "invalid due date")
		}
		conds = append(conds, "t.due_date IS NOT NULL AND t.due_date >= "+add(m.DueAfter)+"::date")
	}
	order := `s.rank COLLATE "C", t.rank COLLATE "C", t.id`
	switch m.Sort {
	case chatv1.TaskSort_TASK_SORT_UNSPECIFIED, chatv1.TaskSort_TASK_SORT_BOARD:
		order = `s.rank COLLATE "C", t.rank COLLATE "C", t.id`
	case chatv1.TaskSort_TASK_SORT_DUE:
		order = `t.due_date ASC NULLS LAST, t.priority DESC, t.rank COLLATE "C", t.id`
	case chatv1.TaskSort_TASK_SORT_PRIORITY:
		order = `t.priority DESC, t.due_date ASC NULLS LAST, t.rank COLLATE "C", t.id`
	case chatv1.TaskSort_TASK_SORT_UPDATED:
		order = `t.updated_at DESC, t.id DESC`
	default:
		return nil, invalidArg("invalid_sort", "invalid sort")
	}
	args = append(args, limit+1, offset)
	q := `SELECT ` + taskColumnsNoAlias + `
		FROM project_tasks t
		JOIN projects p ON p.id = t.project_id
		JOIN project_sections s ON s.id = t.section_id
		WHERE ` + strings.Join(conds, " AND ") + `
		ORDER BY ` + order + `
		LIMIT $` + strconv.Itoa(len(args)-1) + ` OFFSET $` + strconv.Itoa(len(args))
	rows, err := s.st.DB().Query(ctx, q, args...)
	if err != nil {
		return nil, storageErr(err)
	}
	defer rows.Close()
	tasks := []taskRow{}
	for rows.Next() {
		r, err := scanTask(rows)
		if err != nil {
			return nil, storageErr(err)
		}
		tasks = append(tasks, r)
	}
	if err := rows.Err(); err != nil {
		return nil, storageErr(err)
	}
	out := &chatv1.ListTasksResponse{}
	if len(tasks) > limit {
		tasks = tasks[:limit]
		out.NextCursor = encodeOffsetCursor(offset + limit)
	}
	if err := s.markWatchingBulk(ctx, s.st.DB(), p.UserID, tasks); err != nil {
		return nil, storageErr(err)
	}
	for i := range tasks {
		out.Tasks = append(out.Tasks, tasks[i].proto())
	}
	return connect.NewResponse(out), nil
}

func (s *Service) ListMyTasks(ctx context.Context, req *connect.Request[chatv1.ListMyTasksRequest]) (*connect.Response[chatv1.ListMyTasksResponse], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	m := req.Msg
	limit := int(m.Limit)
	if limit == 0 {
		limit = 100
	}
	if limit < 0 || limit > maxPageLimit {
		return nil, limitError(connect.CodeInvalidArgument, "invalid_limit", "invalid limit", maxPageLimit)
	}
	offset, err := decodeOffsetCursor(m.Cursor)
	if err != nil {
		return nil, invalidArg("invalid_cursor", "invalid cursor")
	}
	wsID := m.WorkspaceId
	if wsID == "" {
		if err := s.st.DB().QueryRow(ctx, `SELECT workspace_id FROM user_workspaces WHERE user_id = $1`, p.UserID).Scan(&wsID); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return connect.NewResponse(&chatv1.ListMyTasksResponse{}), nil
			}
			return nil, storageErr(err)
		}
	}
	args := []any{p.UserID, wsID}
	conds := []string{
		"t.assignee_id = $1", "t.deleted_at IS NULL",
		"p.workspace_id = $2", "p.deleted_at IS NULL", "p.status = 1",
		"(p.visibility = 1 OR pm.user_id IS NOT NULL OR wm.role IN ('owner', 'admin'))",
	}
	switch m.Status {
	case chatv1.TaskStatusFilter_TASK_STATUS_FILTER_UNSPECIFIED, chatv1.TaskStatusFilter_TASK_STATUS_FILTER_ALL:
	case chatv1.TaskStatusFilter_TASK_STATUS_FILTER_OPEN:
		conds = append(conds, "t.completed_at IS NULL")
	case chatv1.TaskStatusFilter_TASK_STATUS_FILTER_COMPLETED:
		conds = append(conds, "t.completed_at IS NOT NULL")
	default:
		return nil, invalidArg("invalid_status", "invalid status filter")
	}
	args = append(args, limit+1, offset)
	rows, err := s.st.DB().Query(ctx, `
		SELECT `+taskColumnsNoAlias+`
		FROM project_tasks t
		JOIN projects p ON p.id = t.project_id
		JOIN workspace_members wm ON wm.workspace_id = p.workspace_id AND wm.user_id = $1
		LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = $1
		WHERE `+strings.Join(conds, " AND ")+`
		ORDER BY t.due_date ASC NULLS LAST, t.priority DESC, t.updated_at DESC, t.id DESC
		LIMIT $`+strconv.Itoa(len(args)-1)+` OFFSET $`+strconv.Itoa(len(args)), args...)
	if err != nil {
		return nil, storageErr(err)
	}
	defer rows.Close()
	tasks := []taskRow{}
	for rows.Next() {
		r, err := scanTask(rows)
		if err != nil {
			return nil, storageErr(err)
		}
		tasks = append(tasks, r)
	}
	if err := rows.Err(); err != nil {
		return nil, storageErr(err)
	}
	out := &chatv1.ListMyTasksResponse{}
	if len(tasks) > limit {
		tasks = tasks[:limit]
		out.NextCursor = encodeOffsetCursor(offset + limit)
	}
	if err := s.markWatchingBulk(ctx, s.st.DB(), p.UserID, tasks); err != nil {
		return nil, storageErr(err)
	}
	for i := range tasks {
		out.Tasks = append(out.Tasks, tasks[i].proto())
	}
	return connect.NewResponse(out), nil
}
