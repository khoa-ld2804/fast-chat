-- Project management v1 (docs/13): projects, members, sections, labels, tasks,
-- checklist, comments, attachment bindings, links, activity, notifications,
-- audit, idempotency, message task refs, and the trigger-synced task search projection.

CREATE TABLE projects (
    id text PRIMARY KEY,
    workspace_id text NOT NULL REFERENCES workspaces (id),
    key text NOT NULL,
    name text NOT NULL,
    description_markdown text NOT NULL DEFAULT '',
    visibility smallint NOT NULL DEFAULT 1 CHECK (visibility IN (1, 2)), -- 1 WORKSPACE, 2 PRIVATE
    lead_id text NOT NULL REFERENCES users (id),
    status smallint NOT NULL DEFAULT 1 CHECK (status IN (1, 2)),          -- 1 ACTIVE, 2 ARCHIVED
    activity_seq bigint NOT NULL DEFAULT 0,
    version bigint NOT NULL DEFAULT 1,
    created_by text NOT NULL REFERENCES users (id),
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL,
    archived_at timestamptz,
    deleted_at timestamptz
);
CREATE UNIQUE INDEX projects_ws_key_uniq ON projects (workspace_id, lower(key)) WHERE deleted_at IS NULL;
CREATE INDEX projects_ws_active ON projects (workspace_id, updated_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX projects_ws_status ON projects (workspace_id, status, updated_at DESC) WHERE deleted_at IS NULL;

CREATE TABLE project_members (
    project_id text NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
    user_id text NOT NULL REFERENCES users (id),
    role smallint NOT NULL CHECK (role IN (1, 2, 3)), -- 1 VIEWER, 2 EDITOR, 3 LEAD
    joined_at timestamptz NOT NULL,
    PRIMARY KEY (project_id, user_id)
);
CREATE INDEX project_members_user_idx ON project_members (user_id, project_id);

CREATE TABLE project_sections (
    id text PRIMARY KEY,
    project_id text NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
    name text NOT NULL,
    kind smallint NOT NULL CHECK (kind IN (1, 2, 3)), -- 1 TODO, 2 IN_PROGRESS, 3 DONE
    rank text COLLATE "C" NOT NULL,
    version bigint NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL
);
CREATE UNIQUE INDEX project_sections_name_uniq ON project_sections (project_id, lower(name));
CREATE INDEX project_sections_order ON project_sections (project_id, rank);

CREATE TABLE project_labels (
    id text PRIMARY KEY,
    project_id text NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
    name text NOT NULL,
    tone smallint NOT NULL DEFAULT 1 CHECK (tone IN (1, 2, 3, 4, 5)),
    version bigint NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL
);
CREATE UNIQUE INDEX project_labels_name_uniq ON project_labels (project_id, lower(name));
CREATE INDEX project_labels_project ON project_labels (project_id, name);

CREATE TABLE project_tasks (
    id text PRIMARY KEY,
    project_id text NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
    section_id text NOT NULL REFERENCES project_sections (id),
    number bigint NOT NULL,
    title text NOT NULL,
    description_markdown text NOT NULL DEFAULT '',
    assignee_id text REFERENCES users (id),
    priority smallint NOT NULL DEFAULT 0 CHECK (priority BETWEEN 0 AND 4),
    due_date date,
    rank text COLLATE "C" NOT NULL,
    completed_at timestamptz,
    version bigint NOT NULL DEFAULT 1,
    created_by text NOT NULL REFERENCES users (id),
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL,
    deleted_at timestamptz,
    client_task_id text,
    client_task_hash bytea
);
CREATE UNIQUE INDEX project_tasks_number_uniq ON project_tasks (project_id, number);
CREATE UNIQUE INDEX project_tasks_client_id_uniq ON project_tasks (project_id, client_task_id) WHERE client_task_id IS NOT NULL;
CREATE INDEX project_tasks_board ON project_tasks (section_id, rank) WHERE deleted_at IS NULL;
CREATE INDEX project_tasks_project_updated ON project_tasks (project_id, updated_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX project_tasks_assignee ON project_tasks (assignee_id, completed_at) WHERE deleted_at IS NULL AND assignee_id IS NOT NULL;
CREATE INDEX project_tasks_due ON project_tasks (project_id, due_date) WHERE deleted_at IS NULL;
CREATE INDEX project_tasks_project_rank ON project_tasks (project_id, rank) WHERE deleted_at IS NULL;

CREATE TABLE project_task_labels (
    task_id text NOT NULL REFERENCES project_tasks (id) ON DELETE CASCADE,
    label_id text NOT NULL REFERENCES project_labels (id) ON DELETE CASCADE,
    PRIMARY KEY (task_id, label_id)
);
CREATE INDEX project_task_labels_label ON project_task_labels (label_id);

CREATE TABLE project_task_watchers (
    task_id text NOT NULL REFERENCES project_tasks (id) ON DELETE CASCADE,
    user_id text NOT NULL REFERENCES users (id),
    created_at timestamptz NOT NULL,
    PRIMARY KEY (task_id, user_id)
);
CREATE INDEX project_task_watchers_user ON project_task_watchers (user_id, task_id);

CREATE TABLE project_checklist_items (
    id text PRIMARY KEY,
    task_id text NOT NULL REFERENCES project_tasks (id) ON DELETE CASCADE,
    text text NOT NULL,
    done boolean NOT NULL DEFAULT false,
    rank text COLLATE "C" NOT NULL,
    version bigint NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL
);
CREATE INDEX project_checklist_task ON project_checklist_items (task_id, rank);

CREATE TABLE project_comments (
    id text PRIMARY KEY,
    task_id text NOT NULL REFERENCES project_tasks (id) ON DELETE CASCADE,
    author_id text NOT NULL REFERENCES users (id),
    client_comment_id text NOT NULL,
    body_markdown text NOT NULL,
    client_comment_hash bytea,
    version bigint NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL,
    edited_at timestamptz,
    deleted_at timestamptz,
    UNIQUE (task_id, author_id, client_comment_id)
);
CREATE INDEX project_comments_task_time ON project_comments (task_id, created_at, id);

CREATE TABLE project_task_attachments (
    task_id text NOT NULL REFERENCES project_tasks (id) ON DELETE CASCADE,
    attachment_id text NOT NULL REFERENCES attachments (id),
    added_by text REFERENCES users (id),
    created_at timestamptz NOT NULL,
    PRIMARY KEY (task_id, attachment_id)
);
CREATE INDEX project_task_attachments_attachment ON project_task_attachments (attachment_id);

CREATE TABLE project_task_links (
    id text PRIMARY KEY,
    task_id text NOT NULL REFERENCES project_tasks (id) ON DELETE CASCADE,
    kind smallint NOT NULL CHECK (kind BETWEEN 1 AND 5),
    ref_id text,
    url text,
    created_by text NOT NULL REFERENCES users (id),
    created_at timestamptz NOT NULL
);
CREATE UNIQUE INDEX project_task_links_ref_uniq ON project_task_links (task_id, kind, ref_id) WHERE ref_id IS NOT NULL;
CREATE INDEX project_task_links_task ON project_task_links (task_id, created_at, id);

CREATE TABLE project_activity (
    project_id text NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
    seq bigint NOT NULL,
    actor_id text REFERENCES users (id),
    event_type smallint NOT NULL,
    task_id text,
    comment_id text,
    payload jsonb NOT NULL,
    created_at timestamptz NOT NULL,
    PRIMARY KEY (project_id, seq)
);
CREATE INDEX project_activity_time ON project_activity (project_id, created_at);

CREATE TABLE notifications (
    id text PRIMARY KEY,
    user_id text NOT NULL REFERENCES users (id),
    workspace_id text NOT NULL,
    kind smallint NOT NULL CHECK (kind BETWEEN 1 AND 5),
    project_id text,
    task_id text,
    comment_id text,
    actor_id text,
    created_at timestamptz NOT NULL,
    read_at timestamptz,
    version bigint NOT NULL DEFAULT 1
);
CREATE INDEX notifications_unread ON notifications (user_id, read_at, created_at DESC);
CREATE INDEX notifications_ws ON notifications (user_id, workspace_id, created_at DESC);
CREATE INDEX notifications_user_time ON notifications (user_id, created_at DESC, id DESC);

CREATE TABLE pm_audit (
    id bigserial PRIMARY KEY,
    workspace_id text NOT NULL,
    project_id text,
    actor_id text REFERENCES users (id),
    event text NOT NULL,
    target_type text,
    target_id text,
    ip_prefix inet,
    created_at timestamptz NOT NULL
);
CREATE INDEX pm_audit_ws_time ON pm_audit (workspace_id, created_at DESC);
CREATE INDEX pm_audit_project_time ON pm_audit (project_id, created_at DESC);

CREATE TABLE pm_idempotency (
    user_id text NOT NULL,
    key text NOT NULL,
    rpc text NOT NULL,
    request_hash bytea NOT NULL,
    response bytea NOT NULL,
    created_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL,
    PRIMARY KEY (user_id, key)
);
CREATE INDEX pm_idempotency_expires ON pm_idempotency (expires_at);

CREATE TABLE message_task_refs (
    message_id text NOT NULL REFERENCES messages (id) ON DELETE CASCADE,
    task_id text NOT NULL REFERENCES project_tasks (id) ON DELETE CASCADE,
    PRIMARY KEY (message_id, task_id)
);
CREATE INDEX message_task_refs_task ON message_task_refs (task_id);

-- Task search projection (derived, trigger-synced in the write transaction).
CREATE TABLE search_tasks (
    task_id text PRIMARY KEY,
    project_id text NOT NULL,
    workspace_id text NOT NULL,
    visibility smallint NOT NULL,
    title text NOT NULL,
    description_markdown text NOT NULL DEFAULT '',
    label_names text[] NOT NULL DEFAULT '{}',
    updated_at timestamptz NOT NULL,
    deleted_at timestamptz
);
CREATE INDEX search_tasks_bm25 ON search_tasks
    USING paradedb (
        (task_id::pdb.literal),
        (title::pdb.lindera(japanese)),
        (description_markdown::pdb.lindera(japanese)),
        (project_id::pdb.literal),
        workspace_id,
        visibility,
        updated_at,
        deleted_at
    );
CREATE INDEX search_tasks_project ON search_tasks (project_id, task_id);

CREATE OR REPLACE FUNCTION search_tasks_sync() RETURNS trigger AS $$
DECLARE
    v_project_id text;
    v_workspace_id text;
    v_visibility smallint;
    v_label_names text[];
BEGIN
    IF TG_OP = 'DELETE' THEN
        DELETE FROM search_tasks WHERE task_id = OLD.id;
        RETURN OLD;
    END IF;
    v_project_id := NEW.project_id;
    SELECT workspace_id, visibility INTO v_workspace_id, v_visibility
    FROM projects WHERE id = v_project_id;
    SELECT COALESCE(array_agg(l.name ORDER BY l.name), '{}') INTO v_label_names
    FROM project_task_labels tl JOIN project_labels l ON l.id = tl.label_id
    WHERE tl.task_id = NEW.id;
    INSERT INTO search_tasks (task_id, project_id, workspace_id, visibility, title,
                              description_markdown, label_names, updated_at, deleted_at)
    VALUES (NEW.id, NEW.project_id, COALESCE(v_workspace_id, ''), COALESCE(v_visibility, 1),
            NEW.title, NEW.description_markdown, COALESCE(v_label_names, '{}'), NEW.updated_at, NEW.deleted_at)
    ON CONFLICT (task_id) DO UPDATE SET
        project_id = EXCLUDED.project_id,
        workspace_id = EXCLUDED.workspace_id,
        visibility = EXCLUDED.visibility,
        title = EXCLUDED.title,
        description_markdown = EXCLUDED.description_markdown,
        label_names = EXCLUDED.label_names,
        updated_at = EXCLUDED.updated_at,
        deleted_at = EXCLUDED.deleted_at;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER project_tasks_search_sync
    AFTER INSERT OR UPDATE OF title, description_markdown, deleted_at, project_id, updated_at OR DELETE ON project_tasks
    FOR EACH ROW EXECUTE FUNCTION search_tasks_sync();

CREATE OR REPLACE FUNCTION search_tasks_labels_sync() RETURNS trigger AS $$
DECLARE
    v_task_id text;
BEGIN
    v_task_id := COALESCE(NEW.task_id, OLD.task_id);
    UPDATE search_tasks SET label_names = COALESCE((
        SELECT array_agg(l.name ORDER BY l.name)
        FROM project_task_labels tl JOIN project_labels l ON l.id = tl.label_id
        WHERE tl.task_id = v_task_id
    ), '{}') WHERE task_id = v_task_id;
    RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER project_task_labels_search_sync
    AFTER INSERT OR DELETE ON project_task_labels
    FOR EACH ROW EXECUTE FUNCTION search_tasks_labels_sync();

CREATE OR REPLACE FUNCTION search_tasks_label_rename_sync() RETURNS trigger AS $$
BEGIN
    UPDATE search_tasks st SET label_names = COALESCE((
        SELECT array_agg(l.name ORDER BY l.name)
        FROM project_task_labels tl JOIN project_labels l ON l.id = tl.label_id
        WHERE tl.task_id = st.task_id
    ), '{}')
    WHERE st.task_id IN (SELECT task_id FROM project_task_labels WHERE label_id = NEW.id);
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER project_labels_search_sync
    AFTER UPDATE OF name ON project_labels
    FOR EACH ROW EXECUTE FUNCTION search_tasks_label_rename_sync();

CREATE OR REPLACE FUNCTION search_tasks_project_sync() RETURNS trigger AS $$
BEGIN
    UPDATE search_tasks SET workspace_id = NEW.workspace_id, visibility = NEW.visibility
    WHERE project_id = NEW.id;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER projects_search_tasks_sync
    AFTER UPDATE OF workspace_id, visibility ON projects
    FOR EACH ROW EXECUTE FUNCTION search_tasks_project_sync();
