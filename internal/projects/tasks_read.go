package projects

// tasks_read.go owns task read and watch RPCs: ToggleTaskWatch, offset cursor
// helpers for task lists, bulk watcher marking, ListTasks, and ListMyTasks.

import (
	"context"
	"encoding/base64"
	"errors"
	"strconv"
	"strings"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"

	chatv1 "example.com/chat/gen/go/chat/v1"
)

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
