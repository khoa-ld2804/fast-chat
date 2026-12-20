package projects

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
	"example.com/chat/internal/httpx"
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

func (s *Service) CreateProject(ctx context.Context, req *connect.Request[chatv1.CreateProjectRequest]) (*connect.Response[chatv1.Project], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	m := req.Msg
	resp, eff, err := runIdempotent(ctx, s, p.UserID, "CreateProject", m.ClientRequestId, m, func(tx pgx.Tx, eff *effects) (*chatv1.Project, error) {
		name, ok := validProjectName(m.Name)
		if !ok {
			return nil, limitError(connect.CodeInvalidArgument, "invalid_project_name", "invalid project name", maxProjectNameRunes)
		}
		desc, ok := validDescription(m.DescriptionMarkdown)
		if !ok {
			return nil, limitError(connect.CodeInvalidArgument, "invalid_description", "invalid project description", maxProjectDescBytes)
		}
		vis := m.Visibility
		if vis == chatv1.ProjectVisibility_PROJECT_VISIBILITY_UNSPECIFIED {
			vis = chatv1.ProjectVisibility_PROJECT_VISIBILITY_WORKSPACE
		}
		if !validVisibility(vis) {
			return nil, invalidArg("invalid_visibility", "invalid project visibility")
		}
		wsID := m.WorkspaceId
		if wsID == "" {
			if err := tx.QueryRow(ctx, `SELECT workspace_id FROM user_workspaces WHERE user_id = $1`, p.UserID).Scan(&wsID); err != nil {
				if errors.Is(err, pgx.ErrNoRows) {
					return nil, notFound("workspace_not_found")
				}
				return nil, storageErr(err)
			}
		}
		var wsRole string
		if err := tx.QueryRow(ctx, `SELECT role FROM workspace_members WHERE workspace_id = $1 AND user_id = $2`, wsID, p.UserID).Scan(&wsRole); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, notFound("workspace_not_found")
			}
			return nil, storageErr(err)
		}
		var count int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM projects WHERE workspace_id = $1 AND deleted_at IS NULL`, wsID).Scan(&count); err != nil {
			return nil, storageErr(err)
		}
		if count >= 200 {
			return nil, httpx.Error(connect.CodeResourceExhausted, "project_limit_reached", "project limit reached")
		}
		var key string
		if m.Key != "" {
			k, ok := validProjectKey(m.Key)
			if !ok {
				return nil, invalidArg("invalid_project_key", "invalid project key")
			}
			key = k
			var exists int
			if err := tx.QueryRow(ctx, `SELECT 1 FROM projects WHERE workspace_id = $1 AND lower(key) = lower($2) AND deleted_at IS NULL`, wsID, key).Scan(&exists); err == nil {
				return nil, httpx.Error(connect.CodeAlreadyExists, "project_key_exists", "project key already exists")
			} else if !errors.Is(err, pgx.ErrNoRows) {
				return nil, storageErr(err)
			}
		} else {
			base := deriveProjectKey(name)
			key = base
			for i := 1; i < 100; i++ {
				var exists int
				err := tx.QueryRow(ctx, `SELECT 1 FROM projects WHERE workspace_id = $1 AND lower(key) = lower($2) AND deleted_at IS NULL`, wsID, key).Scan(&exists)
				if errors.Is(err, pgx.ErrNoRows) {
					break
				}
				if err != nil {
					return nil, storageErr(err)
				}
				key = disambiguateKey(base, i)
				if i == 99 {
					return nil, httpx.Error(connect.CodeAlreadyExists, "project_key_exists", "could not allocate project key")
				}
			}
		}
		now := s.now()
		projectID := "prj_" + newUUIDv7()
		if _, err := tx.Exec(ctx, `
			INSERT INTO projects (id, workspace_id, key, name, description_markdown, visibility, lead_id, status, created_by, created_at, updated_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7, 1, $7, $8, $8)`,
			projectID, wsID, key, name, desc, int16(vis), p.UserID, now); err != nil {
			if isUniqueViolation(err) {
				return nil, httpx.Error(connect.CodeAlreadyExists, "project_key_exists", "project key already exists")
			}
			return nil, storageErr(err)
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO project_members (project_id, user_id, role, joined_at) VALUES ($1, $2, 3, $3)`,
			projectID, p.UserID, now); err != nil {
			return nil, storageErr(err)
		}
		for _, sec := range defaultSections(projectID, now) {
			if _, err := tx.Exec(ctx, `
				INSERT INTO project_sections (id, project_id, name, kind, rank, version, created_at, updated_at)
				VALUES ($1, $2, $3, $4, $5, 1, $6, $6)`,
				sec.ID, projectID, sec.Name, sec.Kind, sec.Rank, now); err != nil {
				return nil, storageErr(err)
			}
		}
		row, err := scanProjectRow(tx.QueryRow(ctx, `
			SELECT `+projectSelectColumns+`
			FROM projects p
			JOIN workspace_members wm ON wm.workspace_id = p.workspace_id AND wm.user_id = $2
			LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = $2
			WHERE p.id = $1`, projectID, p.UserID))
		if err != nil {
			return nil, storageErr(err)
		}
		return s.projectProto(row), nil
	})
	if err != nil {
		return nil, err
	}
	s.dispatch(ctx, eff)
	return connect.NewResponse(resp), nil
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

