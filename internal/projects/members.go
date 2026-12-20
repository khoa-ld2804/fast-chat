package projects

import (
	"context"
	"errors"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/httpx"
)

func (s *Service) memberRowByUser(ctx context.Context, q interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}, projectID, userID string) (memberRow, error) {
	var r memberRow
	err := q.QueryRow(ctx, `
		SELECT pm.project_id, pm.user_id, pm.role, pm.joined_at, u.display_name, u.handle, u.avatar_url
		FROM project_members pm JOIN users u ON u.id = pm.user_id
		WHERE pm.project_id = $1 AND pm.user_id = $2`, projectID, userID).
		Scan(&r.ProjectID, &r.UserID, &r.Role, &r.JoinedAt, &r.DisplayName, &r.Handle, &r.AvatarURL)
	return r, err
}

func (s *Service) JoinProject(ctx context.Context, req *connect.Request[chatv1.JoinProjectRequest]) (*connect.Response[chatv1.ProjectMember], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	m := req.Msg
	resp, eff, err := runIdempotent(ctx, s, p.UserID, "JoinProject", m.ClientRequestId, m, func(tx pgx.Tx, eff *effects) (*chatv1.ProjectMember, error) {
		row, err := loadProjectAccess(ctx, tx, p.UserID, m.ProjectId, true)
		if err != nil {
			return nil, err
		}
		if err := requireActive(row); err != nil {
			return nil, err
		}
		if mem, err := s.memberRowByUser(ctx, tx, row.ID, p.UserID); err == nil {
			return mem.proto(), nil
		} else if !errors.Is(err, pgx.ErrNoRows) {
			return nil, storageErr(err)
		}
		if row.Visibility != visibilityWorkspace {
			return nil, notFound("project_not_found")
		}
		now := s.now()
		if _, err := tx.Exec(ctx, `
			INSERT INTO project_members (project_id, user_id, role, joined_at) VALUES ($1, $2, 2, $3)`,
			row.ID, p.UserID, now); err != nil {
			return nil, storageErr(err)
		}
		if err := s.bumpProjectEvent(ctx, tx, eff, p.UserID, row.ID, nil, now); err != nil {
			return nil, storageErr(err)
		}
		mem, err := s.memberRowByUser(ctx, tx, row.ID, p.UserID)
		if err != nil {
			return nil, storageErr(err)
		}
		return mem.proto(), nil
	})
	if err != nil {
		return nil, err
	}
	s.dispatch(ctx, eff)
	return connect.NewResponse(resp), nil
}

func (s *Service) ListProjectMembers(ctx context.Context, req *connect.Request[chatv1.ListProjectMembersRequest]) (*connect.Response[chatv1.ListProjectMembersResponse], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	if req.Msg.ProjectId == "" {
		return nil, invalidArg("invalid_id", "project_id is required")
	}
	if _, err := loadProjectAccessRead(ctx, s.st.DB(), p.UserID, req.Msg.ProjectId); err != nil {
		return nil, err
	}
	members, err := s.loadMembers(ctx, s.st.DB(), req.Msg.ProjectId)
	if err != nil {
		return nil, storageErr(err)
	}
	out := &chatv1.ListProjectMembersResponse{}
	for _, mem := range members {
		out.Members = append(out.Members, mem.proto())
	}
	return connect.NewResponse(out), nil
}

func (s *Service) countLeads(ctx context.Context, tx pgx.Tx, projectID string) (int, error) {
	var n int
	err := tx.QueryRow(ctx, `SELECT count(*) FROM project_members WHERE project_id = $1 AND role = 3`, projectID).Scan(&n)
	return n, err
}

