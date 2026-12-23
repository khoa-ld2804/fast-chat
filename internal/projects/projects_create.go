package projects

// projects_create.go owns the CreateProject RPC: workspace/lead validation,
// project/member/default-section provisioning, and creation event emission.

import (
	"context"
	"errors"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/httpx"
)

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
