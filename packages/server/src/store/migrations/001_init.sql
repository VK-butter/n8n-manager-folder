CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS folders (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  parent_id TEXT NULL REFERENCES folders(id),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_folders_parent_id ON folders(parent_id);

CREATE TABLE IF NOT EXISTS workflow_assignments (
  workflow_id TEXT PRIMARY KEY,
  folder_id TEXT NOT NULL REFERENCES folders(id),
  assigned_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_workflow_assignments_folder_id ON workflow_assignments(folder_id);

CREATE TABLE IF NOT EXISTS pins (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  target_type TEXT NOT NULL CHECK (target_type IN ('folder', 'workflow')),
  target_id TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  UNIQUE (user_id, target_type, target_id)
);

CREATE INDEX IF NOT EXISTS idx_pins_user_id_sort ON pins(user_id, sort_order);

CREATE TABLE IF NOT EXISTS smart_groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  icon TEXT NULL,
  rule_json TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