func (s *Service) SetProjectMember(ctx context.Context, req *connect.Request[chatv1.SetProjectMemberRequest]) (*connect.Response[chatv1.ProjectMember], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	m := req.Msg
	resp, eff, err := runIdempotent(ctx, s, p.UserID, "SetProjectMember", m.ClientRequestId, m, func(tx pgx.Tx, eff *effects) (*chatv1.ProjectMember, error) {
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
		if !validRole(m.Role) {
			return nil, invalidArg("invalid_role", "invalid project role")
		}
		if m.UserId == "" {
			return nil, invalidArg("invalid_id", "user_id is required")
		}
		var one int
		err = tx.QueryRow(ctx, `SELECT 1 FROM workspace_members WHERE workspace_id = $1 AND user_id = $2`, row.WorkspaceID, m.UserId).Scan(&one)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, httpx.Error(connect.CodeFailedPrecondition, "not_workspace_member", "target is not a workspace member")
		} else if err != nil {
			return nil, storageErr(err)
		}
		now := s.now()
		newRole := int16(m.Role)
		existing, getErr := s.memberRowByUser(ctx, tx, row.ID, m.UserId)
		isNew := errors.Is(getErr, pgx.ErrNoRows)
		if getErr != nil && !isNew {
			return nil, storageErr(getErr)
		}
		if isNew {
			var count int
			if err := tx.QueryRow(ctx, `SELECT count(*) FROM project_members WHERE project_id = $1`, row.ID).Scan(&count); err != nil {
				return nil, storageErr(err)
			}
			if count >= 500 {
				return nil, httpx.Error(connect.CodeResourceExhausted, "member_limit_reached", "project member limit reached")
			}
		}
		leadID := row.LeadID
		if !isNew && existing.Role == roleLead && newRole != roleLead {
			leads, err := s.countLeads(ctx, tx, row.ID)
			if err != nil {
				return nil, storageErr(err)
			}
			if leads <= 1 {
				wsAdmin := row.WorkspaceRole == "owner" || row.WorkspaceRole == "admin"
				if !wsAdmin {
					return nil, httpx.Error(connect.CodeFailedPrecondition, "last_lead_required", "at least one LEAD must remain")
				}
				// Workspace admin acts as implicit LEAD: promote actor to keep a LEAD.
				if _, err := tx.Exec(ctx, `
					INSERT INTO project_members (project_id, user_id, role, joined_at) VALUES ($1, $2, 3, $3)
					ON CONFLICT (project_id, user_id) DO UPDATE SET role = 3`, row.ID, p.UserID, now); err != nil {
					return nil, storageErr(err)
				}
				leadID = p.UserID
			}
		}
		if isNew {
			if _, err := tx.Exec(ctx, `
				INSERT INTO project_members (project_id, user_id, role, joined_at) VALUES ($1, $2, $3, $4)`,
				row.ID, m.UserId, newRole, now); err != nil {
				return nil, storageErr(err)
			}
		} else if existing.Role != newRole {
			if _, err := tx.Exec(ctx, `
				UPDATE project_members SET role = $3 WHERE project_id = $1 AND user_id = $2`,
				row.ID, m.UserId, newRole); err != nil {
				return nil, storageErr(err)
			}
		}
		if leadID != row.LeadID {
			if _, err := tx.Exec(ctx, `UPDATE projects SET lead_id = $2 WHERE id = $1`, row.ID, leadID); err != nil {
				return nil, storageErr(err)
			}
		}
		if err := s.audit(ctx, tx, row, p.UserID, "member_role_changed", "user", m.UserId, now); err != nil {
			return nil, storageErr(err)
		}
		if isNew {
			if row.Visibility == visibilityPrivate {
				s.publishAccessChange(eff, m.UserId, row.ID, row.WorkspaceID, chatv1.ProjectAccessValue_PROJECT_ACCESS_VALUE_GRANTED, chatv1.ProjectAccessReason_PROJECT_ACCESS_REASON_MEMBERSHIP)
			}
			if err := s.notify(ctx, tx, eff, row, p.UserID, chatv1.NotificationKind_NOTIFICATION_KIND_PROJECT_ACCESS, m.UserId, "", "", now); err != nil {
				return nil, storageErr(err)
			}
		}
		if err := s.bumpProjectEvent(ctx, tx, eff, p.UserID, row.ID, nil, now); err != nil {
			return nil, storageErr(err)
		}
		mem, err := s.memberRowByUser(ctx, tx, row.ID, m.UserId)
		if err != nil {
			return nil, storageErr(err)
		}
		return mem.proto(), nil
	})
	if err != nil {
		return nil, err
	}
	s.dispatch(ctx, eff)
	return connect.NewResponse(resp), nil
}

