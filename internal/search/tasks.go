package search

import (
	"context"
	"strings"
	"time"
	"unicode/utf8"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"
	"google.golang.org/protobuf/types/known/timestamppb"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/auth"
	"example.com/chat/internal/httpx"
)

// SetPMEnabled toggles SearchTasks (PM_ENABLED feature flag).
func (s *Service) SetPMEnabled(enabled bool) { s.pmEnabled = enabled }

// SearchTasks runs a BM25 query over the trigger-synced search_tasks
// projection, filtered in SQL by the caller's visible non-deleted projects.
func (s *Service) SearchTasks(ctx context.Context, req *connect.Request[chatv1.SearchTasksRequest]) (*connect.Response[chatv1.SearchTasksResponse], error) {
	p, ok := auth.PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	if !s.pmEnabled {
		return nil, httpx.Error(connect.CodeUnimplemented, "feature_disabled", "project management is disabled")
	}
	start := time.Now()
	m := req.Msg
	query := strings.TrimSpace(m.Query)
	if query == "" {
		return nil, httpx.Error(connect.CodeInvalidArgument, "empty_query", "query is required")
	}
	if utf8.RuneCountInString(query) > maxQueryLen {
		return nil, httpx.Error(connect.CodeInvalidArgument, "query_too_long", "query must be at most 256 characters")
	}
	if strings.ContainsAny(query, "\x00\r\n") {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_query", "query contains invalid characters")
	}
	limit := int(m.Limit)
	if limit == 0 {
		limit = defaultLimit
	}
	if limit < 0 || limit > maxLimit {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_limit", "limit must be 1..50")
	}
	offset, err := decodeCursor(m.Cursor)
	if err != nil {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_cursor", "invalid cursor")
	}
	if m.ProjectId != "" {
		var one int
		err := s.st.DB().QueryRow(ctx, `SELECT 1 FROM projects WHERE id = $1 AND deleted_at IS NULL`, m.ProjectId).Scan(&one)
		if pgx.ErrNoRows == err {
			return connect.NewResponse(&chatv1.SearchTasksResponse{TookMs: uint32(time.Since(start).Milliseconds())}), nil
		}
		if err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
	}
	rows, err := s.st.DB().Query(ctx, `
		SELECT st.task_id, pdb.score(st.task_id) AS score, p.name, p.key, st.description_markdown
		FROM search_tasks st
		JOIN projects p ON p.id = st.project_id AND p.deleted_at IS NULL
		JOIN workspace_members wm ON wm.workspace_id = p.workspace_id AND wm.user_id = $1
		LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = $1
		WHERE st.deleted_at IS NULL
		  AND (p.visibility = 1 OR pm.user_id IS NOT NULL OR wm.role IN ('owner', 'admin'))
		  AND (p.status = 1 OR $2 <> '')
		  AND ($2 = '' OR p.id = $2)
		  AND ($3 = '' OR p.workspace_id = $3)
		  AND st @@@ $4
		ORDER BY score DESC, st.updated_at DESC, st.task_id DESC
		LIMIT $5 OFFSET $6`,
		p.UserID, m.ProjectId, m.WorkspaceId, "title:("+query+")^2 OR description_markdown:("+query+")", limit+1, offset)
	if err != nil {
		if isQuerySyntaxError(err) {
			return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_query", "invalid search query")
		}
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	type hit struct {
		taskID string
		score  float64
		projNm string
		projKy string
		desc   string
	}
	hits := []hit{}
	for rows.Next() {
		var h hit
		if err := rows.Scan(&h.taskID, &h.score, &h.projNm, &h.projKy, &h.desc); err != nil {
			rows.Close()
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
		hits = append(hits, h)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	rows.Close()
	nextCursor := ""
	if len(hits) > limit {
		hits = hits[:limit]
		nextCursor = encodeCursor(offset + limit)
	}
	ids := make([]string, 0, len(hits))
	for _, h := range hits {
		ids = append(ids, h.taskID)
	}
	tasksByID := map[string]*chatv1.Task{}
	if len(ids) > 0 {
		trows, err := s.st.DB().Query(ctx, `
			SELECT t.id, t.project_id, p.key, t.number, t.section_id, t.title, t.description_markdown,
			       COALESCE(t.assignee_id, ''), t.priority, t.due_date, t.rank, t.completed_at,
			       t.version, t.created_by, t.created_at, t.updated_at,
			       COALESCE((SELECT array_agg(tl.label_id ORDER BY tl.label_id) FROM project_task_labels tl WHERE tl.task_id = t.id), '{}'),
			       EXISTS (SELECT 1 FROM project_task_watchers w WHERE w.task_id = t.id AND w.user_id = $2)
			FROM project_tasks t JOIN projects p ON p.id = t.project_id
			WHERE t.id = ANY($1) AND t.deleted_at IS NULL`, ids, p.UserID)
		if err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
		for trows.Next() {
			var (
				id, projectID, key, sectionID, title, desc, assignee, rank, createdBy string
				number, version                                                       int64
				priority                                                              int16
				dueDate, completedAt                                                  *time.Time
				createdAt, updatedAt                                                  time.Time
				labelIDs                                                              []string
				watching                                                              bool
			)
			if err := trows.Scan(&id, &projectID, &key, &number, &sectionID, &title, &desc,
				&assignee, &priority, &dueDate, &rank, &completedAt, &version, &createdBy,
				&createdAt, &updatedAt, &labelIDs, &watching); err != nil {
				trows.Close()
				return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
			}
			t := &chatv1.Task{
				Id: id, ProjectId: projectID, ProjectKey: key, Number: number,
				TaskRef: key + "-" + itoa(number), SectionId: sectionID, Title: title,
				DescriptionMarkdown: desc, AssigneeId: assignee, Priority: chatv1.TaskPriority(priority),
				LabelIds: labelIDs, CreatedBy: createdBy, Rank: rank, Version: version,
				CreatedAt: timestamppb.New(createdAt), UpdatedAt: timestamppb.New(updatedAt),
				Watching: watching,
			}
			if dueDate != nil {
				t.DueDate = dueDate.Format("2006-01-02")
			}
			if completedAt != nil {
				t.CompletedAt = timestamppb.New(*completedAt)
			}
			tasksByID[id] = t
		}
		if err := trows.Err(); err != nil {
			trows.Close()
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
		trows.Close()
	}
	out := make([]*chatv1.TaskSearchHit, 0, len(hits))
	for _, h := range hits {
		t := tasksByID[h.taskID]
		if t == nil {
			continue
		}
		snippet := makeSnippet(t.DescriptionMarkdown, query)
		if snippet == "" {
			snippet = makeSnippet(t.Title, query)
		}
		out = append(out, &chatv1.TaskSearchHit{
			Task: t, Score: h.score, ProjectName: h.projNm, ProjectKey: h.projKy, Snippet: snippet,
		})
	}
	return connect.NewResponse(&chatv1.SearchTasksResponse{
		Hits:       out,
		NextCursor: nextCursor,
		TookMs:     uint32(time.Since(start).Milliseconds()),
	}), nil
}

func itoa(n int64) string {
	if n == 0 {
		return "0"
	}
	var buf [24]byte
	i := len(buf)
	neg := n < 0
	if neg {
		n = -n
	}
	for n > 0 {
		i--
		buf[i] = byte('0' + n%10)
		n /= 10
	}
	if neg {
		i--
		buf[i] = '-'
	}
	return string(buf[i:])
}
