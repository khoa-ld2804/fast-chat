package projects

// projects_lifecycle.go owns project archive/unarchive and soft-delete RPCs:
// status transitions, archiving events, member access revocation, and deletion.

import (
	"context"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/httpx"
)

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
