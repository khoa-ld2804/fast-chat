package store

import "context"

var bm25Indexes = []string{
	"search_messages_bm25",
	"search_tasks_bm25",
}

// PrewarmBM25 loads the ParadeDB BM25 indexes into shared_buffers via
// pg_prewarm. Missing optional indexes are skipped; the call blocks until the
// pages are warmed, so callers should run it asynchronously on startup.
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
