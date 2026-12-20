-- Prewarm both ParadeDB BM25 indexes into shared_buffers after startup.
CREATE EXTENSION IF NOT EXISTS pg_prewarm;
