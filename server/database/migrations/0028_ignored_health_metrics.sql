-- The Health Auto Export metrics the webhook does not read (audit #44 item 89, 2026-12-21).
-- shared/utils/healthExport.ts drops a metric name its switch does not know; until now that left
-- no trace, so a metric ticked in the automation for nothing, or one sent under a name the parser
-- does not expect, could not be seen. One row per name, updated by each delivery that carries it;
-- listed on /tools/import (owner only). A name the parser later learns to read is left out of the
-- list by the endpoint, so a row never needs deleting by hand.
CREATE TABLE IF NOT EXISTS ignored_health_metrics (
  name TEXT PRIMARY KEY,       -- exactly as Health Auto Export sent it ("environmental_audio_exposure")
  units TEXT,                  -- as last sent; NULL when it carried none
  first_seen TEXT NOT NULL,    -- ISO instant of the first delivery that carried it
  last_seen TEXT NOT NULL,     -- ISO instant of the latest
  deliveries INTEGER NOT NULL DEFAULT 1,
  points INTEGER NOT NULL DEFAULT 0,  -- dated points over every delivery
  latest_date TEXT             -- the newest point's date, YYYY-MM-DD
);
