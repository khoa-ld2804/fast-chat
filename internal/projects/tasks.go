package projects

// tasks.go owns task persistence primitives shared by task RPCs: project and task
// access loading, assignee and label validation, task numbering and rank placement,
// and the task snapshot/event-payload/idempotency-hash helpers.

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"sort"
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
