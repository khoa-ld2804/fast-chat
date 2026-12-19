-- Message search projection: Japanese-ready Lindera BM25 index + trigger sync.
-- search_messages remains a derived projection of messages; the trigger keeps
-- incremental app writes in sync and the table is rebuildable at any time.

DROP INDEX IF EXISTS search_messages_bm25;
CREATE INDEX search_messages_bm25 ON search_messages
    USING paradedb (
        (message_id::pdb.literal),
        (text::pdb.lindera(japanese)),
        (room_id::pdb.literal),
        sender_id,
        created_at,
        deleted_at
    );

CREATE OR REPLACE FUNCTION search_messages_sync() RETURNS trigger AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        DELETE FROM search_messages WHERE message_id = OLD.id;
        RETURN OLD;
    END IF;
    INSERT INTO search_messages (message_id, room_id, sender_id, created_at, deleted_at, text, attachments)
    VALUES (NEW.id, NEW.room_id, NEW.sender_id, NEW.created_at, NEW.deleted_at, NEW.text, NEW.attachments)
    ON CONFLICT (message_id) DO UPDATE SET
        room_id = EXCLUDED.room_id,
        sender_id = EXCLUDED.sender_id,
        created_at = EXCLUDED.created_at,
        deleted_at = EXCLUDED.deleted_at,
        text = EXCLUDED.text,
        attachments = EXCLUDED.attachments;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS messages_search_sync ON messages;
CREATE TRIGGER messages_search_sync
    AFTER INSERT OR UPDATE OF text, room_id, sender_id, deleted_at, created_at, attachments OR DELETE ON messages
    FOR EACH ROW EXECUTE FUNCTION search_messages_sync();
