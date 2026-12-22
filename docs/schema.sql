-- Timesheets: SQLite schema v1 (local, single user, private)
-- Conventions: ids = INTEGER PK; timestamps = UTC ISO-8601 TEXT; local_date = user's local YYYY-MM-DD
-- (stored separately so a day never shifts when timezone/DST changes); durations in whole minutes.
PRAGMA foreign_keys = ON;
PRAGMA user_version = 1;

CREATE TABLE project (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  client      TEXT,                       -- company / team (useful when switching jobs)
  color       TEXT,
  is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0,1)),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE category (               -- Dev, Review, Meeting, Learning, Support, Planning, Docs...
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  color       TEXT,
  is_billable INTEGER NOT NULL DEFAULT 0,
  is_archived INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE source (                 -- where the work was tracked: AzureDevOps, GrowthTrack, Teams, OneNote...
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  url_pattern TEXT,                     -- optional, e.g. https://dev.azure.com/org/proj/_workitems/edit/{ref}
  is_archived INTEGER NOT NULL DEFAULT 0
);

-- One row per working day: the check-in / check-out envelope.
CREATE TABLE work_day (
  id            INTEGER PRIMARY KEY,
  local_date    TEXT NOT NULL UNIQUE,   -- YYYY-MM-DD
  checkin_at    TEXT,                   -- UTC
  checkout_at   TEXT,                   -- UTC, NULL = still working
  day_type      TEXT NOT NULL DEFAULT 'work' CHECK (day_type IN ('work','leave','holiday','wfh','travel','sick')),
  planned_note  TEXT,                   -- "today I plan to..." typed at check-in
  summary_note  TEXT,                   -- end-of-day reflection typed at check-out
  mood          INTEGER CHECK (mood BETWEEN 1 AND 5),
  checkin_edited  INTEGER NOT NULL DEFAULT 0,  -- 1 if manually corrected (audit honesty)
  checkout_edited INTEGER NOT NULL DEFAULT 0
);

-- Breaks inside a day (lunch etc.); subtracted from net hours.
CREATE TABLE day_break (
  id          INTEGER PRIMARY KEY,
  work_day_id INTEGER NOT NULL REFERENCES work_day(id) ON DELETE CASCADE,
  start_at    TEXT NOT NULL,
  end_at      TEXT,                     -- NULL = on break now
  CHECK (end_at IS NULL OR end_at > start_at)
);

-- The core log. A task entry can be a live timer (end_at NULL) or a manual block.
CREATE TABLE entry (
  id          INTEGER PRIMARY KEY,
  work_day_id INTEGER NOT NULL REFERENCES work_day(id) ON DELETE CASCADE,
  local_date  TEXT NOT NULL,
  start_at    TEXT,                     -- UTC; NULL allowed for "duration only" entries
  end_at      TEXT,                     -- UTC; NULL + start_at set = timer running
  minutes     INTEGER NOT NULL DEFAULT 0 CHECK (minutes >= 0),  -- authoritative duration
  title       TEXT NOT NULL,            -- what I did (one line)
  details     TEXT,                     -- markdown, longer notes
  impact      TEXT,                     -- outcome / result: what changed because of it (review gold)
  project_id  INTEGER REFERENCES project(id),
  category_id INTEGER REFERENCES category(id),
  source_id   INTEGER REFERENCES source(id),
  external_ref TEXT,                    -- ticket/work item id typed by hand, e.g. "AB#1234"
  is_achievement INTEGER NOT NULL DEFAULT 0,  -- star it for review/resume
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at  TEXT                      -- soft delete (undo); purge from Trash
);
CREATE INDEX idx_entry_date    ON entry(local_date) WHERE deleted_at IS NULL;
CREATE INDEX idx_entry_project ON entry(project_id, local_date);
CREATE INDEX idx_entry_ach     ON entry(is_achievement, local_date) WHERE is_achievement = 1;
-- Only one running timer at a time:
CREATE UNIQUE INDEX uq_one_running_timer ON entry((1)) WHERE start_at IS NOT NULL AND end_at IS NULL AND deleted_at IS NULL;

CREATE TABLE tag (
  id   INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE   -- e.g. "mentoring", "incident", "design"
);
CREATE TABLE entry_tag (
  entry_id INTEGER NOT NULL REFERENCES entry(id) ON DELETE CASCADE,
  tag_id   INTEGER NOT NULL REFERENCES tag(id)   ON DELETE CASCADE,
  PRIMARY KEY (entry_id, tag_id)
);

-- Full-text search over what I wrote.
CREATE VIRTUAL TABLE entry_fts USING fts5(title, details, impact, content='entry', content_rowid='id');
CREATE TRIGGER entry_ai AFTER INSERT ON entry BEGIN
  INSERT INTO entry_fts(rowid,title,details,impact) VALUES (new.id,new.title,new.details,new.impact);
END;
CREATE TRIGGER entry_ad AFTER DELETE ON entry BEGIN
  INSERT INTO entry_fts(entry_fts,rowid,title,details,impact) VALUES ('delete',old.id,old.title,old.details,old.impact);
END;
CREATE TRIGGER entry_au AFTER UPDATE ON entry BEGIN
  INSERT INTO entry_fts(entry_fts,rowid,title,details,impact) VALUES ('delete',old.id,old.title,old.details,old.impact);
  INSERT INTO entry_fts(rowid,title,details,impact) VALUES (new.id,new.title,new.details,new.impact);
END;

-- Reminders / alerts (rules, evaluated by the scheduler).
CREATE TABLE reminder (
  id         INTEGER PRIMARY KEY,
  kind       TEXT NOT NULL CHECK (kind IN
             ('checkin','checkout','log_nudge','idle','timer_running','break_over','weekly_review','custom')),
  label      TEXT,
  time_local TEXT,                      -- 'HH:MM' for fixed-time kinds
  interval_min INTEGER,                 -- for periodic kinds (log_nudge every N min, idle after N min)
  weekdays   TEXT NOT NULL DEFAULT '1,2,3,4,5',  -- ISO 1=Mon..7=Sun
  is_enabled INTEGER NOT NULL DEFAULT 1,
  snooze_min INTEGER NOT NULL DEFAULT 10
);
CREATE TABLE reminder_fire (            -- history, prevents double alerts, shows "you missed 3 nudges"
  id          INTEGER PRIMARY KEY,
  reminder_id INTEGER NOT NULL REFERENCES reminder(id) ON DELETE CASCADE,
  fired_at    TEXT NOT NULL,
  outcome     TEXT CHECK (outcome IN ('acted','snoozed','dismissed','ignored'))
);

-- Weekly / review-period reflections.
CREATE TABLE review_note (
  id         INTEGER PRIMARY KEY,
  period     TEXT NOT NULL,            -- '2026-W52' | '2026-Q4' | '2026-H2'
  wins       TEXT, challenges TEXT, learned TEXT, next_goals TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(period)
);

CREATE TABLE setting (key TEXT PRIMARY KEY, value TEXT NOT NULL);
-- keys: target_hours_per_day (8), workdays ('1,2,3,4,5'), timezone, theme, round_to_min (0|5|15),
--       auto_checkout_after_h, app_lock_enabled, backup_dir, week_starts_on

-- Handy derived view: net worked minutes per day.
CREATE VIEW v_day_summary AS
SELECT d.local_date,
       d.checkin_at, d.checkout_at,
       COALESCE((SELECT SUM(minutes) FROM entry e WHERE e.work_day_id=d.id AND e.deleted_at IS NULL),0) AS logged_min,
       CAST(CASE WHEN d.checkout_at IS NOT NULL
            THEN (julianday(d.checkout_at)-julianday(d.checkin_at))*1440 END AS INTEGER)
         - COALESCE((SELECT SUM((julianday(b.end_at)-julianday(b.start_at))*1440)
                     FROM day_break b WHERE b.work_day_id=d.id AND b.end_at IS NOT NULL),0) AS present_min
FROM work_day d;

INSERT INTO category(name) VALUES ('Dev'),('Review'),('Meeting'),('Learning'),('Support'),('Planning'),('Docs'),('Mentoring');
INSERT INTO source(name)   VALUES ('Azure DevOps'),('GrowthTrack'),('Teams'),('OneNote'),('Email'),('Other');
INSERT INTO setting(key,value) VALUES ('target_hours_per_day','8'),('workdays','1,2,3,4,5'),('round_to_min','0'),('week_starts_on','1');

-- Default reminder rules
INSERT INTO reminder(kind,label,time_local,interval_min,weekdays) VALUES
 ('checkin','Time to check in','09:30',NULL,'1,2,3,4,5'),
 ('log_nudge','What have you been working on?',NULL,90,'1,2,3,4,5'),
 ('timer_running','Timer still running - still on this?',NULL,180,'1,2,3,4,5'),
 ('checkout','Time to check out and wrap up','18:30',NULL,'1,2,3,4,5'),
 ('weekly_review','Weekly review','17:30',NULL,'5');
