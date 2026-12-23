// Package realtime publishes proto-encoded room/user events to Centrifugo and
// serves the unary realtime helpers (token minting, typing, presence).
package realtime

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"

	"connectrpc.com/connect"
	"google.golang.org/protobuf/proto"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/gen/go/chat/v1/chatv1connect"
	"example.com/chat/internal/auth"
	"example.com/chat/internal/httpx"
	"example.com/chat/internal/ratelimit"
	"example.com/chat/internal/store"
)

const (
	maxTokenRooms    = 200
	maxTokenProjects = 50
)

// Publisher publishes raw proto event bytes to a Centrifugo channel.
type Publisher interface {
	PublishProto(ctx context.Context, channel string, data []byte) error
}

// PresenceReader reads online user ids for a Centrifugo channel.
type PresenceReader interface {
	Presence(ctx context.Context, channel string) ([]string, error)
}

// NopPublisher discards events (used in tests / when realtime is disabled).
type NopPublisher struct{}

func (NopPublisher) PublishProto(context.Context, string, []byte) error { return nil }

// CentrifugoPublisher calls Centrifugo's HTTP server API (POST <apiURL>) using
// the server API key. Publish is asynchronous/best-effort after commit.
type CentrifugoPublisher struct {
	apiURL string
	apiKey string
	client *http.Client
}

// NewCentrifugoPublisher builds a publisher for e.g. http://centrifugo:8000/api.
func NewCentrifugoPublisher(apiURL, apiKey string) *CentrifugoPublisher {
	return &CentrifugoPublisher{
		apiURL: strings.TrimRight(apiURL, "/"),
		apiKey: apiKey,
		client: &http.Client{Timeout: 3 * time.Second},
	}
}

type apiRequest struct {
	Method string `json:"method"`
	Params any    `json:"params"`
}

type apiPublishParams struct {
	Channel string `json:"channel"`
	B64Data string `json:"b64data"`
}

type apiPresenceParams struct {
	Channel string `json:"channel"`
}

type apiPresenceResult struct {
	Presence map[string]struct {
		User string `json:"user"`
	} `json:"presence"`
}

type apiResponse struct {
	Error *struct {
		Code    int    `json:"code"`
		Message string `json:"message"`
	} `json:"error"`
	Result json.RawMessage `json:"result"`
}

