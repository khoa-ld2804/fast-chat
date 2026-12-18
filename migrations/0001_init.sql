-- Core metadata schema (docs/03 §2, docs/12).
-- IDs are application-generated UUIDv7 strings unless a seed row uses a stable slug.

CREATE TABLE users (
    id text PRIMARY KEY,
    handle text NOT NULL UNIQUE,
    display_name text NOT NULL,
    avatar_url text NOT NULL DEFAULT '',
    email text NOT NULL,
    email_verified_at timestamptz,
    team text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL
);
CREATE UNIQUE INDEX users_email_lower_uniq ON users (lower(email));

CREATE TABLE password_credentials (
    user_id text PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    password_hash text NOT NULL,
    updated_at timestamptz NOT NULL
);

CREATE TABLE passkeys (
    id text PRIMARY KEY,
    user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    credential_id bytea UNIQUE NOT NULL,
    public_key bytea NOT NULL,
    sign_count bigint NOT NULL DEFAULT 0,
    transports text[] NOT NULL DEFAULT '{}',
    aaguid bytea,
    backup_eligible boolean NOT NULL DEFAULT false,
    backup_state boolean NOT NULL DEFAULT false,
    name text NOT NULL DEFAULT '',
    cloned_warning_at timestamptz,
    created_at timestamptz NOT NULL,
    last_used_at timestamptz
);
CREATE INDEX passkeys_user_id_idx ON passkeys (user_id);

CREATE TABLE identities (
    provider text NOT NULL,
    subject text NOT NULL,
    user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    email text,
    email_verified boolean NOT NULL DEFAULT false,
    display_name text,
    avatar_url text,
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL,
    PRIMARY KEY (provider, subject)
);
CREATE INDEX identities_user_id_idx ON identities (user_id);

CREATE TABLE totp_credentials (
    user_id text PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    secret_ciphertext bytea NOT NULL,
    key_version smallint NOT NULL DEFAULT 1,
    confirmed_at timestamptz NOT NULL,
    last_used_step bigint NOT NULL DEFAULT 0
);

CREATE TABLE recovery_codes (
    user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    code_hash bytea NOT NULL,
    created_at timestamptz NOT NULL,
    used_at timestamptz,
    PRIMARY KEY (user_id, code_hash)
);

CREATE TABLE email_tokens (
    token_hash bytea PRIMARY KEY,
    user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    purpose smallint NOT NULL, -- 1 verify_email, 2 password_reset
    expires_at timestamptz NOT NULL,
    used_at timestamptz,
    created_at timestamptz NOT NULL
);
CREATE INDEX email_tokens_user_purpose_idx ON email_tokens (user_id, purpose);

CREATE TABLE sessions (
    id text PRIMARY KEY,
    user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    token_hash bytea UNIQUE NOT NULL,        -- SHA-256 of the opaque bearer token
    device_id text NOT NULL,
    device_name text NOT NULL DEFAULT '',
    auth_method smallint NOT NULL DEFAULT 1, -- 1 password, 2 passkey, 3 oidc
    mfa_verified boolean NOT NULL DEFAULT false,
    step_up_at timestamptz,
    created_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL,
    last_used_at timestamptz NOT NULL,
    revoked_at timestamptz,
    superseded_at timestamptz,
    -- Refresh rotation grace: the previous token stays valid until this instant.
    previous_token_hash bytea UNIQUE,
    previous_token_valid_until timestamptz,
    user_agent text NOT NULL DEFAULT '',
    ip inet
);
CREATE INDEX sessions_user_active ON sessions (user_id) WHERE revoked_at IS NULL;
CREATE INDEX sessions_previous_token_idx ON sessions (previous_token_hash) WHERE previous_token_hash IS NOT NULL;

CREATE TABLE auth_audit (
    id text PRIMARY KEY,
    user_id text REFERENCES users (id) ON DELETE SET NULL,
    session_id text,
    event text NOT NULL,
    ip_prefix inet,
    created_at timestamptz NOT NULL
);
CREATE INDEX auth_audit_user_time ON auth_audit (user_id, created_at DESC);

CREATE TABLE rooms (
    id text PRIMARY KEY,
    kind smallint NOT NULL CHECK (kind BETWEEN 1 AND 4), -- 1 GROUP, 2 DIRECT, 3 FORUM, 4 DOCUMENT
    name text NOT NULL,
    topic text NOT NULL DEFAULT '',
    owner_id text NOT NULL REFERENCES users (id),
    direct_key text UNIQUE,                             -- set for DIRECT rooms
    last_seq bigint NOT NULL DEFAULT 0,
    last_activity_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL
);

CREATE TABLE room_members (
    room_id text NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
    user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    role smallint NOT NULL DEFAULT 1, -- 1 member, 2 admin, 3 owner
    joined_at timestamptz NOT NULL,
    PRIMARY KEY (room_id, user_id)
);
CREATE INDEX room_members_user_idx ON room_members (user_id);

CREATE TABLE read_states (
    room_id text NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
    user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    last_read_seq bigint NOT NULL,
    updated_at timestamptz NOT NULL,
    PRIMARY KEY (room_id, user_id)
);

