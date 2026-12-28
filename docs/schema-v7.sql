-- Schema v7: a plan next to the log, and goals for the year. Applied once on top of v6 by db.ts.

CREATE TABLE plan_block (             -- time set aside on a day; never counts as worked
  id          INTEGER PRIMARY KEY,
  local_date  TEXT NOT NULL,
  start_min   INTEGER NOT NULL CHECK (start_min >= 0),                          -- minutes since local midnight, so a plan never shifts with the time zone
  end_min     INTEGER NOT NULL CHECK (end_min > start_min AND end_min <= 1440),
  title       TEXT NOT NULL,          -- for a task: its title when it was planned; the task's own title is shown
  task_id     INTEGER REFERENCES task(id) ON DELETE CASCADE,
  project_id  INTEGER REFERENCES project(id),
  category_id INTEGER REFERENCES category(id),
  created_at  TEXT NOT NULL
);
CREATE INDEX idx_plan_date ON plan_block(local_date);
CREATE INDEX idx_plan_task ON plan_block(task_id) WHERE task_id IS NOT NULL;

CREATE TABLE goal (
  id          INTEGER PRIMARY KEY,
  year        INTEGER NOT NULL,
  title       TEXT NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('hours','achievements','percent')), -- hours and achievements are counted from the log; percent is set by hand
  target      REAL NOT NULL CHECK (target > 0),
  progress    REAL NOT NULL DEFAULT 0,                                          -- only for percent
  project_id  INTEGER REFERENCES project(id),                                   -- count only this project / category
  category_id INTEGER REFERENCES category(id),
  created_at  TEXT NOT NULL
);
CREATE INDEX idx_goal_year ON goal(year);

PRAGMA user_version = 7;
