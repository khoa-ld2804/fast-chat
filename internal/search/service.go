// Package search implements BM25 message keyword search over the derived
// search_messages projection (ParadeDB pg_search) with Lindera Japanese
// tokenization. Results are always restricted to rooms the caller has joined.
package search

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/uptrace/bun"
	"github.com/uptrace/bun/dialect/pgdialect"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/gen/go/chat/v1/chatv1connect"
	"example.com/chat/internal/auth"
	"example.com/chat/internal/chat"
	"example.com/chat/internal/httpx"
	"example.com/chat/internal/store"
)

const (
	defaultLimit = 25
	maxLimit     = 50
	maxQueryLen  = 256
	searchBudget = 5 * time.Second
	// Ranked Top-K scoring is exhaustive over matching documents. For
	// ultra-common terms (tens of millions of matches) keep search snappy by
	// bounding the client wait and falling back to an unranked matching
	// window while the exact ranked result finishes into the short cache.
	//
	// WHY not just cancel the slow query: ParadeDB's TopK scan does not stop
	// promptly on PostgreSQL query cancellation, so waiting on it still blocks
	// the request for hundreds of ms. Detaching the scan, returning a bounded
	// window after the short budget, and warming the cache lets normal queries
	// stay exact while common terms stay responsive.
	//
	// WHY the cache key includes caller + sorted joined room IDs + query +
	// limit + offset: room membership changes must not reuse another
	// visibility scope's hits, and offset/limit pages are independent.
	rankedSearchBudget = 100 * time.Millisecond
	rankedCacheTTL     = 10 * time.Second
	rankedCacheMax     = 256
	// Background ranked scans are bounded so heavy common-term queries cannot
	// occupy the database; normal queries still run their own fast exact scan.
	maxRankedFlights = 3
)

type hitRow struct {
	MessageID string  `bun:"message_id"`
	Score     float64 `bun:"score"`
}

type rankedFlight struct {
	done chan struct{}
	hits []hitRow
	err  error
}

type rankedCacheEntry struct {
	hits      []hitRow
	expiresAt time.Time
}

// Service implements SearchService.
type Service struct {
	chatv1connect.UnimplementedSearchServiceHandler
	st        *store.Store
	msgs      *chat.MessageService
	pmEnabled bool

	rankMu      sync.Mutex
	rankCache   map[string]rankedCacheEntry
	rankFlights map[string]*rankedFlight
}

// NewService builds the search handler.
func NewService(st *store.Store, msgs *chat.MessageService) *Service {
	return &Service{
		st:          st,
		msgs:        msgs,
		rankCache:   make(map[string]rankedCacheEntry),
		rankFlights: make(map[string]*rankedFlight),
	}
}