// bumpProject increments project version, reloads it as actor and emits a
// PROJECT_UPDATED event.
func (s *Service) bumpProjectEvent(ctx context.Context, tx pgx.Tx, eff *effects, actorID, projectID string, extra func(tx pgx.Tx) error, now time.Time) error {
	if extra != nil {
		if err := extra(tx); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(ctx, `UPDATE projects SET version = version + 1, updated_at = $2 WHERE id = $1`, projectID, now); err != nil {
		return err
	}
	row, err := scanProjectRow(tx.QueryRow(ctx, `
		SELECT `+projectSelectColumns+`
		FROM projects p
		JOIN workspace_members wm ON wm.workspace_id = p.workspace_id AND wm.user_id = $2
		LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = $2
		WHERE p.id = $1`, projectID, actorID))
	if err != nil {
		return err
	}
	snap := s.projectProto(row)
	snap.CallerPermissions = 0
	_, err = s.emitActivity(ctx, tx, eff, activityInput{
		ProjectID: projectID, ActorID: actorID, EventType: chatv1.ProjectEventType_PROJECT_EVENT_TYPE_PROJECT_UPDATED,
		Event: &chatv1.ProjectEvent{Payload: &chatv1.ProjectEvent_Project{Project: snap}},
	}, now)
	return err
}

func (s *Service) publishAccessChange(eff *effects, userID, projectID, workspaceID string, access chatv1.ProjectAccessValue, reason chatv1.ProjectAccessReason) {
	eff.userEvents[userID] = &chatv1.UserEvent{
		Version:  1,
		Type:     chatv1.UserEventType_USER_EVENT_TYPE_PROJECT_ACCESS_CHANGED,
		SentAtMs: time.Now().UnixMilli(),
		Payload: &chatv1.UserEvent_ProjectAccessChanged{ProjectAccessChanged: &chatv1.ProjectAccessChanged{
			ProjectId: projectID, WorkspaceId: workspaceID, Access: access, Reason: reason,
		}},
	}
}

func (s *Service) UpdateProject(ctx context.Context, req *connect.Request[chatv1.UpdateProjectRequest]) (*connect.Response[chatv1.Project], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	m := req.Msg
	resp, eff, err := runIdempotent(ctx, s, p.UserID, "UpdateProject", m.ClientRequestId, m, func(tx pgx.Tx, eff *effects) (*chatv1.Project, error) {
		row, err := loadProjectAccess(ctx, tx, p.UserID, m.ProjectId, true)
		if err != nil {
			return nil, err
		}
		if err := requirePerm(row, permManage); err != nil {
			return nil, err
		}
		if err := requireActive(row); err != nil {
			return nil, err
		}
		if err := checkVersion(row.Version, m.BaseVersion); err != nil {
			return nil, err
		}
		now := s.now()
		name, desc, vis, leadID := row.Name, row.Description, row.Visibility, row.LeadID
		if m.Name != nil {
			v, ok := validProjectName(*m.Name)
			if !ok {
				return nil, limitError(connect.CodeInvalidArgument, "invalid_project_name", "invalid project name", maxProjectNameRunes)
			}
			name = v
		}
		if m.DescriptionMarkdown != nil {
			v, ok := validDescription(*m.DescriptionMarkdown)
			if !ok {
				return nil, limitError(connect.CodeInvalidArgument, "invalid_description", "invalid project description", maxProjectDescBytes)
			}
			desc = v
		}
		if m.Visibility != nil {
			if !validVisibility(*m.Visibility) {
				return nil, invalidArg("invalid_visibility", "invalid project visibility")
			}
			if row.Perms&permDelete == 0 {
				return nil, permissionDenied()
			}
			vis = int16(*m.Visibility)
		}
		if m.LeadId != nil && *m.LeadId != "" {
			leadID = *m.LeadId
			var one int
			err := tx.QueryRow(ctx, `
				SELECT 1 FROM workspace_members WHERE workspace_id = $1 AND user_id = $2`, row.WorkspaceID, leadID).Scan(&one)
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, invalidArg("invalid_lead", "lead must be a workspace member")
			} else if err != nil {
				return nil, storageErr(err)
			}
			if _, err := tx.Exec(ctx, `
				INSERT INTO project_members (project_id, user_id, role, joined_at) VALUES ($1, $2, 3, $3)
				ON CONFLICT (project_id, user_id) DO UPDATE SET role = 3`, row.ID, leadID, now); err != nil {
				return nil, storageErr(err)
			}
		}
		if _, err := tx.Exec(ctx, `
			UPDATE projects SET name = $2, description_markdown = $3, visibility = $4, lead_id = $5, updated_at = $6
			WHERE id = $1`, row.ID, name, desc, vis, leadID, now); err != nil {
			return nil, storageErr(err)
		}
		if vis != row.Visibility {
			if err := s.audit(ctx, tx, row, p.UserID, "visibility_change", "project", row.ID, now); err != nil {
				return nil, storageErr(err)
			}
			if err := s.notifyVisibilityChange(ctx, tx, eff, row, vis, now); err != nil {
				return nil, storageErr(err)
			}
		}
		if err := s.bumpProjectEvent(ctx, tx, eff, p.UserID, row.ID, nil, now); err != nil {
			return nil, storageErr(err)
		}
		updated, err := loadProjectAccess(ctx, tx, p.UserID, row.ID, false)
		if err != nil {
			return nil, err
		}
		return s.projectProto(updated), nil
	})
	if err != nil {
		return nil, err
	}
	s.dispatch(ctx, eff)
	return connect.NewResponse(resp), nil
}

