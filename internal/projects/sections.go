package projects

import (
	"context"
	"errors"
	"time"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/httpx"
)

func (s *Service) loadSectionAccess(ctx context.Context, tx pgx.Tx, userID, sectionID string, forUpdate bool) (projectRow, sectionRow, error) {
	var projectID string
	err := tx.QueryRow(ctx, `SELECT project_id FROM project_sections WHERE id = $1`, sectionID).Scan(&projectID)
	if errors.Is(err, pgx.ErrNoRows) {
		return projectRow{}, sectionRow{}, notFound("section_not_found")
	}
	if err != nil {
		return projectRow{}, sectionRow{}, storageErr(err)
	}
	project, err := loadProjectAccess(ctx, tx, userID, projectID, forUpdate)
	if err != nil {
		return projectRow{}, sectionRow{}, err
	}
	q := `SELECT ` + sectionColumns + ` FROM project_sections WHERE id = $1`
	if forUpdate {
		q += ` FOR UPDATE`
	}
	sec, err := scanSection(tx.QueryRow(ctx, q, sectionID))
	if errors.Is(err, pgx.ErrNoRows) {
		return projectRow{}, sectionRow{}, notFound("section_not_found")
	}
	if err != nil {
		return projectRow{}, sectionRow{}, storageErr(err)
	}
	return project, sec, nil
}

func (s *Service) rebalanceSectionRanks(ctx context.Context, tx pgx.Tx, projectID string, now time.Time) (map[string]string, error) {
	sections, err := s.loadSections(ctx, tx, projectID)
	if err != nil {
		return nil, err
	}
	ranks := make(map[string]string, len(sections))
	for i, sec := range sections {
		r := encodeRank(int64(i+1) * rankSpacing)
		ranks[sec.ID] = r
		if _, err := tx.Exec(ctx, `UPDATE project_sections SET rank = $2 WHERE id = $1`, sec.ID, r); err != nil {
			return nil, err
		}
	}
	return ranks, nil
}

func (s *Service) sectionRankAfter(ctx context.Context, tx pgx.Tx, projectID, anchorID string, appendMode bool, now time.Time) (string, error) {
	if anchorID == "" {
		if appendMode {
			var lastRank *string
			if err := tx.QueryRow(ctx, `SELECT rank FROM project_sections WHERE project_id = $1 ORDER BY rank COLLATE "C" DESC LIMIT 1`, projectID).Scan(&lastRank); err != nil && !errors.Is(err, pgx.ErrNoRows) {
				return "", err
			}
			if lastRank == nil {
				return encodeRank(rankSpacing), nil
			}
			r, ok := computeRank(mustDecode(*lastRank), 0)
			if ok {
				return r, nil
			}
			return "", errRebalance
		}
		// Move to front.
		var firstRank *string
		if err := tx.QueryRow(ctx, `SELECT rank FROM project_sections WHERE project_id = $1 ORDER BY rank COLLATE "C" ASC LIMIT 1`, projectID).Scan(&firstRank); err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return "", err
		}
		if firstRank == nil {
			return encodeRank(rankSpacing), nil
		}
		r, ok := computeRank(0, mustDecode(*firstRank))
		if ok {
			return r, nil
		}
		return "", errRebalance
	}
	var anchorRank string
	err := tx.QueryRow(ctx, `SELECT rank FROM project_sections WHERE id = $1 AND project_id = $2`, anchorID, projectID).Scan(&anchorRank)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", errAnchorMissing
	}
	if err != nil {
		return "", err
	}
	var nextRank *string
	err = tx.QueryRow(ctx, `SELECT rank FROM project_sections WHERE project_id = $1 AND rank COLLATE "C" > $2 COLLATE "C" ORDER BY rank COLLATE "C" ASC LIMIT 1`, projectID, anchorRank).Scan(&nextRank)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return "", err
	}
	var next int64
	if nextRank != nil {
		next = mustDecode(*nextRank)
	}
	r, ok := computeRank(mustDecode(anchorRank), next)
	if ok {
		return r, nil
	}
	return "", errRebalance
}

