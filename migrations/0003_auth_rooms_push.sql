-- Auth completion (ceremonies, OIDC state, passkeys, step-up audit), room membership
-- idempotency, and push tokens. Additive only.

-- Short-lived single-use ceremonies (TOTP enrollment, MFA challenges, WebAuthn
-- registration/assertion, OIDC state, one-time auth codes). The primary key is the
-- SHA-256 hash of the opaque token handed to clients; raw tokens are never stored.
CREATE TABLE auth_ceremonies (
    id_hash bytea PRIMARY KEY,
    kind text NOT NULL,
    user_id text NOT NULL DEFAULT '',
    session_id text NOT NULL DEFAULT '',
    payload jsonb NOT NULL DEFAULT '{}',
    attempts smallint NOT NULL DEFAULT 0,
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL
);
CREATE INDEX auth_ceremonies_expires_idx ON auth_ceremonies (expires_at);

-- Room creation idempotency: one accepted CreateRoom per session+client_request_id
-- within the dedupe window. Rows store the serialized Room response.
CREATE TABLE room_requests (
    session_id text NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
    client_request_id text NOT NULL,
    request_hash bytea NOT NULL,
    room_id text NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL,
    PRIMARY KEY (session_id, client_request_id)
);
CREATE INDEX room_requests_created_idx ON room_requests (created_at);

-- Soft archive marker when the last member leaves a room (docs/10 §3.2).
ALTER TABLE rooms ADD COLUMN archived_at timestamptz;
