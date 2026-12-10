CREATE TABLE workspace_sessions (
    workspace_path TEXT PRIMARY KEY,
    workspace_name TEXT NOT NULL,
    tabs_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE INDEX idx_workspace_sessions_updated_at
ON workspace_sessions(updated_at DESC, workspace_path ASC);