// SearchMessages runs a BM25 query over joined rooms, with Japanese keywords
// tokenized by Lindera/IPADIC via the search_messages_bm25 index.
func (s *Service) SearchMessages(ctx context.Context, req *connect.Request[chatv1.SearchMessagesRequest]) (*connect.Response[chatv1.SearchMessagesResponse], error) {
	p, ok := auth.PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	query := strings.TrimSpace(req.Msg.Query)
	if query == "" {
		return nil, httpx.Error(connect.CodeInvalidArgument, "empty_query", "query is required")
	}
	if utf8.RuneCountInString(query) > maxQueryLen {
		return nil, httpx.Error(connect.CodeInvalidArgument, "query_too_long", "query must be at most 256 characters")
	}
	if strings.ContainsAny(query, "\x00\r\n") {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_query", "query contains invalid characters")
	}
	limit := int(req.Msg.Limit)
	if limit == 0 {
		limit = defaultLimit
	}
	if limit < 0 || limit > maxLimit {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_limit", "limit must be 1..50")
	}
	offset, err := decodeCursor(req.Msg.Cursor)
	if err != nil {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_cursor", "invalid search cursor")
	}

	ctx, cancel := context.WithTimeout(ctx, searchBudget)
	defer cancel()
	start := time.Now()

	// Resolve the caller's joined rooms (optionally scoped to a workspace)
	// with Bun so the BM25 query stays a single-table index scan.
	var joined []struct {
		ID   string `bun:"id"`
		Name string `bun:"name"`
	}
	roomsQuery := s.st.BunDB().NewSelect().
		TableExpr("rooms AS r").
		ColumnExpr("r.id").
		ColumnExpr("r.name").
		Join("JOIN room_members AS rm ON rm.room_id = r.id AND rm.user_id = ?", p.UserID)
	if workspaceID := strings.TrimSpace(req.Msg.WorkspaceId); workspaceID != "" {
		roomsQuery = roomsQuery.Where("r.workspace_id = ?", workspaceID)
	}
	if err := roomsQuery.Scan(ctx, &joined); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	roomIDs := make([]string, 0, len(joined))
	roomNames := make(map[string]string, len(joined))
	for _, room := range joined {
		roomIDs = append(roomIDs, room.ID)
		roomNames[room.ID] = room.Name
	}
	if len(roomIDs) == 0 {
		return connect.NewResponse(&chatv1.SearchMessagesResponse{TookMs: uint32(time.Since(start).Milliseconds())}), nil
	}

	sort.Strings(roomIDs)
	var hits []hitRow
	searchKey := fmt.Sprintf(
		"%s\x00%s\x00%s\x00%s\x00%d\x00%d",
		p.UserID,
		strings.TrimSpace(req.Msg.WorkspaceId),
		strings.Join(roomIDs, "\x00"),
		query,
		limit+1,
		offset,
	)
	if cached, ok := s.cachedRanked(searchKey); ok {
		hits = cached
	} else if flight := s.startRankedSearch(searchKey, ctx, query, roomIDs, limit+1, offset); flight != nil {
		timer := time.NewTimer(rankedSearchBudget)
		select {
		case <-flight.done:
			if !timer.Stop() {
				<-timer.C
			}
			err = flight.err
			hits = flight.hits
		case <-timer.C:
			// Ultra-common query term: serve a bounded matching window now;
			// the exact ranked order lands in the cache for follow-up pages.
			hits, err = s.unrankedHits(ctx, query, roomIDs, limit+1, offset)
		}
	} else {
		// Another ranked scan is already occupying the background slot.
		hits, err = s.unrankedHits(ctx, query, roomIDs, limit+1, offset)
	}
	if err != nil {
		if isQuerySyntaxError(err) {
			return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_query", "invalid search query")
		}
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	nextCursor := ""
	if len(hits) > limit {
		hits = hits[:limit]
		nextCursor = encodeCursor(offset + limit)
	}

	ids := make([]string, len(hits))
	for i, h := range hits {
		ids[i] = h.MessageID
	}
	loaded, err := s.msgs.LoadMessages(ctx, ids, p.UserID)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	out := make([]*chatv1.MessageSearchHit, 0, len(hits))
	for _, h := range hits {
		msg := loaded[h.MessageID]
		if msg == nil {
			continue
		}
		roomName := roomNames[msg.RoomId]
		if roomName == "" {
			roomName = "Unknown room"
		}
		out = append(out, &chatv1.MessageSearchHit{
			Message:  msg,
			Score:    h.Score,
			RoomName: roomName,
			Snippet:  makeSnippet(msg.Text, query),
		})
	}
	return connect.NewResponse(&chatv1.SearchMessagesResponse{
		Hits:       out,
		NextCursor: nextCursor,
		TookMs:     uint32(time.Since(start).Milliseconds()),
	}), nil
}

func (s *Service) rankedHits(
	ctx context.Context,
	query string,
	roomIDs []string,
	limit, offset int,
) ([]hitRow, error) {
	hits := make([]hitRow, 0, limit)
	err := s.st.BunDB().RunInTx(ctx, nil, func(ctx context.Context, tx bun.Tx) error {
		// Keep the background exact scan to a couple of cores so a slow
		// ultra-common query cannot starve live searches or the HTTP worker.
		// WHY a transaction: SET LOCAL scopes the worker cap to this one query
		// instead of mutating the pooled connection's session settings.
		if _, err := tx.ExecContext(ctx, "SET LOCAL max_parallel_workers_per_gather = 2"); err != nil {
			return err
		}
		return tx.NewSelect().
			TableExpr("search_messages").
			ColumnExpr("message_id").
			ColumnExpr("pdb.score(message_id) AS score").
			Where("text @@@ ?", query).
			Where("deleted_at IS NULL").
			Where("room_id = ANY(?)", pgdialect.Array(roomIDs)).
			OrderExpr("pdb.score(message_id) DESC").
			Limit(int64(limit)).
			Offset(int64(offset)).
			Scan(ctx, &hits)
	})
	return hits, err
}

func (s *Service) cachedRanked(key string) ([]hitRow, bool) {
	now := time.Now()
	s.rankMu.Lock()
	defer s.rankMu.Unlock()
	entry, ok := s.rankCache[key]
	if !ok {
		return nil, false
	}
	if now.After(entry.expiresAt) {
		delete(s.rankCache, key)
		return nil, false
	}
	return entry.hits, true
}

// startRankedSearch runs the exact BM25 Top-K query under a short-lived cache
// and single-flight key. Only one ranked scan runs in the background at a time;
// a caller that waits past rankedSearchBudget falls back locally without
// cancelling it, so subsequent calls hit the exact ranked page.
func (s *Service) startRankedSearch(
	key string,
	ctx context.Context,
	query string,
	roomIDs []string,
	limit, offset int,
) *rankedFlight {
	s.rankMu.Lock()
	if flight, ok := s.rankFlights[key]; ok {
		s.rankMu.Unlock()
		return flight
	}
	if len(s.rankFlights) >= maxRankedFlights {
		s.rankMu.Unlock()
		return nil
	}
	flight := &rankedFlight{done: make(chan struct{})}
	s.rankFlights[key] = flight
	s.rankMu.Unlock()

	bgCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), searchBudget)
	rooms := append([]string(nil), roomIDs...)
	go func() {
		defer cancel()
		hits, err := s.rankedHits(bgCtx, query, rooms, limit, offset)
		flight.hits, flight.err = hits, err
		now := time.Now()
		deadline, hasDeadline := bgCtx.Deadline()
		valid := err == nil && (!hasDeadline || now.Before(deadline))
		s.rankMu.Lock()
		if valid {
			if len(s.rankCache) >= rankedCacheMax {
				for k, entry := range s.rankCache {
					if now.After(entry.expiresAt) {
						delete(s.rankCache, k)
					}
				}
				if len(s.rankCache) >= rankedCacheMax {
					clear(s.rankCache)
				}
			}
			s.rankCache[key] = rankedCacheEntry{hits: hits, expiresAt: now.Add(rankedCacheTTL)}
		}
		delete(s.rankFlights, key)
		s.rankMu.Unlock()
		close(flight.done)
	}()
	return flight
}

