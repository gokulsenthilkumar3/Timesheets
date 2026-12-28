-- Schema v5: comments and files on tasks. Applied once on top of v4 by db.ts, inside a transaction.
CREATE TABLE task_comment (
  id         INTEGER PRIMARY KEY,
  task_id    INTEGER NOT NULL REFERENCES task(id) ON DELETE CASCADE,
  body       TEXT NOT NULL,
  created_at TEXT NOT NULL,
  edited_at  TEXT
);
CREATE INDEX idx_comment_task ON task_comment(task_id);

-- Files are kept inside the database, so every backup and export is complete. Limits: main/tasks.ts.
CREATE TABLE task_file (
  id         INTEGER PRIMARY KEY,
  task_id    INTEGER NOT NULL REFERENCES task(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  size       INTEGER NOT NULL,
  data       BLOB NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_file_task ON task_file(task_id);

PRAGMA user_version = 5;
