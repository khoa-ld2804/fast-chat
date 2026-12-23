package projects

// labels.go owns project label RPCs: label access loading and CreateLabel,
// UpdateLabel, and DeleteLabel.

import (
	"context"
	"errors"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/httpx"
)

func (s *Service) loadLabelAccess(ctx context.Context, tx pgx.Tx, userID, labelID string) (projectRow, labelRow, error) {
	var projectID string
	err := tx.QueryRow(ctx, `SELECT project_id FROM project_labels WHERE id = $1`, labelID).Scan(&projectID)
	if errors.Is(err, pgx.ErrNoRows) {
		return projectRow{}, labelRow{}, notFound("label_not_found")
	}
	if err != nil {
		return projectRow{}, labelRow{}, storageErr(err)
	}
	project, err := loadProjectAccess(ctx, tx, userID, projectID, true)
	if err != nil {
		return projectRow{}, labelRow{}, err
	}
	lbl, err := scanLabel(tx.QueryRow(ctx, `SELECT `+labelColumns+` FROM project_labels WHERE id = $1`, labelID))
	if errors.Is(err, pgx.ErrNoRows) {
		return projectRow{}, labelRow{}, notFound("label_not_found")
	}
	if err != nil {
		return projectRow{}, labelRow{}, storageErr(err)
	}
	return project, lbl, nil
}