// unrankedHits returns a bounded matching window without ordering the entire
// match set, then computes BM25 scores only for the selected page rows.
// WHY compute scores for the page only: BM25 ranking is the expensive part;
// once a bounded matching window is chosen, scoring its 26 rows is cheap and
// keeps the API response's score field meaningful without rescanning 100m docs.
func (s *Service) unrankedHits(
	ctx context.Context,
	query string,
	roomIDs []string,
	limit, offset int,
) ([]hitRow, error) {
	// Fast path: scan a small global matching window without the expensive
	// room term-set pushdown, then enforce room visibility in app code (still
	// page-safe: no unjoined room data leaves this method). If the caller's
	// joined rooms are sparse in this window, fall back to the filtered scan.
	//
	// WHY: a caller in hundreds of rooms creates a huge Tantivy term-set
	// filter, which is costly even when only a page of hits is needed. The
	// unfiltered window is tiny; application filtering stays authoritative
	// because no message or room ID is returned before the room allow-list
	// check. BM25 scores are computed only for the final page IDs.
	candidateLimit := max(256, (offset+limit)*4)
	candidateLimit = min(candidateLimit, 4096)
	type candidateRow struct {
		MessageID string `bun:"message_id"`
		RoomID    string `bun:"room_id"`
	}
	candidates := make([]candidateRow, 0, candidateLimit)
	err := s.st.BunDB().NewSelect().
		TableExpr("search_messages").
		ColumnExpr("message_id").
		ColumnExpr("room_id").
		Where("text @@@ ?", query).
		Where("deleted_at IS NULL").
		Limit(int64(candidateLimit)).
		Scan(ctx, &candidates)
	if err != nil {
		return nil, err
	}
	allowed := make(map[string]struct{}, len(roomIDs))
	for _, id := range roomIDs {
		allowed[id] = struct{}{}
	}
	visible := make([]candidateRow, 0, min(limit, len(candidates)))
	for _, row := range candidates {
		if _, ok := allowed[row.RoomID]; !ok {
			continue
		}
		visible = append(visible, row)
	}
	if len(visible) < offset+limit {
		ids := make([]string, 0, limit)
		err := s.st.BunDB().NewSelect().
			TableExpr("search_messages").
			ColumnExpr("message_id").
			Where("text @@@ ?", query).
			Where("deleted_at IS NULL").
			Where("room_id = ANY(?)", pgdialect.Array(roomIDs)).
			Limit(int64(limit)).
			Offset(int64(offset)).
			Scan(ctx, &ids)
		if err != nil || len(ids) == 0 {
			return []hitRow{}, err
		}
		visible = visible[:0]
		for _, id := range ids {
			visible = append(visible, candidateRow{MessageID: id})
		}
	} else {
		visible = visible[offset : offset+limit]
	}
	ids := make([]string, len(visible))
	for i, row := range visible {
		ids[i] = row.MessageID
	}
	scored := make([]hitRow, 0, len(ids))
	err = s.st.BunDB().NewSelect().
		TableExpr("search_messages").
		ColumnExpr("message_id").
		ColumnExpr("pdb.score(message_id) AS score").
		Where("message_id = ANY(?)", pgdialect.Array(ids)).
		Where("text @@@ ?", query).
		Scan(ctx, &scored)
	if err != nil {
		return nil, err
	}
	scores := make(map[string]float64, len(scored))
	for _, row := range scored {
		scores[row.MessageID] = row.Score
	}
	hits := make([]hitRow, 0, len(ids))
	for _, id := range ids {
		hits = append(hits, hitRow{MessageID: id, Score: scores[id]})
	}
	sort.SliceStable(hits, func(i, j int) bool {
		if hits[i].Score != hits[j].Score {
			return hits[i].Score > hits[j].Score
		}
		return hits[i].MessageID < hits[j].MessageID
	})
	return hits, nil
}

