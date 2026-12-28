-- Schema v6: what changed, so the desktop app and the website can exchange only that. Applied once on top of v5 by db.ts.
-- The triggers that fill sync_row are generated from the tables by main/sync.ts (installTriggers).

CREATE TABLE sync_state (key TEXT PRIMARY KEY, value);
-- epoch  = identity of this data set; a replaced database gets a new one
-- rev    = counter of changes        quiet  = 1 while changes from the other side are being written
-- device = 0 on the server, else the number the server gave this PC; new ids are device * 2^32 + seq
-- cursor = (PC) the server's rev up to which this PC is complete      devices = (server) last device number given out
INSERT INTO sync_state(key,value) VALUES ('epoch', lower(hex(randomblob(12)))), ('rev', 1), ('quiet', 0), ('device', 0), ('seq', 0), ('cursor', 0), ('devices', 0);

-- Server: the last change of every row. PC: rows that still have to be sent. A key without a row in its table = deleted.
CREATE TABLE sync_row (
  tbl  TEXT NOT NULL,
  k    TEXT NOT NULL,
  rev  INTEGER NOT NULL,
  cols TEXT NOT NULL,          -- changed columns as ,a,,b, or * for a new row
  PRIMARY KEY (tbl, k)
) WITHOUT ROWID;
CREATE INDEX idx_sync_rev ON sync_row(rev);

PRAGMA user_version = 6;