var (
	errRebalance     = errors.New("rebalance required")
	errAnchorMissing = errors.New("anchor missing")
)

func mustDecode(r string) int64 {
	v, _ := decodeRank(r)
	return v
}

func (s *Service) CreateSection(ctx context.Context, req *connect.Request[chatv1.CreateSectionRequest]) (*connect.Response[chatv1.ProjectSection], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	m := req.Msg
	resp, eff, err := runIdempotent(ctx, s, p.UserID, "CreateSection", m.ClientRequestId, m, func(tx pgx.Tx, eff *effects) (*chatv1.ProjectSection, error) {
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
		name, ok := validSectionName(m.Name)
		if !ok {
			return nil, invalidArg("invalid_section_name", "invalid section name")
		}
		if !validSectionKind(m.Kind) {
			return nil, invalidArg("invalid_section_kind", "invalid section kind")
		}
		var count int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM project_sections WHERE project_id = $1`, project.ID).Scan(&count); err != nil {
			return nil, storageErr(err)
		}
		if count >= 20 {
			return nil, httpx.Error(connect.CodeResourceExhausted, "section_limit_reached", "section limit reached")
		}
		var exists int
		err = tx.QueryRow(ctx, `SELECT 1 FROM project_sections WHERE project_id = $1 AND lower(name) = lower($2)`, project.ID, name).Scan(&exists)
		if err == nil {
			return nil, httpx.Error(connect.CodeAlreadyExists, "section_name_exists", "section name already exists")
		} else if !errors.Is(err, pgx.ErrNoRows) {
			return nil, storageErr(err)
		}
		now := s.now()
		rank, err := s.sectionRankAfter(ctx, tx, project.ID, m.AfterSectionId, true, now)
		if err != nil {
			if errors.Is(err, errAnchorMissing) {
				return nil, invalidArg("invalid_target_section", "after_section_id not found")
			}
			if errors.Is(err, errRebalance) {
				if _, rerr := s.rebalanceSectionRanks(ctx, tx, project.ID, now); rerr != nil {
					return nil, storageErr(rerr)
				}
				rank, err = s.sectionRankAfter(ctx, tx, project.ID, m.AfterSectionId, true, now)
			}
			if err != nil {
				if errors.Is(err, errAnchorMissing) {
					return nil, invalidArg("invalid_target_section", "after_section_id not found")
				}
				if errors.Is(err, errRebalance) {
					return nil, abortConflict()
				}
				return nil, storageErr(err)
			}
		}
		sec := sectionRow{
			ID: "sec_" + newUUIDv7(), ProjectID: project.ID, Name: name, Kind: int16(m.Kind),
			Rank: rank, Version: 1, CreatedAt: now, UpdatedAt: now,
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO project_sections (id, project_id, name, kind, rank, version, created_at, updated_at)
			VALUES ($1, $2, $3, $4, $5, 1, $6, $6)`,
			sec.ID, sec.ProjectID, sec.Name, sec.Kind, sec.Rank, now); err != nil {
			if isUniqueViolation(err) {
				return nil, httpx.Error(connect.CodeAlreadyExists, "section_name_exists", "section name already exists")
			}
			return nil, storageErr(err)
		}
		proto := sec.proto()
		if _, err := s.emitActivity(ctx, tx, eff, activityInput{
			ProjectID: project.ID, ActorID: p.UserID,
			EventType: chatv1.ProjectEventType_PROJECT_EVENT_TYPE_SECTION_CREATED,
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

func (s *Service) loadSectionRaw(ctx context.Context, tx pgx.Tx, sectionID string) (sectionRow, error) {
	sec, err := scanSection(tx.QueryRow(ctx, `SELECT `+sectionColumns+` FROM project_sections WHERE id = $1`, sectionID))
	if errors.Is(err, pgx.ErrNoRows) {
		return sectionRow{}, notFound("section_not_found")
	}
	if err != nil {
		return sectionRow{}, storageErr(err)
	}
	return sec, nil
}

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