func (s *Service) RemoveProjectMember(ctx context.Context, req *connect.Request[chatv1.RemoveProjectMemberRequest]) (*connect.Response[chatv1.RemoveProjectMemberResponse], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	m := req.Msg
	resp, eff, err := runIdempotent(ctx, s, p.UserID, "RemoveProjectMember", m.ClientRequestId, m, func(tx pgx.Tx, eff *effects) (*chatv1.RemoveProjectMemberResponse, error) {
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
		existing, err := s.memberRowByUser(ctx, tx, row.ID, m.UserId)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, notFound("member_not_found")
		} else if err != nil {
			return nil, storageErr(err)
		}
		now := s.now()
		leadID := row.LeadID
		if existing.Role == roleLead {
			leads, err := s.countLeads(ctx, tx, row.ID)
			if err != nil {
				return nil, storageErr(err)
			}
			if leads <= 1 {
				wsAdmin := row.WorkspaceRole == "owner" || row.WorkspaceRole == "admin"
				if !wsAdmin || m.UserId == p.UserID {
					return nil, httpx.Error(connect.CodeFailedPrecondition, "last_lead_required", "at least one LEAD must remain")
				}
				if _, err := tx.Exec(ctx, `
					INSERT INTO project_members (project_id, user_id, role, joined_at) VALUES ($1, $2, 3, $3)
					ON CONFLICT (project_id, user_id) DO UPDATE SET role = 3`, row.ID, p.UserID, now); err != nil {
					return nil, storageErr(err)
				}
				leadID = p.UserID
			} else if leadID == m.UserId {
				var nextLead string
				if err := tx.QueryRow(ctx, `
					SELECT user_id FROM project_members WHERE project_id = $1 AND role = 3 AND user_id <> $2
					ORDER BY joined_at, user_id LIMIT 1`, row.ID, m.UserId).Scan(&nextLead); err != nil {
					return nil, storageErr(err)
				}
				leadID = nextLead
			}
		}
		if _, err := tx.Exec(ctx, `DELETE FROM project_members WHERE project_id = $1 AND user_id = $2`, row.ID, m.UserId); err != nil {
			return nil, storageErr(err)
		}
		if leadID != row.LeadID {
			if _, err := tx.Exec(ctx, `UPDATE projects SET lead_id = $2 WHERE id = $1`, row.ID, leadID); err != nil {
				return nil, storageErr(err)
			}
		}
		if err := s.audit(ctx, tx, row, p.UserID, "member_removed", "user", m.UserId, now); err != nil {
			return nil, storageErr(err)
		}
		if row.Visibility == visibilityPrivate {
			s.publishAccessChange(eff, m.UserId, row.ID, row.WorkspaceID, chatv1.ProjectAccessValue_PROJECT_ACCESS_VALUE_REVOKED, chatv1.ProjectAccessReason_PROJECT_ACCESS_REASON_MEMBERSHIP)
			if err := s.notify(ctx, tx, eff, row, p.UserID, chatv1.NotificationKind_NOTIFICATION_KIND_PROJECT_ACCESS, m.UserId, "", "", now); err != nil {
				return nil, storageErr(err)
			}
		}
		if err := s.bumpProjectEvent(ctx, tx, eff, p.UserID, row.ID, nil, now); err != nil {
			return nil, storageErr(err)
		}
		return &chatv1.RemoveProjectMemberResponse{}, nil
	})
	if err != nil {
		return nil, err
	}
	s.dispatch(ctx, eff)
	return connect.NewResponse(resp), nil
}
