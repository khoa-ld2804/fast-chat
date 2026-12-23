// service_preferences.go owns user appearance preference defaults, validation,
// versioned updates, and idempotency handling for preferences RPCs.
package auth

import (
	"context"
	"crypto/sha256"
	"fmt"
	"math"
	"time"

	"connectrpc.com/connect"
	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/timestamppb"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/httpx"
	"example.com/chat/internal/store"
)

// defaultAppearance returns the documented defaults (proto defaults in chat.proto).
func defaultAppearance() *chatv1.AppearancePreferences {
	return &chatv1.AppearancePreferences{
		Palette:          "notebook",
		ThemeMode:        "light",
		Radius:           "soft",
		TextDensity:      100,
		MessageLayout:    "bubbles",
		BubbleStyleMine:  "solid",
		BubbleStyleOther: "solid",
		FontSizeMessage:  13.5,
		FontSizeUi:       13.5,
		Language:         "en",
		SendMode:         "enter",
		ShowTimestamps:   true,
	}
}

func invalidPreferences(field string, limit uint64) error {
	return withErrorInfo(connect.CodeInvalidArgument, "invalid preferences", &chatv1.ErrorInfo{
		Reason:    "invalid_preferences",
		Field:     field,
		Limit:     limit,
		Retryable: false,
	})
}

func validateAppearance(a *chatv1.AppearancePreferences) error {
	if a == nil {
		return invalidPreferences("appearance", 0)
	}
	oneOf := func(field, v string, allowed ...string) error {
		for _, x := range allowed {
			if v == x {
				return nil
			}
		}
		return invalidPreferences(field, 0)
	}
	if err := oneOf("palette", a.Palette, "discord", "slack", "linear", "mono", "notebook"); err != nil {
		return err
	}
	if err := oneOf("theme_mode", a.ThemeMode, "light", "dark", "system"); err != nil {
		return err
	}
	if err := oneOf("radius", a.Radius, "sharp", "soft", "round"); err != nil {
		return err
	}
	if a.TextDensity < 50 {
		return invalidPreferences("text_density", 50)
	}
	if a.TextDensity > 200 {
		return invalidPreferences("text_density", 200)
	}
	if err := oneOf("message_layout", a.MessageLayout, "bubbles", "stream"); err != nil {
		return err
	}
	if err := oneOf("bubble_style_mine", a.BubbleStyleMine, "solid", "outline", "transparent", "none"); err != nil {
		return err
	}
	if err := oneOf("bubble_style_other", a.BubbleStyleOther, "solid", "outline", "transparent", "none"); err != nil {
		return err
	}
	onGrid := func(v float64) bool {
		return !math.IsNaN(v) && !math.IsInf(v, 0) && math.Abs(v*10-math.Round(v*10)) <= 1e-6
	}
	if math.IsNaN(a.FontSizeMessage) || a.FontSizeMessage < 10 {
		return invalidPreferences("font_size_message", 10)
	}
	if a.FontSizeMessage > 36 {
		return invalidPreferences("font_size_message", 36)
	}
	if !onGrid(a.FontSizeMessage) {
		return invalidPreferences("font_size_message", 0)
	}
	if math.IsNaN(a.FontSizeUi) || a.FontSizeUi < 9 {
		return invalidPreferences("font_size_ui", 9)
	}
	if a.FontSizeUi > 24 {
		return invalidPreferences("font_size_ui", 24)
	}
	if !onGrid(a.FontSizeUi) {
		return invalidPreferences("font_size_ui", 0)
	}
	if err := oneOf("language", a.Language, "en", "vi", "ja", "es", "fr", "zh"); err != nil {
		return err
	}
	if err := oneOf("send_mode", a.SendMode, "enter", "editor"); err != nil {
		return err
	}
	return nil
}

