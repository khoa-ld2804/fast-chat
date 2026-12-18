-- Multi-workspace/company directory: workspaces, memberships, per-user active
-- workspace, and room ownership by workspace. Additive only.
CREATE TABLE workspaces (
    id text PRIMARY KEY,
    name text NOT NULL,
    initials text NOT NULL,
    tone text NOT NULL DEFAULT 'accent',
    domain text NOT NULL UNIQUE,
    invite_code text NOT NULL UNIQUE,
    owner_id text NOT NULL REFERENCES users (id),
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL
);

CREATE TABLE workspace_members (
    workspace_id text NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    role text NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'admin', 'owner')),
    joined_at timestamptz NOT NULL,
    PRIMARY KEY (workspace_id, user_id)
);
CREATE INDEX workspace_members_user_idx ON workspace_members (user_id);

-- Last explicitly selected workspace per user (workspace switching persists).
CREATE TABLE user_workspaces (
    user_id text PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    workspace_id text NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    updated_at timestamptz NOT NULL
);

-- Legacy single-workspace rooms keep working unassigned until backfilled by seed.
-- Deleting a workspace detaches rooms rather than destroying chat history.
ALTER TABLE rooms ADD COLUMN workspace_id text REFERENCES workspaces (id) ON DELETE SET NULL;
CREATE INDEX rooms_workspace_idx ON rooms (workspace_id, id);
