CREATE TABLE IF NOT EXISTS tabs (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    tool_id TEXT NOT NULL,
    mode TEXT NOT NULL,
    position INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS tab_content (
    tab_id TEXT PRIMARY KEY NOT NULL REFERENCES tabs(id) ON DELETE CASCADE,
    input TEXT NOT NULL,
    secondary TEXT NOT NULL,
    output TEXT,
    properties TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tab_groups (
    id TEXT PRIMARY KEY NOT NULL,
    position INTEGER NOT NULL,
    active_id TEXT NOT NULL REFERENCES tabs(id)
);

CREATE TABLE IF NOT EXISTS group_tabs (
    group_id TEXT NOT NULL REFERENCES tab_groups(id) ON DELETE CASCADE,
    tab_id TEXT NOT NULL REFERENCES tabs(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    PRIMARY KEY (group_id, tab_id)
);

CREATE TABLE IF NOT EXISTS workspace_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    active_group_id TEXT NOT NULL REFERENCES tab_groups(id) DEFERRABLE INITIALLY DEFERRED,
    split_direction TEXT CHECK (split_direction IN ('horizontal', 'vertical')),
    active_id TEXT NOT NULL REFERENCES tabs(id) DEFERRABLE INITIALLY DEFERRED,
    next_number INTEGER NOT NULL CHECK (next_number >= 2)
);
