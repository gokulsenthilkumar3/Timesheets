-- Schema v4: tasks (to-do list and board). Applied once on top of v3 by db.ts, inside a transaction.
-- A task is what is planned; an entry is time that was worked. entry.task_id links the two.

CREATE TABLE task_status (            -- the columns of the board
  id       INTEGER PRIMARY KEY,
  name     TEXT NOT NULL,
  color    TEXT NOT NULL,
  kind     TEXT NOT NULL CHECK (kind IN ('todo','doing','done')),   -- what the column means, whatever it is called
  position INTEGER NOT NULL
);
INSERT INTO task_status(name,color,kind,position) VALUES ('To do','#94a3b8','todo',1),('In progress','#5aa2ff','doing',2),('Waiting','#f5b84b','todo',3),('Done','#3ecf8e','done',4);

CREATE TABLE task (
  id           INTEGER PRIMARY KEY,
  title        TEXT NOT NULL,
  notes        TEXT,
  status_id    INTEGER NOT NULL REFERENCES task_status(id),
  priority     INTEGER NOT NULL DEFAULT 0 CHECK (priority BETWEEN 0 AND 3),   -- 0 none, 1 low, 2 medium, 3 high
  due_date     TEXT,                    -- YYYY-MM-DD, local
  due_time     TEXT,                    -- HH:MM, local; with a time there is an alert
  remind_at    TEXT,                    -- UTC; the next alert, NULL once it was shown
  estimate_min INTEGER CHECK (estimate_min > 0),
  project_id   INTEGER REFERENCES project(id),
  category_id  INTEGER REFERENCES category(id),
  external_ref TEXT,
  assignee     TEXT,                    -- who does it; NULL = me
  created_by   TEXT,                    -- who asked for it; NULL = me
  is_personal  INTEGER NOT NULL DEFAULT 0 CHECK (is_personal IN (0,1)),       -- never part of the work hours
  my_day       TEXT,                    -- the date it was picked for "My day"
  repeats      TEXT CHECK (repeats IN ('daily','weekdays','weekly','monthly','yearly')),
  repeat_day   INTEGER,                 -- day of the month asked for, so the 31st does not become the 28th for ever
  next_id      INTEGER,                 -- the copy made when a repeating task was completed
  position     REAL NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  completed_at TEXT,
  deleted_at   TEXT
);
CREATE INDEX idx_task_status ON task(status_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_task_remind ON task(remind_at) WHERE remind_at IS NOT NULL;

CREATE TABLE task_tag (
  task_id INTEGER NOT NULL REFERENCES task(id) ON DELETE CASCADE,
  tag_id  INTEGER NOT NULL REFERENCES tag(id)  ON DELETE CASCADE,
  PRIMARY KEY (task_id, tag_id)
);
CREATE TABLE subtask (
  id       INTEGER PRIMARY KEY,
  task_id  INTEGER NOT NULL REFERENCES task(id) ON DELETE CASCADE,
  title    TEXT NOT NULL,
  is_done  INTEGER NOT NULL DEFAULT 0 CHECK (is_done IN (0,1)),
  position INTEGER NOT NULL
);
CREATE INDEX idx_subtask_task ON subtask(task_id);

ALTER TABLE entry ADD COLUMN task_id INTEGER REFERENCES task(id) ON DELETE SET NULL;
CREATE INDEX idx_entry_task ON entry(task_id) WHERE task_id IS NOT NULL;

PRAGMA user_version = 4;