CREATE TABLE messages (
    id text PRIMARY KEY,
    room_id text NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
    room_seq bigint NOT NULL,
    sender_id text NOT NULL REFERENCES users (id),
    client_message_id text NOT NULL,
    kind smallint NOT NULL DEFAULT 1,
    text text NOT NULL DEFAULT '',
    attachments jsonb NOT NULL DEFAULT '[]',
    reply_to_message_id text REFERENCES messages (id),
    created_at timestamptz NOT NULL,
    edited_at timestamptz,
    deleted_at timestamptz,
    UNIQUE (room_id, room_seq),
    UNIQUE (room_id, sender_id, client_message_id)
);
CREATE INDEX messages_room_seq_idx ON messages (room_id, room_seq);
CREATE INDEX messages_reply_to_idx ON messages (reply_to_message_id) WHERE reply_to_message_id IS NOT NULL;

CREATE TABLE attachments (
    id text PRIMARY KEY,
    uploader_id text NOT NULL REFERENCES users (id),
    room_id text REFERENCES rooms (id),
    purpose smallint NOT NULL DEFAULT 1, -- 1 message attachment, 2 emoji, 3 sticker, 4 pack icon
    object_key text NOT NULL,
    filename text NOT NULL,
    content_type text NOT NULL,
    size bigint NOT NULL,
    status smallint NOT NULL DEFAULT 1, -- 1 pending, 2 ready, 3 deleted
    created_at timestamptz NOT NULL,
    completed_at timestamptz
);
CREATE INDEX attachments_room_idx ON attachments (room_id);

CREATE TABLE push_tokens (
    token text PRIMARY KEY,
    user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    platform smallint NOT NULL,
    device_id text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL
);

CREATE TABLE documents (
    room_id text PRIMARY KEY REFERENCES rooms (id) ON DELETE CASCADE,
    title text NOT NULL DEFAULT '',
    body_markdown text NOT NULL DEFAULT '',
    revision bigint NOT NULL DEFAULT 1,
    updated_by text REFERENCES users (id),
    updated_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL
);

CREATE TABLE user_preferences (
    user_id text PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    schema_version smallint NOT NULL DEFAULT 1,
    appearance jsonb NOT NULL CHECK (jsonb_typeof(appearance) = 'object'),
    version bigint NOT NULL DEFAULT 1,
    last_request_id text NOT NULL,
    last_request_hash bytea NOT NULL,
    updated_at timestamptz NOT NULL
);

CREATE TABLE forum_posts (
    id text PRIMARY KEY,
    room_id text NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
    room_seq bigint NOT NULL,
    author_id text NOT NULL REFERENCES users (id),
    client_post_id text NOT NULL,
    title text NOT NULL,
    body text NOT NULL,
    tags text[] NOT NULL DEFAULT '{}',
    score bigint NOT NULL DEFAULT 0,
    upvotes integer NOT NULL DEFAULT 0,
    downvotes integer NOT NULL DEFAULT 0,
    comment_count integer NOT NULL DEFAULT 0,
    pinned boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL,
    edited_at timestamptz,
    deleted_at timestamptz,
    UNIQUE (room_id, room_seq),
    UNIQUE (room_id, author_id, client_post_id)
);
CREATE INDEX forum_posts_room_seq_idx ON forum_posts (room_id, room_seq);
CREATE INDEX forum_posts_room_score_idx ON forum_posts (room_id, score DESC, created_at DESC);

CREATE TABLE forum_comments (
    id text PRIMARY KEY,
    room_id text NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
    post_id text NOT NULL REFERENCES forum_posts (id) ON DELETE CASCADE,
    room_seq bigint NOT NULL,
    author_id text NOT NULL REFERENCES users (id),
    client_comment_id text NOT NULL,
    parent_comment_id text REFERENCES forum_comments (id) ON DELETE CASCADE,
    depth smallint NOT NULL DEFAULT 1 CHECK (depth BETWEEN 1 AND 8),
    body text NOT NULL,
    score bigint NOT NULL DEFAULT 0,
    upvotes integer NOT NULL DEFAULT 0,
    downvotes integer NOT NULL DEFAULT 0,
    reply_count integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL,
    edited_at timestamptz,
    deleted_at timestamptz,
    UNIQUE (room_id, room_seq),
    UNIQUE (post_id, author_id, client_comment_id)
);
CREATE INDEX forum_comments_post_seq_idx ON forum_comments (post_id, room_seq);
CREATE INDEX forum_comments_parent_idx ON forum_comments (parent_comment_id) WHERE parent_comment_id IS NOT NULL;

CREATE TABLE forum_votes (
    target_type smallint NOT NULL CHECK (target_type IN (1, 2)), -- 1 POST, 2 COMMENT
    target_id text NOT NULL,
    user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    value smallint NOT NULL CHECK (value IN (1, 2)), -- 1 UP, 2 DOWN; NONE = row absent
    updated_at timestamptz NOT NULL,
    PRIMARY KEY (target_type, target_id, user_id)
);