func (s *Service) CreateLabel(ctx context.Context, req *connect.Request[chatv1.CreateLabelRequest]) (*connect.Response[chatv1.Label], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	m := req.Msg
	resp, eff, err := runIdempotent(ctx, s, p.UserID, "CreateLabel", m.ClientRequestId, m, func(tx pgx.Tx, eff *effects) (*chatv1.Label, error) {
		project, err := loadProjectAccess(ctx, tx, p.UserID, m.ProjectId, true)
		if err != nil {
			return nil, err
		}
		if err := requirePerm(project, permManage); err != nil {
			return nil, err
		}
		if err := requireActive(project); err != nil {
			return nil, err
		}
		name, ok := validLabelName(m.Name)
		if !ok {
			return nil, invalidArg("invalid_label_name", "invalid label name")
		}
		if !validTone(m.Tone) {
			return nil, invalidArg("invalid_label_tone", "invalid label tone")
		}
		var count int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM project_labels WHERE project_id = $1`, project.ID).Scan(&count); err != nil {
			return nil, storageErr(err)
		}
		if count >= 50 {
			return nil, httpx.Error(connect.CodeResourceExhausted, "label_limit_reached", "label limit reached")
		}
		var exists int
		err = tx.QueryRow(ctx, `SELECT 1 FROM project_labels WHERE project_id = $1 AND lower(name) = lower($2)`, project.ID, name).Scan(&exists)
		if err == nil {
			return nil, httpx.Error(connect.CodeAlreadyExists, "label_name_exists", "label name already exists")
		} else if !errors.Is(err, pgx.ErrNoRows) {
			return nil, storageErr(err)
		}
		now := s.now()
		lbl := labelRow{ID: "lbl_" + newUUIDv7(), ProjectID: project.ID, Name: name, Tone: int16(m.Tone), Version: 1, CreatedAt: now, UpdatedAt: now}
		if _, err := tx.Exec(ctx, `
			INSERT INTO project_labels (id, project_id, name, tone, version, created_at, updated_at)
			VALUES ($1, $2, $3, $4, 1, $5, $5)`, lbl.ID, lbl.ProjectID, lbl.Name, lbl.Tone, now); err != nil {
			if isUniqueViolation(err) {
				return nil, httpx.Error(connect.CodeAlreadyExists, "label_name_exists", "label name already exists")
			}
			return nil, storageErr(err)
		}
		proto := lbl.proto()
		if _, err := s.emitActivity(ctx, tx, eff, activityInput{
			ProjectID: project.ID, ActorID: p.UserID,
			EventType: chatv1.ProjectEventType_PROJECT_EVENT_TYPE_LABEL_CREATED,
			Event:     &chatv1.ProjectEvent{Payload: &chatv1.ProjectEvent_Label{Label: proto}},
		}, now); err != nil {
			return nil, storageErr(err)
		}
		return proto, nil
	})
	if err != nil {
		return nil, err
	}
	s.dispatch(ctx, eff)
	return connect.NewResponse(resp), nil
}

func (s *Service) UpdateLabel(ctx context.Context, req *connect.Request[chatv1.UpdateLabelRequest]) (*connect.Response[chatv1.Label], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	m := req.Msg
	resp, eff, err := runIdempotent(ctx, s, p.UserID, "UpdateLabel", m.ClientRequestId, m, func(tx pgx.Tx, eff *effects) (*chatv1.Label, error) {
		project, lbl, err := s.loadLabelAccess(ctx, tx, p.UserID, m.LabelId)
		if err != nil {
			return nil, err
		}
		if err := requirePerm(project, permManage); err != nil {
			return nil, err
		}
		if err := requireActive(project); err != nil {
			return nil, err
		}
		if err := checkVersion(lbl.Version, m.BaseVersion); err != nil {
			return nil, err
		}
		name, tone := lbl.Name, lbl.Tone
		if m.Name != nil {
			v, ok := validLabelName(*m.Name)
			if !ok {
				return nil, invalidArg("invalid_label_name", "invalid label name")
			}
			name = v
		}
		if m.Tone != nil {
			if !validTone(*m.Tone) {
				return nil, invalidArg("invalid_label_tone", "invalid label tone")
			}
			tone = int16(*m.Tone)
		}
		if name != lbl.Name {
			var exists int
			err := tx.QueryRow(ctx, `SELECT 1 FROM project_labels WHERE project_id = $1 AND lower(name) = lower($2) AND id <> $3`, project.ID, name, lbl.ID).Scan(&exists)
			if err == nil {
				return nil, httpx.Error(connect.CodeAlreadyExists, "label_name_exists", "label name already exists")
			} else if !errors.Is(err, pgx.ErrNoRows) {
				return nil, storageErr(err)
			}
		}
		now := s.now()
		if _, err := tx.Exec(ctx, `
			UPDATE project_labels SET name = $2, tone = $3, version = version + 1, updated_at = $4 WHERE id = $1`,
			lbl.ID, name, tone, now); err != nil {
			if isUniqueViolation(err) {
				return nil, httpx.Error(connect.CodeAlreadyExists, "label_name_exists", "label name already exists")
			}
			return nil, storageErr(err)
		}
		lbl.Name, lbl.Tone = name, tone
		lbl.Version++
		lbl.UpdatedAt = now
		proto := lbl.proto()
		if _, err := s.emitActivity(ctx, tx, eff, activityInput{
			ProjectID: project.ID, ActorID: p.UserID,
			EventType: chatv1.ProjectEventType_PROJECT_EVENT_TYPE_LABEL_UPDATED,
			Event:     &chatv1.ProjectEvent{Payload: &chatv1.ProjectEvent_Label{Label: proto}},
		}, now); err != nil {
			return nil, storageErr(err)
		}
		return proto, nil
	})
	if err != nil {
		return nil, err
	}
	s.dispatch(ctx, eff)
	return connect.NewResponse(resp), nil
}

func (s *Service) DeleteLabel(ctx context.Context, req *connect.Request[chatv1.DeleteLabelRequest]) (*connect.Response[chatv1.DeleteLabelResponse], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	m := req.Msg
	resp, eff, err := runIdempotent(ctx, s, p.UserID, "DeleteLabel", m.ClientRequestId, m, func(tx pgx.Tx, eff *effects) (*chatv1.DeleteLabelResponse, error) {
		project, lbl, err := s.loadLabelAccess(ctx, tx, p.UserID, m.LabelId)
		if err != nil {
			return nil, err
		}
		if err := requirePerm(project, permManage); err != nil {
			return nil, err
		}
		if err := requireActive(project); err != nil {
			return nil, err
		}
		now := s.now()
		if _, err := tx.Exec(ctx, `DELETE FROM project_labels WHERE id = $1`, lbl.ID); err != nil {
			return nil, storageErr(err)
		}
		if _, err := s.emitActivity(ctx, tx, eff, activityInput{
			ProjectID: project.ID, ActorID: p.UserID,
			EventType: chatv1.ProjectEventType_PROJECT_EVENT_TYPE_LABEL_DELETED,
			Event: &chatv1.ProjectEvent{Payload: &chatv1.ProjectEvent_LabelDeleted{LabelDeleted: &chatv1.LabelDeleted{
				Id: lbl.ID, ProjectId: project.ID, Version: lbl.Version + 1,
			}}},
		}, now); err != nil {
			return nil, storageErr(err)
		}
		return &chatv1.DeleteLabelResponse{}, nil
	})
	if err != nil {
		return nil, err
	}
	s.dispatch(ctx, eff)
	return connect.NewResponse(resp), nil
}
