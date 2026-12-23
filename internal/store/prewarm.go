package store

import "context"

var bm25Indexes = []string{
	"search_messages_bm25",
	"search_tasks_bm25",
}

// PrewarmBM25 loads the ParadeDB BM25 indexes into shared_buffers via
// pg_prewarm. Missing optional indexes are skipped; the call blocks until the
// pages are warmed, so callers should run it asynchronously on startup.
//
// WHY async pg_prewarm: warming is a few GB of index reads and must not delay
// readiness/health checks or seed startup. Queries remain correct without it;
// prewarming only removes cold first-search latency. pg_prewarm is used instead
// of a fake search because it touches index pages without changing query stats
// or requiring auth/room context.
func (s *Store) PrewarmBM25(ctx context.Context) error {
	for _, index := range bm25Indexes {
		var blocks int64
		err := s.Pool.QueryRow(ctx, `
			SELECT CASE WHEN to_regclass($1) IS NULL THEN 0
				ELSE pg_prewarm(to_regclass($1)) END`, index).Scan(&blocks)
		if err != nil {
			return err
		}
	}
	return nil
}