func (p *CentrifugoPublisher) callAPI(ctx context.Context, method string, params any, result any) error {
	body, err := json.Marshal(apiRequest{Method: method, Params: params})
	if err != nil {
		return fmt.Errorf("centrifugo %s: encode request: %w", method, err)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, p.apiURL, bytes.NewReader(body))
	if err != nil {
		return fmt.Errorf("centrifugo %s: build request: %w", method, err)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-API-Key", p.apiKey)

	resp, err := p.client.Do(req)
	if err != nil {
		return fmt.Errorf("centrifugo %s: %w", method, err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode/100 != 2 {
		return fmt.Errorf("centrifugo %s: status %d: %s", method, resp.StatusCode, strings.TrimSpace(string(raw)))
	}
	var out apiResponse
	if err := json.Unmarshal(raw, &out); err == nil && out.Error != nil {
		return fmt.Errorf("centrifugo %s: api error %d: %s", method, out.Error.Code, out.Error.Message)
	}
	if result != nil && len(out.Result) > 0 {
		if err := json.Unmarshal(out.Result, result); err != nil {
			return fmt.Errorf("centrifugo %s: decode result: %w", method, err)
		}
	}
	return nil
}

func (p *CentrifugoPublisher) PublishProto(ctx context.Context, channel string, data []byte) error {
	if channel == "" || len(data) == 0 {
		return errors.New("centrifugo publish: channel and data are required")
	}
	params := apiPublishParams{Channel: channel, B64Data: base64.StdEncoding.EncodeToString(data)}
	if err := p.callAPI(ctx, "publish", params, nil); err != nil {
		return fmt.Errorf("centrifugo publish: %w", err)
	}
	return nil
}

// Presence returns distinct online user ids for channel via Centrifugo's HTTP
// server API presence method.
func (p *CentrifugoPublisher) Presence(ctx context.Context, channel string) ([]string, error) {
	if channel == "" {
		return nil, errors.New("centrifugo presence: channel is required")
	}
	var res apiPresenceResult
	if err := p.callAPI(ctx, "presence", apiPresenceParams{Channel: channel}, &res); err != nil {
		return nil, fmt.Errorf("centrifugo presence: %w", err)
	}
	seen := make(map[string]struct{}, len(res.Presence))
	out := make([]string, 0, len(res.Presence))
	for _, info := range res.Presence {
		if info.User == "" {
			continue
		}
		if _, ok := seen[info.User]; ok {
			continue
		}
		seen[info.User] = struct{}{}
		out = append(out, info.User)
	}
	sort.Strings(out)
	return out, nil
}

// TokenConfig configures Centrifugo client token minting.
type TokenConfig struct {
	WSURL       string
	TokenSecret string
	TokenTTL    time.Duration
	// PMEnabled gates project:<id> channel authorization (PM_ENABLED).
	PMEnabled bool
	// ProjectAccess returns the subset of projectIDs viewable by userID.
	ProjectAccess func(ctx context.Context, userID string, projectIDs []string) (map[string]struct{}, error)
}

// Service implements the unary RealtimeService helpers (GetRealtimeToken,
// SendTyping, GetPresence). Subscribe is schema-only; Centrifugo serves
// realtime connections.
type Service struct {
	chatv1connect.UnimplementedRealtimeServiceHandler
	pub        Publisher
	presence   PresenceReader
	userID     func(context.Context) (string, bool)
	membership func(ctx context.Context, userID string, roomIDs []string) (map[string]struct{}, error)
	tokens     *TokenIssuer
	wsURL      string
	tokenTTL   time.Duration
	now        func() time.Time
	limits     ratelimit.Guard
	pmEnabled  bool
	projAccess func(ctx context.Context, userID string, projectIDs []string) (map[string]struct{}, error)
	typingMu   sync.Mutex
	typingLast map[string]time.Time
}

// NewService builds the realtime RPC helpers. userID resolves the
// authenticated caller; st backs room-membership checks.
func NewService(pub Publisher, userID func(context.Context) (string, bool), st *store.Store, cfg TokenConfig) *Service {
	if pub == nil {
		pub = NopPublisher{}
	}
	if userID == nil {
		userID = func(context.Context) (string, bool) { return "", false }
	}
	s := &Service{
		pub:        pub,
		userID:     userID,
		tokens:     NewTokenIssuer(cfg.TokenSecret),
		wsURL:      cfg.WSURL,
		tokenTTL:   cfg.TokenTTL,
		pmEnabled:  cfg.PMEnabled,
		projAccess: cfg.ProjectAccess,
		now:        time.Now,
		typingLast: make(map[string]time.Time),
	}
	s.limits = ratelimit.New(ratelimit.WithClock(func() time.Time { return s.now() }))
	if pr, ok := pub.(PresenceReader); ok {
		s.presence = pr
	}
	if st != nil {
		pool := st.DB()
		s.membership = func(ctx context.Context, userID string, roomIDs []string) (map[string]struct{}, error) {
			rows, err := pool.Query(ctx, `
				SELECT room_id FROM room_members
				WHERE user_id = $1 AND room_id = ANY($2)`, userID, roomIDs)
			if err != nil {
				return nil, err
			}
			defer rows.Close()
			out := make(map[string]struct{}, len(roomIDs))
			for rows.Next() {
				var id string
				if err := rows.Scan(&id); err != nil {
					return nil, err
				}
				out[id] = struct{}{}
			}
			return out, rows.Err()
		}
	} else {
		s.membership = func(context.Context, string, []string) (map[string]struct{}, error) {
			return map[string]struct{}{}, nil
		}
	}
	return s
}

func (s *Service) requireUser(ctx context.Context) (string, error) {
	uid, ok := s.userID(ctx)
	if !ok || uid == "" {
		return "", httpx.Error(connect.CodeUnauthenticated, "invalid_token", "authentication required")
	}
	return uid, nil
}

func (s *Service) allowTyping(key string, now time.Time) bool {
	s.typingMu.Lock()
	defer s.typingMu.Unlock()
	if last, ok := s.typingLast[key]; ok && now.Sub(last) < 2*time.Second {
		return false
	}
	s.typingLast[key] = now
	return true
}

func (s *Service) requireMember(ctx context.Context, uid, roomID string) error {
	allowed, err := s.membership(ctx, uid, []string{roomID})
	if err != nil {
		return httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if _, ok := allowed[roomID]; !ok {
		return httpx.Error(connect.CodeNotFound, "room_not_found", "room not found")
	}
	return nil
}

// GetRealtimeToken mints a short-lived Centrifugo connection token plus
// per-channel subscription tokens after checking the caller's room/project
// access.
//
// WHY per-channel tokens and one batch response:
//   - Centrifugo authorizes each channel subscription separately; the browser
//     must never be allowed to subscribe to an unjoined room or private project
//     just because it received the connection token.
//   - Minting tokens for all requested channels in one RPC avoids a token RPC
//     per room during page load, and the explicit TTL bounds replay if a token
//     leaks. The caller's membership checks are authoritative here; channel
//     authorization is not merely advisory client-side filtering.
func (s *Service) GetRealtimeToken(ctx context.Context, req *connect.Request[chatv1.GetRealtimeTokenRequest]) (*connect.Response[chatv1.GetRealtimeTokenResponse], error) {
	uid, err := s.requireUser(ctx)
	if err != nil {
		return nil, err
	}
	if len(req.Msg.RoomIds) > maxTokenRooms {
		return nil, httpx.Error(connect.CodeInvalidArgument, "too_many_rooms", "at most 200 rooms may be requested")
	}
	rooms := make([]string, 0, len(req.Msg.RoomIds))
	seen := make(map[string]struct{}, len(req.Msg.RoomIds))
	for _, id := range req.Msg.RoomIds {
		if id == "" {
			return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_room_id", "room_id is required")
		}
		if _, dup := seen[id]; dup {
			continue
		}
		seen[id] = struct{}{}
		rooms = append(rooms, id)
	}
	if len(rooms) > 0 {
		allowed, err := s.membership(ctx, uid, rooms)
		if err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
		for _, id := range rooms {
			if _, ok := allowed[id]; !ok {
				return nil, httpx.Error(connect.CodeNotFound, "room_not_found", "room not found")
			}
		}
	}
	if len(req.Msg.ProjectIds) > 0 && !s.pmEnabled {
		return nil, httpx.Error(connect.CodeUnimplemented, "feature_disabled", "project management is disabled")
	}
	projects := make([]string, 0, len(req.Msg.ProjectIds))
	pseen := make(map[string]struct{}, len(req.Msg.ProjectIds))
	for _, id := range req.Msg.ProjectIds {
		if id == "" {
			return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_id", "project_id is required")
		}
		if _, dup := pseen[id]; dup {
			continue
		}
		pseen[id] = struct{}{}
		projects = append(projects, id)
	}
	if len(projects) > maxTokenProjects {
		return nil, httpx.Error(connect.CodeResourceExhausted, "too_many_streams", "at most 50 project channels may be requested")
	}
	if len(projects) > 0 {
		if s.projAccess == nil {
			return nil, httpx.Error(connect.CodeNotFound, "project_not_found", "project not found")
		}
		allowed, err := s.projAccess(ctx, uid, projects)
		if err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
		for _, id := range projects {
			if _, ok := allowed[id]; !ok {
				return nil, httpx.Error(connect.CodeNotFound, "project_not_found", "project not found")
			}
		}
	}
	channels := make([]string, 0, len(rooms)+len(projects)+1)
	channels = append(channels, "user:"+uid)
	for _, id := range rooms {
		channels = append(channels, "room:"+id)
	}
	for _, id := range projects {
		channels = append(channels, "project:"+id)
	}
	connToken, channelTokens, expiresAt, err := s.tokens.MintTokenSet(uid, channels, s.tokenTTL)
	if err != nil {
		return nil, httpx.Error(connect.CodeInternal, "token_mint_failed", "failed to mint realtime token")
	}
	out := &chatv1.GetRealtimeTokenResponse{
		WsUrl:       s.wsURL,
		Token:       connToken,
		ExpiresAtMs: expiresAt.UnixMilli(),
	}
	for _, ct := range channelTokens {
		out.ChannelTokens = append(out.ChannelTokens, &chatv1.RealtimeChannelToken{
			Channel: ct.Channel,
			Token:   ct.Token,
		})
	}
	return connect.NewResponse(out), nil
}

func (s *Service) SendTyping(ctx context.Context, req *connect.Request[chatv1.SendTypingRequest]) (*connect.Response[chatv1.SendTypingResponse], error) {
	if req.Msg.RoomId == "" {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_room_id", "room_id is required")
	}
	uid, err := s.requireUser(ctx)
	if err != nil {
		return nil, err
	}
	sessionKey := uid
	if p, ok := auth.PrincipalFromContext(ctx); ok && p.SessionID != "" {
		sessionKey = p.SessionID
	}
	if wait, allowed := s.limits.Allow("typing|"+sessionKey, ratelimit.TypingSessionPolicy); !allowed {
		return nil, ratelimit.RateLimited(wait)
	}
	if err := s.requireMember(ctx, uid, req.Msg.RoomId); err != nil {
		return nil, err
	}
	now := s.now()
	debounceKey := sessionKey + "|" + req.Msg.RoomId
	if !s.allowTyping(debounceKey, now) {
		return connect.NewResponse(&chatv1.SendTypingResponse{}), nil
	}
	event := &chatv1.TypingEvent{
		RoomId:   req.Msg.RoomId,
		UserId:   uid,
		Typing:   req.Msg.Typing,
		SentAtMs: now.UnixMilli(),
	}
	raw, err := proto.Marshal(event)
	if err != nil {
		return nil, httpx.Error(connect.CodeInternal, "internal", "failed to encode typing event")
	}
	pctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
	defer cancel()
	_ = s.pub.PublishProto(pctx, "room:"+req.Msg.RoomId, raw)
	return connect.NewResponse(&chatv1.SendTypingResponse{}), nil
}

func (s *Service) GetPresence(ctx context.Context, req *connect.Request[chatv1.GetPresenceRequest]) (*connect.Response[chatv1.GetPresenceResponse], error) {
	if req.Msg.RoomId == "" {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_room_id", "room_id is required")
	}
	uid, err := s.requireUser(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.requireMember(ctx, uid, req.Msg.RoomId); err != nil {
		return nil, err
	}
	userIDs := []string{}
	if s.presence != nil {
		pctx, cancel := context.WithTimeout(ctx, 3*time.Second)
		users, perr := s.presence.Presence(pctx, "room:"+req.Msg.RoomId)
		cancel()
		if perr != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "presence_unavailable", "presence unavailable")
		}
		if users != nil {
			userIDs = users
		}
	}
	return connect.NewResponse(&chatv1.GetPresenceResponse{
		RoomId:      req.Msg.RoomId,
		UserIds:     userIDs,
		UpdatedAtMs: s.now().UnixMilli(),
	}), nil
}
