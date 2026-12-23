package projects

// sections_update.go owns section mutation RPCs: UpdateSection field/kind changes,
// MoveSection rank placement, and DeleteSection task migration/cleanup.

import (
	"context"
	"errors"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/httpx"
)

func (s *Service) UpdateSection(ctx context.Context, req *connect.Request[chatv1.UpdateSectionRequest]) (*connect.Response[chatv1.ProjectSection], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	m := req.Msg
	resp, eff, err := runIdempotent(ctx, s, p.UserID, "UpdateSection", m.ClientRequestId, m, func(tx pgx.Tx, eff *effects) (*chatv1.ProjectSection, error) {
		project, sec, err := s.loadSectionAccess(ctx, tx, p.UserID, m.SectionId, true)
		if err != nil {
			return nil, err
		}
		if err := requirePerm(project, permManage); err != nil {
			return nil, err
		}
		if err := requireActive(project); err != nil {
			return nil, err
		}
		if err := checkVersion(sec.Version, m.BaseVersion); err != nil {
			return nil, err
		}
		name, kind := sec.Name, sec.Kind
		if m.Name != nil {
			v, ok := validSectionName(*m.Name)
			if !ok {
				return nil, invalidArg("invalid_section_name", "invalid section name")
			}
			name = v
		}
		kindChanged := false
		if m.Kind != nil {
			if !validSectionKind(*m.Kind) {
				return nil, invalidArg("invalid_section_kind", "invalid section kind")
			}
			if int16(*m.Kind) != sec.Kind {
				kindChanged = true
				kind = int16(*m.Kind)
				var sameKind int
				if err := tx.QueryRow(ctx, `SELECT count(*) FROM project_sections WHERE project_id = $1 AND kind = $2`, project.ID, sec.Kind).Scan(&sameKind); err != nil {
					return nil, storageErr(err)
				}
				if sameKind <= 1 {
					if sec.Kind == sectionDone {
						return nil, httpx.Error(connect.CodeFailedPrecondition, "last_done_section", "at least one DONE section is required")
					}
					return nil, httpx.Error(connect.CodeFailedPrecondition, "last_section_required", "at least one section of each kind is required")
				}
			}
		}
		if name != sec.Name {
			var exists int
			err := tx.QueryRow(ctx, `SELECT 1 FROM project_sections WHERE project_id = $1 AND lower(name) = lower($2) AND id <> $3`, project.ID, name, sec.ID).Scan(&exists)
			if err == nil {
				return nil, httpx.Error(connect.CodeAlreadyExists, "section_name_exists", "section name already exists")
			} else if !errors.Is(err, pgx.ErrNoRows) {
				return nil, storageErr(err)
			}
		}
		now := s.now()
		if _, err := tx.Exec(ctx, `
			UPDATE project_sections SET name = $2, kind = $3, version = version + 1, updated_at = $4 WHERE id = $1`,
			sec.ID, name, kind, now); err != nil {
			if isUniqueViolation(err) {
				return nil, httpx.Error(connect.CodeAlreadyExists, "section_name_exists", "section name already exists")
			}
			return nil, storageErr(err)
		}
		if kindChanged {
			if kind == sectionDone {
				if _, err := tx.Exec(ctx, `UPDATE project_tasks SET completed_at = $2 WHERE section_id = $1 AND deleted_at IS NULL AND completed_at IS NULL`, sec.ID, now); err != nil {
					return nil, storageErr(err)
				}
			} else {
				if _, err := tx.Exec(ctx, `UPDATE project_tasks SET completed_at = NULL WHERE section_id = $1 AND deleted_at IS NULL AND completed_at IS NOT NULL`, sec.ID); err != nil {
					return nil, storageErr(err)
				}
			}
		}
		updated, err := s.loadSectionRaw(ctx, tx, sec.ID)
		if err != nil {
			return nil, err
		}
		proto := updated.proto()
		if _, err := s.emitActivity(ctx, tx, eff, activityInput{
			ProjectID: project.ID, ActorID: p.UserID,
			EventType: chatv1.ProjectEventType_PROJECT_EVENT_TYPE_SECTION_UPDATED,
			Event:     &chatv1.ProjectEvent{Payload: &chatv1.ProjectEvent_Section{Section: proto}},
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

func (s *Service) MoveSection(ctx context.Context, req *connect.Request[chatv1.MoveSectionRequest]) (*connect.Response[chatv1.ProjectSection], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	m := req.Msg
	resp, eff, err := runIdempotent(ctx, s, p.UserID, "MoveSection", m.ClientRequestId, m, func(tx pgx.Tx, eff *effects) (*chatv1.ProjectSection, error) {
		project, sec, err := s.loadSectionAccess(ctx, tx, p.UserID, m.SectionId, true)
		if err != nil {
			return nil, err
		}
		if err := requirePerm(project, permManage); err != nil {
			return nil, err
		}
		if err := requireActive(project); err != nil {
			return nil, err
		}
		if err := checkVersion(sec.Version, m.BaseVersion); err != nil {
			return nil, err
		}
		if m.AfterSectionId == sec.ID {
			return nil, invalidArg("invalid_target_section", "after_section_id cannot be the moved section")
		}
		now := s.now()
		rank, err := s.sectionRankAfter(ctx, tx, project.ID, m.AfterSectionId, false, now)
		if errors.Is(err, errAnchorMissing) {
			return nil, abortConflict()
		}
		if errors.Is(err, errRebalance) {
			ranks, rerr := s.rebalanceSectionRanks(ctx, tx, project.ID, now)
			if rerr != nil {
				return nil, storageErr(rerr)
			}
			if r, ok := ranks[sec.ID]; ok {
				sec.Rank = r
			}
			rank, err = s.sectionRankAfter(ctx, tx, project.ID, m.AfterSectionId, false, now)
			if errors.Is(err, errAnchorMissing) {
				return nil, abortConflict()
			}
			if errors.Is(err, errRebalance) {
				return nil, abortConflict()
			}
		}
		if err != nil {
			return nil, storageErr(err)
		}
		if _, err := tx.Exec(ctx, `
			UPDATE project_sections SET rank = $2, version = version + 1, updated_at = $3 WHERE id = $1`,
			sec.ID, rank, now); err != nil {
			return nil, storageErr(err)
		}
		updated, err := s.loadSectionRaw(ctx, tx, sec.ID)
		if err != nil {
			return nil, err
		}
		proto := updated.proto()
		if _, err := s.emitActivity(ctx, tx, eff, activityInput{
			ProjectID: project.ID, ActorID: p.UserID,
			EventType: chatv1.ProjectEventType_PROJECT_EVENT_TYPE_SECTION_UPDATED,
			Event:     &chatv1.ProjectEvent{Payload: &chatv1.ProjectEvent_Section{Section: proto}},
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

func (s *Service) DeleteSection(ctx context.Context, req *connect.Request[chatv1.DeleteSectionRequest]) (*connect.Response[chatv1.DeleteSectionResponse], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	m := req.Msg
	resp, eff, err := runIdempotent(ctx, s, p.UserID, "DeleteSection", m.ClientRequestId, m, func(tx pgx.Tx, eff *effects) (*chatv1.DeleteSectionResponse, error) {
		project, sec, err := s.loadSectionAccess(ctx, tx, p.UserID, m.SectionId, true)
		if err != nil {
			return nil, err
		}
		if err := requirePerm(project, permManage); err != nil {
			return nil, err
		}
		if err := requireActive(project); err != nil {
			return nil, err
		}
		if err := checkVersion(sec.Version, m.BaseVersion); err != nil {
			return nil, err
		}
		var sameKind int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM project_sections WHERE project_id = $1 AND kind = $2`, project.ID, sec.Kind).Scan(&sameKind); err != nil {
			return nil, storageErr(err)
		}
		if sameKind <= 1 {
			if sec.Kind == sectionDone {
				return nil, httpx.Error(connect.CodeFailedPrecondition, "last_done_section", "at least one DONE section is required")
			}
			return nil, httpx.Error(connect.CodeFailedPrecondition, "last_section_required", "at least one section of each kind is required")
		}
		var taskCount int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM project_tasks WHERE section_id = $1 AND deleted_at IS NULL`, sec.ID).Scan(&taskCount); err != nil {
			return nil, storageErr(err)
		}
		if taskCount > 0 {
			if m.TargetSectionId == "" {
				return nil, httpx.Error(connect.CodeFailedPrecondition, "section_not_empty", "target_section_id is required for a non-empty section")
			}
			if m.TargetSectionId == sec.ID {
				return nil, invalidArg("invalid_target_section", "target_section_id must differ from section_id")
			}
			var targetKind int16
			var targetExists int
			err := tx.QueryRow(ctx, `SELECT kind, 1 FROM project_sections WHERE id = $1 AND project_id = $2`, m.TargetSectionId, project.ID).Scan(&targetKind, &targetExists)
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, invalidArg("invalid_target_section", "target section not found")
			} else if err != nil {
				return nil, storageErr(err)
			}
			now := s.now()
			var lastRank *string
			if err := tx.QueryRow(ctx, `SELECT rank FROM project_tasks WHERE section_id = $1 AND deleted_at IS NULL ORDER BY rank COLLATE "C" DESC LIMIT 1`, m.TargetSectionId).Scan(&lastRank); err != nil && !errors.Is(err, pgx.ErrNoRows) {
				return nil, storageErr(err)
			}
			prev := int64(0)
			if lastRank != nil {
				prev = mustDecode(*lastRank)
			}
			rows, err := tx.Query(ctx, `SELECT id FROM project_tasks WHERE section_id = $1 AND deleted_at IS NULL ORDER BY rank COLLATE "C", id`, sec.ID)
			if err != nil {
				return nil, storageErr(err)
			}
			ids, err := scanIDs(rows)
			if err != nil {
				return nil, storageErr(err)
			}
			for _, tid := range ids {
				prev += rankSpacing
				if targetKind == sectionDone {
					if _, err := tx.Exec(ctx, `
						UPDATE project_tasks SET section_id = $2, rank = $3, completed_at = COALESCE(completed_at, $4),
						 version = version + 1, updated_at = $4 WHERE id = $1`, tid, m.TargetSectionId, encodeRank(prev), now); err != nil {
						return nil, storageErr(err)
					}
				} else {
					if _, err := tx.Exec(ctx, `
						UPDATE project_tasks SET section_id = $2, rank = $3, completed_at = NULL,
						 version = version + 1, updated_at = $4 WHERE id = $1`, tid, m.TargetSectionId, encodeRank(prev), now); err != nil {
						return nil, storageErr(err)
					}
				}
			}
		}
		now := s.now()
		if _, err := tx.Exec(ctx, `DELETE FROM project_sections WHERE id = $1`, sec.ID); err != nil {
			return nil, storageErr(err)
		}
		del := &chatv1.SectionDeleted{Id: sec.ID, ProjectId: project.ID, Version: sec.Version + 1, TargetSectionId: m.TargetSectionId}
		if _, err := s.emitActivity(ctx, tx, eff, activityInput{
			ProjectID: project.ID, ActorID: p.UserID,
			EventType: chatv1.ProjectEventType_PROJECT_EVENT_TYPE_SECTION_DELETED,
			Event:     &chatv1.ProjectEvent{Payload: &chatv1.ProjectEvent_SectionDeleted{SectionDeleted: del}},
		}, now); err != nil {
			return nil, storageErr(err)
		}
		return &chatv1.DeleteSectionResponse{}, nil
	})
	if err != nil {
		return nil, err
	}
	s.dispatch(ctx, eff)
	return connect.NewResponse(resp), nil
}
