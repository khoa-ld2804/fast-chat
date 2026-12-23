package projects

// sections.go owns section persistence primitives and section creation: section
// access loading, rank rebalance/placement helpers, rank decoding, CreateSection,
// and raw section reload.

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
