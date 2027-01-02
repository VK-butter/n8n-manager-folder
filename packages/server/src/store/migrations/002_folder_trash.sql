CREATE TABLE deleted_folders (
  seq INTEGER PRIMARY KEY, -- the order of the deletes
  id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  parent_id TEXT NULL, -- may be gone too
  sort_order INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  deleted_at TEXT NOT NULL,
  deleted_by TEXT NOT NULL
);

-- What was directly in the folder and that nobody has moved since. Moving it takes it off this list.
CREATE TABLE deleted_folder_items (
  folder_id TEXT NOT NULL REFERENCES deleted_folders(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL CHECK (item_type IN ('folder', 'workflow')),
  item_id TEXT NOT NULL,
  PRIMARY KEY (folder_id, item_type, item_id)
);

CREATE INDEX idx_deleted_folder_items_item ON deleted_folder_items(item_type, item_id);
