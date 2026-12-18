package chat

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"regexp"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"google.golang.org/protobuf/types/known/timestamppb"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/auth"
	"example.com/chat/internal/httpx"
	"example.com/chat/internal/store"
)

const (
	maxRoomMembers       = 500
	maxRoomsPerUser      = 200
	maxInitialMembers    = 100
	roomRequestDedupeTTL = 10 * time.Minute
)

var (
	roomIDRe    = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,127}$`)
	requestIDRe = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)
)

func validRoomID(id string) bool { return roomIDRe.MatchString(id) }

func validClientRequestID(raw string) (string, bool) {
	if raw == "" {
		return "", true
	}
	if !requestIDRe.MatchString(raw) {
		return "", false
	}
	return raw, true
}

func validRoomName(kind chatv1.RoomKind, raw string) (string, bool) {
	name := strings.TrimSpace(raw)
	required := kind == chatv1.RoomKind_ROOM_KIND_GROUP || kind == chatv1.RoomKind_ROOM_KIND_FORUM
	if required && name == "" {
		return "", false
	}
	if utf8.RuneCountInString(name) > 64 || !utf8.ValidString(name) {
		return "", false
	}
	for _, r := range name {
		if r < 0x20 || r == 0x7f {
			return "", false
		}
	}
	return name, true
}

func validRoomTopic(raw string) (string, bool) {
	topic := strings.TrimSpace(raw)
	if utf8.RuneCountInString(topic) > 256 || !utf8.ValidString(topic) {
		return "", false
	}
	for _, r := range topic {
		if r == '\n' || r == '\r' {
			return "", false
		}
		if r < 0x20 && r != '\t' || r == 0x7f {
			return "", false
		}
	}
	return topic, true
}

type queryRower interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}

func loadRoomProto(ctx context.Context, q queryRower, roomID string) (*chatv1.Room, error) {
	var (
		r                       chatv1.Room
		kind                    int16
		lastActivity, createdAt time.Time
	)
	err := q.QueryRow(ctx, `
		SELECT id, kind, name, topic, owner_id, last_seq, last_activity_at, created_at, COALESCE(workspace_id, '')
		FROM rooms WHERE id = $1`, roomID).Scan(
		&r.Id, &kind, &r.Name, &r.Topic, &r.OwnerId, &r.LastSeq, &lastActivity, &createdAt, &r.WorkspaceId)
	if err != nil {
		return nil, err
	}
	r.Kind = chatv1.RoomKind(kind)
	r.LastActivityAtMs = lastActivity.UnixMilli()
	r.CreatedAt = timestamppb.New(createdAt)
	return &r, nil
}

func roomRequestHash(kind chatv1.RoomKind, name, topic, workspaceID string, members []string) []byte {
	sorted := append([]string(nil), members...)
	sort.Strings(sorted)
	raw, _ := json.Marshal(struct {
		Kind        int16    `json:"k"`
		Name        string   `json:"n"`
		Topic       string   `json:"t"`
		WorkspaceID string   `json:"w"`
		Members     []string `json:"m"`
	}{int16(kind), name, topic, workspaceID, sorted})
	sum := sha256.Sum256(raw)
	return sum[:]
}

// resolveRoomWorkspace validates an explicit workspace membership or falls back
// to the caller's active workspace when workspace_id is omitted.
func (s *RoomService) resolveRoomWorkspace(ctx context.Context, explicit, userID string) (string, error) {
	workspaceID := strings.TrimSpace(explicit)
	if workspaceID == "" {
		err := s.st.DB().QueryRow(ctx, `
			SELECT uw.workspace_id FROM user_workspaces uw
			JOIN workspace_members m ON m.workspace_id = uw.workspace_id AND m.user_id = $1
			WHERE uw.user_id = $1`, userID).Scan(&workspaceID)
		if store.IsNoRows(err) {
			err = s.st.DB().QueryRow(ctx, `
				SELECT w.id FROM workspaces w
				JOIN workspace_members m ON m.workspace_id = w.id AND m.user_id = $1
				ORDER BY w.created_at ASC, w.id ASC LIMIT 1`, userID).Scan(&workspaceID)
		}
		if err != nil {
			if store.IsNoRows(err) {
				return "", nil
			}
			return "", err
		}
		return workspaceID, nil
	}
	var member bool
	if err := s.st.DB().QueryRow(ctx, `
		SELECT EXISTS (SELECT 1 FROM workspace_members WHERE workspace_id = $1 AND user_id = $2)`,
		workspaceID, userID).Scan(&member); err != nil {
		return "", err
	}
	if !member {
		return "", pgx.ErrNoRows
	}
	return workspaceID, nil
}

func directKey(a, b string) string {
	if a > b {
		a, b = b, a
	}
	// Matches the seeded direct rooms' stable key (sorted member ids).
	return a + ":" + b
}

func isUnique(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

func (s *RoomService) CreateRoom(ctx context.Context, req *connect.Request[chatv1.CreateRoomRequest]) (*connect.Response[chatv1.Room], error) {
	p, ok := auth.PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	kind := req.Msg.Kind
	switch kind {
	case chatv1.RoomKind_ROOM_KIND_GROUP, chatv1.RoomKind_ROOM_KIND_DIRECT, chatv1.RoomKind_ROOM_KIND_FORUM, chatv1.RoomKind_ROOM_KIND_DOCUMENT:
	default:
		return nil, httpx.Error(connect.CodeInvalidArgument, "unsupported_value", "unsupported room kind")
	}
	name, ok := validRoomName(kind, req.Msg.Name)
	if !ok {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_room_name", "invalid room name")
	}
	topic, ok := validRoomTopic(req.Msg.Topic)
	if !ok {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_topic", "invalid room topic")
	}
	clientRequestID, ok := validClientRequestID(req.Msg.ClientRequestId)
	if !ok {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_idempotency_key", "invalid client_request_id")
	}

	// Deduplicate requested members and reject self references.
	seen := map[string]struct{}{}
	var others []string
	for _, raw := range req.Msg.MemberIds {
		id := strings.TrimSpace(raw)
		if id == "" {
			return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_members", "invalid member id")
		}
		if id == p.UserID {
			continue
		}
		if _, dup := seen[id]; dup {
			continue
		}
		seen[id] = struct{}{}
		others = append(others, id)
	}
	if len(others) > maxInitialMembers {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_members", "too many initial members")
	}
	if kind == chatv1.RoomKind_ROOM_KIND_DIRECT && len(others) != 1 {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_members", "direct rooms require exactly one other member")
	}

	workspaceID, err := s.resolveRoomWorkspace(ctx, req.Msg.WorkspaceId, p.UserID)
	if err != nil {
		if store.IsNoRows(err) {
			return nil, httpx.Error(connect.CodeNotFound, "workspace_not_found", "workspace not found")
		}
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}

	tx, err := s.st.DB().Begin(ctx)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	hash := roomRequestHash(kind, name, topic, workspaceID, others)
	if clientRequestID != "" {
		var (
			storedHash []byte
			roomID     string
			createdAt  time.Time
		)
		err := tx.QueryRow(ctx, `
			SELECT request_hash, room_id, created_at FROM room_requests
			WHERE session_id = $1 AND client_request_id = $2 FOR UPDATE`, p.SessionID, clientRequestID).Scan(&storedHash, &roomID, &createdAt)
		if err == nil {
			if time.Since(createdAt) <= roomRequestDedupeTTL {
				if string(storedHash) != string(hash) {
					return nil, httpx.Error(connect.CodeAlreadyExists, "idempotency_key_reuse", "client_request_id reused with a different payload")
				}
				room, lerr := loadRoomProto(ctx, tx, roomID)
				if lerr != nil {
					return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
				}
				return connect.NewResponse(room), nil
			}
			if _, err := tx.Exec(ctx, `DELETE FROM room_requests WHERE session_id = $1 AND client_request_id = $2`, p.SessionID, clientRequestID); err != nil {
				return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
			}
		} else if !store.IsNoRows(err) {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
	}

	// Validate that all initial members exist and load display names for DM naming.
	if len(others) > 0 {
		rows, err := tx.Query(ctx, `SELECT id, display_name FROM users WHERE id = ANY($1)`, others)
		if err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
		found := map[string]string{}
		for rows.Next() {
			var id, dn string
			if err := rows.Scan(&id, &dn); err != nil {
				rows.Close()
				return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
			}
			found[id] = dn
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
		rows.Close()
		for _, id := range others {
			if _, ok := found[id]; !ok {
				return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_members", "unknown member")
			}
		}
		if kind == chatv1.RoomKind_ROOM_KIND_DIRECT && name == "" {
			var myName string
			if err := tx.QueryRow(ctx, `SELECT display_name FROM users WHERE id = $1`, p.UserID).Scan(&myName); err != nil {
				return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
			}
			name = myName + " & " + found[others[0]]
			if utf8.RuneCountInString(name) > 64 {
				name = string([]rune(name)[:64])
			}
		}
	}

	// DM dedupe: return the existing direct room for the same member pair.
	var dkey any
	if kind == chatv1.RoomKind_ROOM_KIND_DIRECT {
		key := directKey(p.UserID, others[0])
		var existingID string
		err := tx.QueryRow(ctx, `SELECT id FROM rooms WHERE direct_key = $1`, key).Scan(&existingID)
		if err == nil {
			room, lerr := loadRoomProto(ctx, tx, existingID)
			if lerr != nil {
				return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
			}
			if clientRequestID != "" {
				if _, err := tx.Exec(ctx, `
					INSERT INTO room_requests (session_id, client_request_id, request_hash, room_id, created_at)
					VALUES ($1, $2, $3, $4, $5)
					ON CONFLICT (session_id, client_request_id) DO UPDATE
					SET request_hash = EXCLUDED.request_hash, room_id = EXCLUDED.room_id, created_at = EXCLUDED.created_at`,
					p.SessionID, clientRequestID, hash, existingID, time.Now().UTC()); err != nil {
					return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
				}
				if err := tx.Commit(ctx); err != nil {
					return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
				}
			}
			return connect.NewResponse(room), nil
		}
		if !store.IsNoRows(err) {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
		dkey = key
	}

	var membershipCount int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM room_members WHERE user_id = $1`, p.UserID).Scan(&membershipCount); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if membershipCount >= maxRoomsPerUser {
		return nil, httpx.Error(connect.CodeResourceExhausted, "too_many_rooms", "room membership limit reached")
	}
	if 1+len(others) > maxRoomMembers {
		return nil, httpx.Error(connect.CodeResourceExhausted, "room_full", "room is full")
	}

	now := time.Now().UTC()
	roomID := newUUIDv7()
	var workspaceParam any
	if workspaceID != "" {
		workspaceParam = workspaceID
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO rooms (id, kind, name, topic, owner_id, direct_key, last_seq, last_activity_at, created_at, workspace_id)
		VALUES ($1, $2, $3, $4, $5, $6, 0, $7, $7, $8)`,
		roomID, int16(kind), name, topic, p.UserID, dkey, now, workspaceParam); err != nil {
		if kind == chatv1.RoomKind_ROOM_KIND_DIRECT && isUnique(err) {
			// Concurrent direct room creation: return the winner's room.
			_ = tx.Rollback(ctx)
			var existingID string
			if qerr := s.st.DB().QueryRow(ctx, `SELECT id FROM rooms WHERE direct_key = $1`, dkey).Scan(&existingID); qerr != nil {
				return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
			}
			room, lerr := loadRoomProto(ctx, s.st.DB(), existingID)
			if lerr != nil {
				return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
			}
			return connect.NewResponse(room), nil
		}
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO room_members (room_id, user_id, role, joined_at) VALUES ($1, $2, $3, $4)`,
		roomID, p.UserID, int16(chatv1.MemberRole_MEMBER_ROLE_OWNER), now); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	for _, uid := range others {
		if _, err := tx.Exec(ctx, `
			INSERT INTO room_members (room_id, user_id, role, joined_at) VALUES ($1, $2, $3, $4)`,
			roomID, uid, int16(chatv1.MemberRole_MEMBER_ROLE_MEMBER), now); err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO read_states (room_id, user_id, last_read_seq, updated_at) VALUES ($1, $2, 0, $3)
		ON CONFLICT (room_id, user_id) DO NOTHING`, roomID, p.UserID, now); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if kind == chatv1.RoomKind_ROOM_KIND_DOCUMENT {
		title := name
		if title == "" {
			title = "Untitled"
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO documents (room_id, title, body_markdown, revision, updated_by, updated_at, created_at)
			VALUES ($1, $2, '', 1, $3, $4, $4)`, roomID, title, p.UserID, now); err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
	}
	if clientRequestID != "" {
		if _, err := tx.Exec(ctx, `
			INSERT INTO room_requests (session_id, client_request_id, request_hash, room_id, created_at)
			VALUES ($1, $2, $3, $4, $5)`, p.SessionID, clientRequestID, hash, roomID, now); err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	room, err := loadRoomProto(ctx, s.st.DB(), roomID)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	return connect.NewResponse(room), nil
}

