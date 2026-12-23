package projects

// projects.go owns project read RPCs and shared project helpers: version checks,
// default section seeding, section/label/member loaders, project view assembly,
// project list cursors, and row-id scanning.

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

func checkVersion(got, want int64) error {
	if got != want {
		return versionConflict(got)
	}
	return nil
}

func defaultSections(projectID string, now time.Time) []sectionRow {
	names := []struct {
		name string
		kind int16
	}{
		{"Backlog", sectionTodo},
		{"To do", sectionTodo},
		{"In progress", sectionInProgress},
		{"In review", sectionInProgress},
		{"Done", sectionDone},
	}
	out := make([]sectionRow, 0, len(names))
	for i, n := range names {
		out = append(out, sectionRow{
			ID:        "sec_" + newUUIDv7(),
			ProjectID: projectID,
			Name:      n.name,
			Kind:      n.kind,
			Rank:      encodeRank(int64(i+1) * rankSpacing),
			Version:   1,
			CreatedAt: now,
			UpdatedAt: now,
		})
	}
	return out
}

func (s *Service) loadSections(ctx context.Context, q interface {
	Query(context.Context, string, ...any) (pgx.Rows, error)
}, projectID string) ([]sectionRow, error) {
	rows, err := q.Query(ctx, `SELECT `+sectionColumns+` FROM project_sections WHERE project_id = $1 ORDER BY rank COLLATE "C", id`, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []sectionRow{}
	for rows.Next() {
		r, err := scanSection(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *Service) loadLabels(ctx context.Context, q interface {
	Query(context.Context, string, ...any) (pgx.Rows, error)
}, projectID string) ([]labelRow, error) {
	rows, err := q.Query(ctx, `SELECT `+labelColumns+` FROM project_labels WHERE project_id = $1 ORDER BY lower(name), id`, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []labelRow{}
	for rows.Next() {
		r, err := scanLabel(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *Service) loadMembers(ctx context.Context, q interface {
	Query(context.Context, string, ...any) (pgx.Rows, error)
}, projectID string) ([]memberRow, error) {
	rows, err := q.Query(ctx, `
		SELECT pm.project_id, pm.user_id, pm.role, pm.joined_at, u.display_name, u.handle, u.avatar_url
		FROM project_members pm JOIN users u ON u.id = pm.user_id
		WHERE pm.project_id = $1 ORDER BY pm.role DESC, pm.joined_at, pm.user_id`, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []memberRow{}
	for rows.Next() {
		var r memberRow
		if err := rows.Scan(&r.ProjectID, &r.UserID, &r.Role, &r.JoinedAt, &r.DisplayName, &r.Handle, &r.AvatarURL); err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func (s *Service) GetProject(ctx context.Context, req *connect.Request[chatv1.GetProjectRequest]) (*connect.Response[chatv1.ProjectView], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	if req.Msg.ProjectId == "" {
		return nil, invalidArg("invalid_id", "project_id is required")
	}
	row, err := loadProjectAccessRead(ctx, s.st.DB(), p.UserID, req.Msg.ProjectId)
	if err != nil {
		return nil, err
	}
	sections, err := s.loadSections(ctx, s.st.DB(), row.ID)
	if err != nil {
		return nil, storageErr(err)
	}
	labels, err := s.loadLabels(ctx, s.st.DB(), row.ID)
	if err != nil {
		return nil, storageErr(err)
	}
	members, err := s.loadMembers(ctx, s.st.DB(), row.ID)
	if err != nil {
		return nil, storageErr(err)
	}
	var unread int
	if err := s.st.DB().QueryRow(ctx, `
		SELECT count(*) FROM notifications WHERE user_id = $1 AND project_id = $2 AND read_at IS NULL`,
		p.UserID, row.ID).Scan(&unread); err != nil {
		return nil, storageErr(err)
	}
	view := &chatv1.ProjectView{
		Project:                 s.projectProto(row),
		CallerPermissions:       row.Perms,
		ActivitySeq:             row.ActivitySeq,
		UnreadNotificationCount: uint32(unread),
	}
	for _, sec := range sections {
		view.Sections = append(view.Sections, sec.proto())
	}
	for _, lbl := range labels {
		view.Labels = append(view.Labels, lbl.proto())
	}
	for _, mem := range members {
		view.Members = append(view.Members, mem.proto())
	}
	return connect.NewResponse(view), nil
}

func encodeProjectCursor(updatedAt time.Time, id string) string {
	return base64.RawURLEncoding.EncodeToString([]byte("p:" + strconv.FormatInt(updatedAt.UnixNano(), 10) + ":" + id))
}

func decodeProjectCursor(raw string) (time.Time, string, error) {
	if raw == "" {
		return time.Time{}, "", nil
	}
	b, err := base64.RawURLEncoding.DecodeString(raw)
	if err != nil {
		return time.Time{}, "", errors.New("bad cursor")
	}
	parts := strings.SplitN(string(b), ":", 3)
	if len(parts) != 3 || parts[0] != "p" {
		return time.Time{}, "", errors.New("bad cursor")
	}
	ns, err := strconv.ParseInt(parts[1], 10, 64)
	if err != nil || parts[2] == "" {
		return time.Time{}, "", errors.New("bad cursor")
	}
	return time.Unix(0, ns).UTC(), parts[2], nil
}

func (s *Service) ListProjects(ctx context.Context, req *connect.Request[chatv1.ListProjectsRequest]) (*connect.Response[chatv1.ListProjectsResponse], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	m := req.Msg
	limit := int(m.Limit)
	if limit == 0 {
		limit = 25
	}
	if limit < 0 || limit > 100 {
		return nil, limitError(connect.CodeInvalidArgument, "invalid_limit", "invalid limit", 100)
	}
	cursorTime, cursorID, err := decodeProjectCursor(m.Cursor)
	if err != nil {
		return nil, invalidArg("invalid_cursor", "invalid cursor")
	}
	wsID := m.WorkspaceId
	if wsID == "" {
		if err := s.st.DB().QueryRow(ctx, `SELECT workspace_id FROM user_workspaces WHERE user_id = $1`, p.UserID).Scan(&wsID); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return connect.NewResponse(&chatv1.ListProjectsResponse{}), nil
			}
			return nil, storageErr(err)
		}
	}
	var wsRole string
	if err := s.st.DB().QueryRow(ctx, `SELECT role FROM workspace_members WHERE workspace_id = $1 AND user_id = $2`, wsID, p.UserID).Scan(&wsRole); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return connect.NewResponse(&chatv1.ListProjectsResponse{}), nil
		}
		return nil, storageErr(err)
	}
	args := []any{p.UserID, wsID}
	where := `p.deleted_at IS NULL AND p.workspace_id = $2`
	if !m.IncludeArchived {
		where += ` AND p.status = 1`
	}
	where += ` AND (p.visibility = 1 OR pm.user_id IS NOT NULL OR wm.role IN ('owner', 'admin'))`
	if !cursorTime.IsZero() {
		args = append(args, cursorTime, cursorID)
		where += ` AND (p.updated_at, p.id) < ($3, $4)`
	}
	args = append(args, limit+1)
	rows, err := s.st.DB().Query(ctx, `
		SELECT `+projectSelectColumns+`
		FROM projects p
		JOIN workspace_members wm ON wm.workspace_id = p.workspace_id AND wm.user_id = $1
		LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = $1
		WHERE `+where+`
		ORDER BY p.updated_at DESC, p.id DESC
		LIMIT $`+strconv.Itoa(len(args)), args...)
	if err != nil {
		return nil, storageErr(err)
	}
	defer rows.Close()
	list := []projectRow{}
	for rows.Next() {
		r, err := scanProjectRow(rows)
		if err != nil {
			return nil, storageErr(err)
		}
		list = append(list, r)
	}
	if err := rows.Err(); err != nil {
		return nil, storageErr(err)
	}
	out := &chatv1.ListProjectsResponse{}
	if len(list) > limit {
		list = list[:limit]
		last := list[len(list)-1]
		out.NextCursor = encodeProjectCursor(last.UpdatedAt, last.ID)
	}
	for _, r := range list {
		out.Projects = append(out.Projects, s.projectProto(r))
	}
	return connect.NewResponse(out), nil
}

func scanIDs(rows pgx.Rows) ([]string, error) {
	defer rows.Close()
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}
