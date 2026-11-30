-- The owner's hand-written context for the prompts and the charts (audit #44 item 58): the dated
-- one-off events, the goal statements, and the notes that belong to one reading of one draw.
-- They were constants in server/data/ until now. In the database rather than the code on purpose:
-- the repository is public, and these are personal context in plain prose — a trip, a course of
-- medication, the value a draw came back at. Entered on /tools/context (owner only).

-- A dated event the data streams cannot explain on their own (travel, a draw-day deviation, a
-- deliberate protocol experiment). The prompts read `note` while the event is recent; a `label`
-- also draws it as a band on the trend charts.
CREATE TABLE IF NOT EXISTS protocol_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_date TEXT NOT NULL,   -- first day, YYYY-MM-DD
  to_date TEXT,              -- last day, inclusive; NULL = a single day
  relevance_days INTEGER,    -- days after the end the prompts keep reading it; NULL = the default (21)
  label TEXT,                -- a few words for the chart band; NULL = prompt-only
  note TEXT NOT NULL,        -- pronoun-free prose, given to the model as written
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_protocol_events_from ON protocol_events(from_date);

-- What the protocol is currently for. A statement holds from its date until the next one, so a
-- summary regenerated for an old draw reads the goal of its day.
CREATE TABLE IF NOT EXISTS protocol_goals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_date TEXT NOT NULL,   -- the day it was stated, YYYY-MM-DD
  note TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_protocol_goals_from ON protocol_goals(from_date);

-- A caveat on ONE reading: a different lab or assay, or a value censored at the instrument's
-- limit. One note per marker per draw.
CREATE TABLE IF NOT EXISTS reading_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  marker TEXT NOT NULL,                 -- the marker key, as in labs_entries.markers
  date TEXT NOT NULL,                   -- the draw's date, YYYY-MM-DD
  censored INTEGER NOT NULL DEFAULT 0,  -- 1 = the value is a bound, not a measurement
  note TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_reading_notes_marker_date ON reading_notes(marker, date);
