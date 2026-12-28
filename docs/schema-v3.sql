-- Schema v3: working on several things in parallel. Applied once on top of v2 by db.ts, inside a transaction.

-- Pinned tasks stay at the top of the quick-switch list.
ALTER TABLE entry ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 0 CHECK (is_pinned IN (0,1));
-- A background task (build, long test run, AI agent) is on the day log but adds nothing to the hours: its seconds/minutes stay 0.
ALTER TABLE entry ADD COLUMN is_background INTEGER NOT NULL DEFAULT 0 CHECK (is_background IN (0,1));
-- Where tasks overlap, the overlapping time is split in proportion to this weight (equal weights = equal shares).
ALTER TABLE entry ADD COLUMN share_weight REAL NOT NULL DEFAULT 50 CHECK (share_weight >= 0);
-- Copy of entry.is_background, so the index below can allow one focus timer plus any number of background ones.
ALTER TABLE entry_span ADD COLUMN is_background INTEGER NOT NULL DEFAULT 0 CHECK (is_background IN (0,1));

DROP INDEX IF EXISTS uq_one_running_timer;
DROP INDEX IF EXISTS uq_one_running_span;
CREATE UNIQUE INDEX uq_one_running_span ON entry_span((1)) WHERE end_at IS NULL AND is_background = 0;

PRAGMA user_version = 3;
