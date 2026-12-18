-- BM25 message search projection (ParadeDB pg_search). Derived, rebuildable, async from WAL.
CREATE EXTENSION IF NOT EXISTS pg_search;

CREATE TABLE search_messages (
    message_id text PRIMARY KEY,
    room_id text NOT NULL,
    sender_id text NOT NULL,
    created_at timestamptz NOT NULL,
    deleted_at timestamptz,
    text text NOT NULL,
    attachments jsonb
);

CREATE INDEX search_messages_bm25 ON search_messages
    USING paradedb (message_id, text, room_id, sender_id, created_at);