func (s *Service) GetPreferences(ctx context.Context, _ *connect.Request[chatv1.GetPreferencesRequest]) (*connect.Response[chatv1.UserPreferences], error) {
	p, ok := PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	var (
		raw       []byte
		version   int64
		updatedAt time.Time
	)
	err := s.st.DB().QueryRow(ctx, `SELECT appearance, version, updated_at FROM user_preferences WHERE user_id = $1`, p.UserID).Scan(&raw, &version, &updatedAt)
	if store.IsNoRows(err) {
		return connect.NewResponse(&chatv1.UserPreferences{Appearance: defaultAppearance(), Version: 0}), nil
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	prefs := &chatv1.UserPreferences{Version: uint64(version), UpdatedAt: timestamppb.New(updatedAt)}
	prefs.Appearance = &chatv1.AppearancePreferences{}
	if err := protojson.Unmarshal(raw, prefs.Appearance); err != nil {
		return nil, httpx.Error(connect.CodeInternal, "internal", "stored preferences are corrupt")
	}
	return connect.NewResponse(prefs), nil
}

func preferencesConflictError(currentVersion uint64) error {
	return withErrorInfo(connect.CodeFailedPrecondition, "preferences version conflict", &chatv1.ErrorInfo{
		Reason:          "preference_version_conflict",
		Field:           "expected_version",
		CurrentRevision: int64(currentVersion),
		Retryable:       false,
	})
}

func preferencesRequestHash(expectedVersion uint64, appearance *chatv1.AppearancePreferences) ([]byte, error) {
	body, err := (proto.MarshalOptions{Deterministic: true}).Marshal(appearance)
	if err != nil {
		return nil, err
	}
	h := sha256.New()
	h.Write([]byte(fmt.Sprintf("%d:", expectedVersion)))
	h.Write(body)
	return h.Sum(nil), nil
}

func (s *Service) UpdatePreferences(ctx context.Context, req *connect.Request[chatv1.UpdatePreferencesRequest]) (*connect.Response[chatv1.UserPreferences], error) {
	p, ok := PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	if err := validateAppearance(req.Msg.Appearance); err != nil {
		return nil, err
	}
	if !requestIDRe.MatchString(req.Msg.ClientRequestId) {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_idempotency_key", "invalid client_request_id")
	}
	reqHash, err := preferencesRequestHash(req.Msg.ExpectedVersion, req.Msg.Appearance)
	if err != nil {
		return nil, httpx.Error(connect.CodeInternal, "internal", "failed to hash preferences")
	}
	appearanceJSON, err := protojson.Marshal(req.Msg.Appearance)
	if err != nil {
		return nil, httpx.Error(connect.CodeInternal, "internal", "failed to encode preferences")
	}
	if len(appearanceJSON) > 4096 {
		return nil, invalidPreferences("appearance", 4096)
	}

	tx, err := s.st.DB().Begin(ctx)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	var (
		storedJSON      []byte
		version         int64
		lastRequestID   string
		lastRequestHash []byte
		updatedAt       time.Time
	)
	rowErr := tx.QueryRow(ctx, `
		SELECT appearance, version, last_request_id, last_request_hash, updated_at
		FROM user_preferences WHERE user_id = $1 FOR UPDATE`, p.UserID).Scan(
		&storedJSON, &version, &lastRequestID, &lastRequestHash, &updatedAt)
	exists := rowErr == nil
	if rowErr != nil && !store.IsNoRows(rowErr) {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	var stagedVersion int64
	if !exists {
		if req.Msg.ExpectedVersion != 0 {
			return nil, preferencesConflictError(0)
		}
		stagedVersion = 1
	} else {
		if lastRequestID == req.Msg.ClientRequestId && string(lastRequestHash) == string(reqHash) {
			prefs := &chatv1.UserPreferences{Appearance: &chatv1.AppearancePreferences{}, Version: uint64(version), UpdatedAt: timestamppb.New(updatedAt)}
			if err := protojson.Unmarshal(storedJSON, prefs.Appearance); err != nil {
				return nil, httpx.Error(connect.CodeInternal, "internal", "stored preferences are corrupt")
			}
			return connect.NewResponse(prefs), nil
		}
		if lastRequestID == req.Msg.ClientRequestId {
			return nil, httpx.Error(connect.CodeAlreadyExists, "idempotency_key_reuse", "client_request_id reused with different payload")
		}
		if req.Msg.ExpectedVersion != uint64(version) {
			return nil, preferencesConflictError(uint64(version))
		}
		stagedVersion = version + 1
	}

	now := s.now()
	var newUpdatedAt time.Time
	if !exists {
		err = tx.QueryRow(ctx, `
			INSERT INTO user_preferences (user_id, schema_version, appearance, version, last_request_id, last_request_hash, updated_at)
			VALUES ($1, 1, $2, $3, $4, $5, $6) RETURNING updated_at`,
			p.UserID, appearanceJSON, stagedVersion, req.Msg.ClientRequestId, reqHash, now).Scan(&newUpdatedAt)
	} else {
		err = tx.QueryRow(ctx, `
			UPDATE user_preferences
			SET appearance = $2, version = $3, last_request_id = $4, last_request_hash = $5, updated_at = $6
			WHERE user_id = $1 RETURNING updated_at`,
			p.UserID, appearanceJSON, stagedVersion, req.Msg.ClientRequestId, reqHash, now).Scan(&newUpdatedAt)
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	return connect.NewResponse(&chatv1.UserPreferences{
		Appearance: req.Msg.Appearance,
		Version:    uint64(stagedVersion),
		UpdatedAt:  timestamppb.New(newUpdatedAt),
	}), nil
}