func encodeCursor(offset int) string {
	return base64.RawURLEncoding.EncodeToString([]byte("o:" + strconv.Itoa(offset)))
}

func decodeCursor(raw string) (int, error) {
	if raw == "" {
		return 0, nil
	}
	b, err := base64.RawURLEncoding.DecodeString(raw)
	if err != nil || !strings.HasPrefix(string(b), "o:") {
		return 0, fmt.Errorf("bad cursor")
	}
	n, err := strconv.Atoi(strings.TrimPrefix(string(b), "o:"))
	if err != nil || n < 0 {
		return 0, fmt.Errorf("bad cursor")
	}
	return n, nil
}

func isQuerySyntaxError(err error) bool {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) {
		// ParadeDB reports malformed query strings as XX000/internal errors;
		// syntax/data errors are also clearly client errors.
		if pgErr.Code == "22P02" || pgErr.Code == "22023" || pgErr.Code == "42601" {
			return true
		}
		lowerMsg := strings.ToLower(pgErr.Message)
		if strings.Contains(lowerMsg, "query") && strings.Contains(lowerMsg, "parse") {
			return true
		}
		// Wildcards like `*` expand to every indexed field; ParadeDB rejects
		// that at query time because non-fast fields cannot carry weights.
		if strings.Contains(lowerMsg, "schemaerror") || strings.Contains(lowerMsg, "weight should be constructable") || strings.Contains(lowerMsg, "not a fast field") {
			return true
		}
	}
	msg := strings.ToLower(err.Error())
	return strings.Contains(msg, "query parse") || strings.Contains(msg, "syntax error")
}

// makeSnippet returns a compact plain-text excerpt around the first matching
// keyword (rune-safe for Japanese and emoji), capped at ~220 runes.
func makeSnippet(text, query string) string {
	clean := strings.Join(strings.Fields(text), " ")
	if clean == "" {
		return ""
	}
	runes := []rune(clean)
	const window = 220
	if len(runes) <= window {
		return clean
	}
	lower := strings.ToLower(clean)
	idx := -1
	for _, term := range strings.Fields(query) {
		t := strings.ToLower(strings.Trim(term, `"`))
		if t == "" {
			continue
		}
		if byteIdx := strings.Index(lower, t); byteIdx >= 0 {
			runeIdx := utf8.RuneCountInString(lower[:byteIdx])
			if idx < 0 || runeIdx < idx {
				idx = runeIdx
			}
		}
	}
	start := 0
	if idx > 60 {
		start = idx - 60
	}
	end := start + window
	if end > len(runes) {
		end = len(runes)
		start = max(0, end-window)
	}
	s := strings.TrimSpace(string(runes[start:end]))
	if start > 0 {
		s = "…" + s
	}
	if end < len(runes) {
		s = s + "…"
	}
	return s
}
