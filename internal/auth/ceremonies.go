package auth

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
)

type ceremony struct {
	IDHash    []byte
	Kind      string
	UserID    string
	SessionID string
	Payload   []byte
	Attempts  int
	ExpiresAt time.Time
}

var (
	errCeremonyNotFound = errors.New("ceremony not found")
	errCeremonyExpired  = errors.New("ceremony expired")
)

func newCeremonyToken(prefix string) (string, []byte, error) {
	token, hash, err := newRawToken(prefix)
	return token, hash, err
}

func (s *Service) putCeremony(ctx context.Context, kind, userID, sessionID string, payload any, ttl time.Duration) (string, time.Time, error) {
	token, hash, err := newCeremonyToken("ctc_")
	if err != nil {
		return "", time.Time{}, err
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return "", time.Time{}, err
	}
	now := s.now()
	expires := now.Add(ttl)
	if _, err := s.st.DB().Exec(ctx, `
		INSERT INTO auth_ceremonies (id_hash, kind, user_id, session_id, payload, expires_at, created_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7)`,
		hash, kind, userID, sessionID, raw, expires, now); err != nil {
		return "", time.Time{}, err
	}
	return token, expires, nil
}

// putCeremonyWithToken stores a ceremony keyed by a caller-chosen opaque token.
func (s *Service) putCeremonyWithToken(ctx context.Context, kind, token, userID, sessionID string, payload any, ttl time.Duration) (time.Time, error) {
	raw, err := json.Marshal(payload)
	if err != nil {
		return time.Time{}, err
	}
	now := s.now()
	expires := now.Add(ttl)
	_, err = s.st.DB().Exec(ctx, `
		INSERT INTO auth_ceremonies (id_hash, kind, user_id, session_id, payload, expires_at, created_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7)
		ON CONFLICT (id_hash) DO UPDATE SET kind = EXCLUDED.kind, user_id = EXCLUDED.user_id,
		      session_id = EXCLUDED.session_id, payload = EXCLUDED.payload, attempts = 0,
		      expires_at = EXCLUDED.expires_at, created_at = EXCLUDED.created_at`,
		HashToken(token), kind, userID, sessionID, raw, expires, now)
	if err != nil {
		return time.Time{}, err
	}
	return expires, nil
}

func scanCeremony(row pgx.Row, now time.Time) (ceremony, error) {
	var c ceremony
	err := row.Scan(&c.IDHash, &c.Kind, &c.UserID, &c.SessionID, &c.Payload, &c.Attempts, &c.ExpiresAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return ceremony{}, errCeremonyNotFound
	}
	if err != nil {
		return ceremony{}, err
	}
	if !now.Before(c.ExpiresAt) {
		return ceremony{}, errCeremonyExpired
	}
	return c, nil
}

// takeCeremony atomically consumes a ceremony of the given kind (single-use).
func (s *Service) takeCeremony(ctx context.Context, kind, token string) (ceremony, error) {
	now := s.now()
	tx, err := s.st.DB().Begin(ctx)
	if err != nil {
		return ceremony{}, err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	c, err := scanCeremony(tx.QueryRow(ctx, `
		SELECT id_hash, kind, user_id, session_id, payload, attempts, expires_at
		FROM auth_ceremonies WHERE id_hash = $1 AND kind = $2 FOR UPDATE`, HashToken(token), kind), now)
	if err != nil {
		return ceremony{}, err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM auth_ceremonies WHERE id_hash = $1`, c.IDHash); err != nil {
		return ceremony{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return ceremony{}, err
	}
	return c, nil
}

// peekCeremony loads a ceremony without consuming it (for attempt-limited flows).
func (s *Service) peekCeremonyTx(ctx context.Context, tx pgx.Tx, kind, token string) (ceremony, error) {
	return scanCeremony(tx.QueryRow(ctx, `
		SELECT id_hash, kind, user_id, session_id, payload, attempts, expires_at
		FROM auth_ceremonies WHERE id_hash = $1 AND kind = $2 FOR UPDATE`, HashToken(token), kind), s.now())
}

func (s *Service) cleanupCeremonies(ctx context.Context) {
	_, _ = s.st.DB().Exec(ctx, `DELETE FROM auth_ceremonies WHERE expires_at < $1`, s.now())
}

func decodeCeremonyPayload(c ceremony, dst any) error {
	if len(c.Payload) == 0 {
		return nil
	}
	return json.Unmarshal(c.Payload, dst)
}
