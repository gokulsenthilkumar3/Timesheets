-- Schema v2: sessions (several start/end spans per entry, to the second), task series across days, labelled breaks.
-- Applied once on top of v1 by db.ts, inside a transaction. Existing entries keep working: a timed v1 entry becomes one session.

-- Authoritative duration in SECONDS. `minutes` stays (every report/insight reads it) and is kept = seconds/60.0
-- (SQLite keeps the fraction because the value is not an integer).
ALTER TABLE entry ADD COLUMN seconds INTEGER NOT NULL DEFAULT 0 CHECK (seconds >= 0);
-- Entries of one task that continues on other days share a series_id (= id of the first one). NULL = a single-day entry.
ALTER TABLE entry ADD COLUMN series_id INTEGER;
-- "Lunch", "Walk", ... shown in the day log.
ALTER TABLE day_break ADD COLUMN label TEXT;

CREATE TABLE entry_span (
  id       INTEGER PRIMARY KEY,
  entry_id INTEGER NOT NULL REFERENCES entry(id) ON DELETE CASCADE,
  start_at TEXT NOT NULL,                -- UTC, millisecond ISO
  end_at   TEXT,                         -- NULL = running now (at most one in the whole DB)
  seconds  INTEGER NOT NULL DEFAULT 0 CHECK (seconds >= 0),   -- 0 while running
  CHECK (end_at IS NULL OR end_at > start_at)
);
CREATE INDEX idx_span_entry ON entry_span(entry_id);
CREATE UNIQUE INDEX uq_one_running_span ON entry_span((1)) WHERE end_at IS NULL;
CREATE INDEX idx_entry_series ON entry(series_id) WHERE series_id IS NOT NULL;

-- v1 timed entries -> one session each.
INSERT INTO entry_span(entry_id, start_at, end_at, seconds)
  SELECT id, start_at, end_at,
         CASE WHEN end_at IS NULL THEN 0 ELSE CAST(ROUND((julianday(end_at) - julianday(start_at)) * 86400) AS INTEGER) END
  FROM entry WHERE start_at IS NOT NULL AND (end_at IS NULL OR end_at > start_at);
UPDATE entry SET seconds = CAST(ROUND(minutes * 60) AS INTEGER);
UPDATE entry SET seconds = (SELECT s.seconds FROM entry_span s WHERE s.entry_id = entry.id), minutes = (SELECT s.seconds FROM entry_span s WHERE s.entry_id = entry.id) / 60.0
  WHERE end_at IS NOT NULL AND id IN (SELECT entry_id FROM entry_span);

DROP VIEW IF EXISTS v_day_summary;
CREATE VIEW v_day_summary AS
SELECT d.local_date, d.checkin_at, d.checkout_at,
       COALESCE((SELECT SUM(minutes) FROM entry e WHERE e.work_day_id = d.id AND e.deleted_at IS NULL), 0) AS logged_min,
       CAST(CASE WHEN d.checkout_at IS NOT NULL THEN (julianday(d.checkout_at) - julianday(d.checkin_at)) * 1440 END AS INTEGER)
         - COALESCE((SELECT SUM((julianday(b.end_at) - julianday(b.start_at)) * 1440) FROM day_break b WHERE b.work_day_id = d.id AND b.end_at IS NOT NULL), 0) AS present_min
FROM work_day d;

PRAGMA user_version = 2;
