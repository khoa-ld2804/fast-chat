-- ListRooms paginates by (last_activity_at DESC, id DESC) per docs/02.
CREATE INDEX rooms_activity_idx ON rooms (last_activity_at DESC, id DESC);
CREATE INDEX rooms_workspace_activity_idx ON rooms (workspace_id, last_activity_at DESC, id DESC);
