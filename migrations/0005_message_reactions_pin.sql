-- Message reactions and pinning (additive).
ALTER TABLE messages ADD COLUMN pinned boolean NOT NULL DEFAULT false;

CREATE TABLE message_reactions (
    message_id text NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
    user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    emoji text NOT NULL CHECK (octet_length(emoji) BETWEEN 1 AND 64),
    created_at timestamptz NOT NULL,
    PRIMARY KEY (message_id, user_id, emoji)
);