func (s *Service) notifyVisibilityChange(ctx context.Context, tx pgx.Tx, eff *effects, row projectRow, newVis int16, now time.Time) error {
	if newVis == visibilityPrivate {
		// Non-member workspace users (except owner/admin) lose access.
		rows, err := tx.Query(ctx, `
			SELECT wm.user_id FROM workspace_members wm
			WHERE wm.workspace_id = $1 AND wm.role = 'member'
			  AND NOT EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id = $2 AND pm.user_id = wm.user_id)`, row.WorkspaceID, row.ID)
		if err != nil {
			return err
		}
		ids, err := scanIDs(rows)
		if err != nil {
			return err
		}
		for _, uid := range ids {
			if uid != row.LeadID {
				s.publishAccessChange(eff, uid, row.ID, row.WorkspaceID, chatv1.ProjectAccessValue_PROJECT_ACCESS_VALUE_REVOKED, chatv1.ProjectAccessReason_PROJECT_ACCESS_REASON_VISIBILITY)
				if err := s.notify(ctx, tx, eff, row, "", chatv1.NotificationKind_NOTIFICATION_KIND_PROJECT_ACCESS, uid, "", "", now); err != nil {
					return err
				}
			}
		}
	} else {
		// Workspace members gain view access.
		rows, err := tx.Query(ctx, `
			SELECT wm.user_id FROM workspace_members wm
			WHERE wm.workspace_id = $1
			  AND NOT EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id = $2 AND pm.user_id = wm.user_id)`, row.WorkspaceID, row.ID)
		if err != nil {
			return err
		}
		ids, err := scanIDs(rows)
		if err != nil {
			return err
		}
		for _, uid := range ids {
			s.publishAccessChange(eff, uid, row.ID, row.WorkspaceID, chatv1.ProjectAccessValue_PROJECT_ACCESS_VALUE_GRANTED, chatv1.ProjectAccessReason_PROJECT_ACCESS_REASON_VISIBILITY)
			if err := s.notify(ctx, tx, eff, row, "", chatv1.NotificationKind_NOTIFICATION_KIND_PROJECT_ACCESS, uid, "", "", now); err != nil {
				return err
			}
		}
	}
	return nil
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

func (s *Service) setProjectArchived(ctx context.Context, req *connect.Request[chatv1.ArchiveProjectRequest], archive bool) (*connect.Response[chatv1.Project], error) {
	return s.setProjectArchivedFields(ctx, req.Msg.ProjectId, req.Msg.BaseVersion, req.Msg.ClientRequestId, archive)
}

func (s *Service) ArchiveProject(ctx context.Context, req *connect.Request[chatv1.ArchiveProjectRequest]) (*connect.Response[chatv1.Project], error) {
	return s.setProjectArchivedFields(ctx, req.Msg.ProjectId, req.Msg.BaseVersion, req.Msg.ClientRequestId, true)
}

func (s *Service) UnarchiveProject(ctx context.Context, req *connect.Request[chatv1.UnarchiveProjectRequest]) (*connect.Response[chatv1.Project], error) {
	return s.setProjectArchivedFields(ctx, req.Msg.ProjectId, req.Msg.BaseVersion, req.Msg.ClientRequestId, false)
}

func (s *Service) setProjectArchivedFields(ctx context.Context, projectID string, baseVersion int64, requestID string, archive bool) (*connect.Response[chatv1.Project], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	rpc := "ArchiveProject"
	if !archive {
		rpc = "UnarchiveProject"
	}
	msg := &chatv1.ArchiveProjectRequest{ProjectId: projectID, BaseVersion: baseVersion, ClientRequestId: requestID}
	resp, eff, err := runIdempotent(ctx, s, p.UserID, rpc, requestID, msg, func(tx pgx.Tx, eff *effects) (*chatv1.Project, error) {
		row, err := loadProjectAccess(ctx, tx, p.UserID, projectID, true)
		if err != nil {
			return nil, err
		}
		if err := requirePerm(row, permManage); err != nil {
			return nil, err
		}
		if err := checkVersion(row.Version, baseVersion); err != nil {
			return nil, err
		}
		if archive && row.Status == statusArchived {
			return nil, httpx.Error(connect.CodeFailedPrecondition, "project_archived", "project is already archived")
		}
		if !archive && row.Status == statusActive {
			return nil, httpx.Error(connect.CodeFailedPrecondition, "project_not_archived", "project is not archived")
		}
		now := s.now()
		if archive {
			_, err = tx.Exec(ctx, `UPDATE projects SET status = 2, archived_at = $2, updated_at = $2 WHERE id = $1`, row.ID, now)
		} else {
			_, err = tx.Exec(ctx, `UPDATE projects SET status = 1, archived_at = NULL, updated_at = $2 WHERE id = $1`, row.ID, now)
		}
		if err != nil {
			return nil, storageErr(err)
		}
		if err := s.bumpProjectEvent(ctx, tx, eff, p.UserID, row.ID, nil, now); err != nil {
			return nil, storageErr(err)
		}
		updated, err := loadProjectAccess(ctx, tx, p.UserID, row.ID, false)
		if err != nil {
			return nil, err
		}
		return s.projectProto(updated), nil
	})
	if err != nil {
		return nil, err
	}
	s.dispatch(ctx, eff)
	return connect.NewResponse(resp), nil
}

func (s *Service) DeleteProject(ctx context.Context, req *connect.Request[chatv1.DeleteProjectRequest]) (*connect.Response[chatv1.DeleteProjectResponse], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	m := req.Msg
	resp, eff, err := runIdempotent(ctx, s, p.UserID, "DeleteProject", m.ClientRequestId, m, func(tx pgx.Tx, eff *effects) (*chatv1.DeleteProjectResponse, error) {
		row, err := loadProjectAccess(ctx, tx, p.UserID, m.ProjectId, true)
		if err != nil {
			return nil, err
		}
		if err := requirePerm(row, permDelete); err != nil {
			return nil, err
		}
		if err := checkVersion(row.Version, m.BaseVersion); err != nil {
			return nil, err
		}
		if m.ConfirmKey != row.Key {
			return nil, invalidArg("invalid_confirm_key", "confirm_key must match project key")
		}
		now := s.now()
		if _, err := tx.Exec(ctx, `UPDATE projects SET deleted_at = $2, updated_at = $2 WHERE id = $1`, row.ID, now); err != nil {
			return nil, storageErr(err)
		}
		if _, err := tx.Exec(ctx, `UPDATE search_tasks SET deleted_at = $2 WHERE project_id = $1 AND deleted_at IS NULL`, row.ID, now); err != nil {
			return nil, storageErr(err)
		}
		if err := s.audit(ctx, tx, row, p.UserID, "project_delete", "project", row.ID, now); err != nil {
			return nil, storageErr(err)
		}
		if _, err := tx.Exec(ctx, `UPDATE projects SET version = version + 1 WHERE id = $1`, row.ID); err != nil {
			return nil, storageErr(err)
		}
		row.Version++
		row.DeletedAt = &now
		snap := s.projectProto(row)
		snap.CallerPermissions = 0
		if _, err := s.emitActivity(ctx, tx, eff, activityInput{
			ProjectID: row.ID, ActorID: p.UserID, EventType: chatv1.ProjectEventType_PROJECT_EVENT_TYPE_PROJECT_DELETED,
			Event: &chatv1.ProjectEvent{Payload: &chatv1.ProjectEvent_Project{Project: snap}},
		}, now); err != nil {
			return nil, storageErr(err)
		}
		members, err := s.loadMembers(ctx, tx, row.ID)
		if err != nil {
			return nil, storageErr(err)
		}
		for _, mem := range members {
			if mem.UserID != p.UserID {
				s.publishAccessChange(eff, mem.UserID, row.ID, row.WorkspaceID, chatv1.ProjectAccessValue_PROJECT_ACCESS_VALUE_REVOKED, chatv1.ProjectAccessReason_PROJECT_ACCESS_REASON_PROJECT_DELETED)
				if err := s.notify(ctx, tx, eff, row, p.UserID, chatv1.NotificationKind_NOTIFICATION_KIND_PROJECT_ACCESS, mem.UserID, "", "", now); err != nil {
					return nil, storageErr(err)
				}
			}
		}
		return &chatv1.DeleteProjectResponse{}, nil
	})
	if err != nil {
		return nil, err
	}
	s.dispatch(ctx, eff)
	return connect.NewResponse(resp), nil
}
