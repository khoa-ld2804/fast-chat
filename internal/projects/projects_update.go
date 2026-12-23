package projects

// projects_update.go owns project update helpers and the UpdateProject RPC:
// version bump/event emission, access-change publication, visibility-change
// notifications, and project field updates.

import (
	"context"
	"errors"
	"time"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"

	chatv1 "example.com/chat/gen/go/chat/v1"
)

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