func (s *RoomService) JoinRoom(ctx context.Context, req *connect.Request[chatv1.JoinRoomRequest]) (*connect.Response[chatv1.RoomMember], error) {
	p, ok := auth.PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	if !validRoomID(req.Msg.RoomId) {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_id", "invalid room_id")
	}
	if _, ok := validClientRequestID(req.Msg.ClientRequestId); !ok {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_idempotency_key", "invalid client_request_id")
	}
	tx, err := s.st.DB().Begin(ctx)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	var archivedAt *time.Time
	var roomKind int16
	err = tx.QueryRow(ctx, `SELECT kind, archived_at FROM rooms WHERE id = $1 FOR UPDATE`, req.Msg.RoomId).Scan(&roomKind, &archivedAt)
	if store.IsNoRows(err) || (err == nil && archivedAt != nil) {
		return nil, httpx.Error(connect.CodeNotFound, "room_not_found", "room not found")
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	var role int16
	var joinedAt time.Time
	err = tx.QueryRow(ctx, `
		SELECT role, joined_at FROM room_members WHERE room_id = $1 AND user_id = $2`,
		req.Msg.RoomId, p.UserID).Scan(&role, &joinedAt)
	if err == nil {
		return connect.NewResponse(&chatv1.RoomMember{
			RoomId: req.Msg.RoomId, UserId: p.UserID, Role: chatv1.MemberRole(role), JoinedAt: timestamppb.New(joinedAt),
		}), nil
	}
	if !store.IsNoRows(err) {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if chatv1.RoomKind(roomKind) == chatv1.RoomKind_ROOM_KIND_DIRECT {
		// Direct rooms are not joinable by outsiders; never reveal their existence.
		return nil, httpx.Error(connect.CodeNotFound, "room_not_found", "room not found")
	}
	var memberCount, userRooms int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM room_members WHERE room_id = $1`, req.Msg.RoomId).Scan(&memberCount); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if memberCount >= maxRoomMembers {
		return nil, httpx.Error(connect.CodeResourceExhausted, "room_full", "room is full")
	}
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM room_members WHERE user_id = $1`, p.UserID).Scan(&userRooms); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if userRooms >= maxRoomsPerUser {
		return nil, httpx.Error(connect.CodeResourceExhausted, "too_many_rooms", "room membership limit reached")
	}
	now := time.Now().UTC()
	if _, err := tx.Exec(ctx, `
		INSERT INTO room_members (room_id, user_id, role, joined_at) VALUES ($1, $2, $3, $4)`,
		req.Msg.RoomId, p.UserID, int16(chatv1.MemberRole_MEMBER_ROLE_MEMBER), now); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	return connect.NewResponse(&chatv1.RoomMember{
		RoomId:   req.Msg.RoomId,
		UserId:   p.UserID,
		Role:     chatv1.MemberRole_MEMBER_ROLE_MEMBER,
		JoinedAt: timestamppb.New(now),
	}), nil
}

func (s *RoomService) LeaveRoom(ctx context.Context, req *connect.Request[chatv1.LeaveRoomRequest]) (*connect.Response[chatv1.LeaveRoomResponse], error) {
	p, ok := auth.PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	if !validRoomID(req.Msg.RoomId) {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_id", "invalid room_id")
	}
	if _, ok := validClientRequestID(req.Msg.ClientRequestId); !ok {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_idempotency_key", "invalid client_request_id")
	}
	tx, err := s.st.DB().Begin(ctx)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	var role int16
	err = tx.QueryRow(ctx, `
		SELECT role FROM room_members WHERE room_id = $1 AND user_id = $2 FOR UPDATE`,
		req.Msg.RoomId, p.UserID).Scan(&role)
	if store.IsNoRows(err) {
		// Leaving when not a member is a success no-op.
		return connect.NewResponse(&chatv1.LeaveRoomResponse{}), nil
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	now := time.Now().UTC()
	if role == int16(chatv1.MemberRole_MEMBER_ROLE_OWNER) {
		var nextOwner string
		err := tx.QueryRow(ctx, `
			SELECT user_id FROM room_members
			WHERE room_id = $1 AND user_id <> $2
			ORDER BY joined_at ASC, user_id ASC LIMIT 1 FOR UPDATE`, req.Msg.RoomId, p.UserID).Scan(&nextOwner)
		if err == nil {
			if _, err := tx.Exec(ctx, `UPDATE room_members SET role = $3 WHERE room_id = $1 AND user_id = $2`,
				req.Msg.RoomId, nextOwner, int16(chatv1.MemberRole_MEMBER_ROLE_OWNER)); err != nil {
				return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
			}
			if _, err := tx.Exec(ctx, `UPDATE rooms SET owner_id = $2 WHERE id = $1`, req.Msg.RoomId, nextOwner); err != nil {
				return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
			}
		} else if store.IsNoRows(err) {
			if _, err := tx.Exec(ctx, `UPDATE rooms SET archived_at = $2, last_activity_at = $2 WHERE id = $1`, req.Msg.RoomId, now); err != nil {
				return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
			}
		} else {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
	}
	if _, err := tx.Exec(ctx, `DELETE FROM room_members WHERE room_id = $1 AND user_id = $2`, req.Msg.RoomId, p.UserID); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if _, err := tx.Exec(ctx, `DELETE FROM read_states WHERE room_id = $1 AND user_id = $2`, req.Msg.RoomId, p.UserID); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	return connect.NewResponse(&chatv1.LeaveRoomResponse{}), nil
}
