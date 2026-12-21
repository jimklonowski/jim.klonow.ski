-- The current schema, with the reasoning behind each table — a snapshot for reading, NOT what
-- builds a database. Databases are built and changed by the numbered files in ./migrations,
-- applied by wrangler and recorded in each database's d1_migrations ledger:
--
--   pnpm db:new <name>        new migration file (next number) in ./migrations
--   pnpm db:migrate           apply pending migrations to both local databases (main + demo)
--   pnpm db:migrate:remote    the same against the real ones — before deploying code that needs it
--   pnpm db:status[:remote]   what each database has applied
--
-- A schema change is a migration AND the matching edit here, in the same change:
-- tests/migrations.test.mjs replays every migration and fails if the result differs from this file.
-- The one-off files applied by hand before the ledger existed (2026-09-24) are in ./archive.

CREATE TABLE IF NOT EXISTS journal_entries (
  date TEXT PRIMARY KEY,
  day INTEGER,
  weight_lbs REAL,
  bp_systolic INTEGER,
  bp_diastolic INTEGER,
  rhr INTEGER,
  hrv INTEGER,
  peptides TEXT NOT NULL DEFAULT '[]',
  reconstitutions TEXT NOT NULL DEFAULT '[]',
  food TEXT NOT NULL DEFAULT '{}',
  sodas TEXT NOT NULL DEFAULT '[]',
  -- Water taps as [{time, oz}] (migration 0011); quick-added like sodas, see water.post.ts.
  water TEXT NOT NULL DEFAULT '[]',
  notes TEXT
);

-- Cached calorie/macro estimates per distinct meal text (migration 0012). key = mealKey(text)
-- from shared/utils/nutrition.ts; source 'manual' rows are hand corrections and are never
-- overwritten by a re-estimate.
CREATE TABLE IF NOT EXISTS meal_estimates (
  key TEXT PRIMARY KEY,
  text TEXT NOT NULL,
  kcal INTEGER NOT NULL,
  protein_g REAL NOT NULL,
  carbs_g REAL NOT NULL,
  fat_g REAL NOT NULL,
  confidence TEXT NOT NULL DEFAULT 'medium',
  assumptions TEXT,
  source TEXT NOT NULL DEFAULT 'ai',
  model TEXT,
  prompt_hash TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  -- Migration 0023 (audit #43 item 71): NULL = no figure, never zero.
  sodium_mg REAL,
  fiber_g REAL,
  -- Migration 0025: the barcode a hand entry's figures were looked up by; NULL when typed.
  barcode TEXT
);

CREATE TABLE IF NOT EXISTS labs_entries (
  date TEXT PRIMARY KEY,
  fasting INTEGER NOT NULL DEFAULT 0,
  sources TEXT NOT NULL DEFAULT '[]',
  markers TEXT NOT NULL DEFAULT '{}',
  qualitative TEXT NOT NULL DEFAULT '[]',
  ai_summary TEXT,
  -- Provenance of ai_summary (migration 0004): the model, a hash of the exact prompt, and when.
  -- NULL on summaries written before provenance was recorded.
  ai_summary_model TEXT,
  ai_summary_prompt_hash TEXT,
  ai_summary_at TEXT,
  -- Per-reading provenance (migration 0021): { marker: { qualifier, unit, ref_low, ref_high, lab,
  -- assay, source } } as the report printed it. NULL on draws saved before it.
  readings TEXT
);

CREATE TABLE IF NOT EXISTS dexa_entries (
  date TEXT PRIMARY KEY,
  weight_lbs REAL NOT NULL,
  sources TEXT NOT NULL DEFAULT '[]',
  total TEXT NOT NULL,
  regions TEXT NOT NULL,
  vat TEXT,
  ag_ratio REAL,
  bone_density TEXT,
  symmetry TEXT,
  -- AI body-composition summary (migration 0006), mirroring labs_entries: the prose plus the
  -- model, a hash of the exact prompt, and when it was written. NULL until generated.
  ai_summary TEXT,
  ai_summary_model TEXT,
  ai_summary_prompt_hash TEXT,
  ai_summary_at TEXT
);

-- recovery_score / strain / sleep_performance_pct arrived as ALTERs (footer) but belong in the
-- CREATE too, or a from-scratch DB (the local demo sandbox after `pnpm sync:local`) is missing
-- columns the Whoop sync and demo seed write to.
CREATE TABLE IF NOT EXISTS health_metrics (
  date TEXT PRIMARY KEY,
  vo2_max REAL,
  body_fat_pct REAL,
  lean_body_mass_lbs REAL,
  sleep_total_min INTEGER,
  sleep_rem_min INTEGER,
  sleep_deep_min INTEGER,
  sleep_core_min INTEGER,
  sleep_awake_min INTEGER,
  recovery_score REAL,
  strain REAL,
  sleep_performance_pct REAL,
  -- Migration 0015: the Apple Health metrics the webhook used to drop (audit #43 item 56).
  steps INTEGER,
  active_kcal REAL,
  basal_kcal REAL,
  resp_rate REAL,
  spo2_pct REAL,
  waist_in REAL,
  dietary_water_oz REAL,
  -- Health Auto Export's own stamps for the night ("2026-10-21 23:12:00 -0500"), kept verbatim.
  sleep_start TEXT,
  sleep_end TEXT,
  -- Migration 0016: Whoop's recovery/sleep extras (audit #43 item 57). Whoop's SpO2 and
  -- respiratory rate are their own columns so Apple's never overwrite them, or vice versa.
  skin_temp_c REAL,
  whoop_spo2_pct REAL,
  whoop_resp_rate REAL,
  sleep_consistency_pct REAL,
  sleep_efficiency_pct REAL,
  -- Migration 0019: which device the night came from, 'health' (Apple Health) or 'whoop'; the
  -- upsert ranks them (server/utils/db.ts healthMetricsStatement). NULL = Apple Health, pre-0019.
  sleep_source TEXT,
  -- Migration 0027: readings both feeds already carried. Apple Health's, through the webhook.
  breathing_disturbances REAL,
  walking_hr_avg REAL,
  cardio_recovery_bpm REAL,
  daylight_min REAL,
  walking_speed_mph REAL,
  walking_step_length_in REAL,
  walking_asymmetry_pct REAL,
  walking_double_support_pct REAL,
  -- Whoop's own resting heart rate and HRV (RMSSD — Apple's HRV is SDNN, so never one column).
  whoop_rhr REAL,
  whoop_hrv_ms REAL,
  -- Whoop's sleep record: the night's need (total, baseline, debt, strain), time in bed,
  -- disturbances, sleep cycles, and the day's nap.
  sleep_need_min INTEGER,
  sleep_need_baseline_min INTEGER,
  sleep_debt_min INTEGER,
  sleep_need_strain_min INTEGER,
  sleep_in_bed_min INTEGER,
  sleep_disturbances INTEGER,
  sleep_cycles INTEGER,
  nap_min INTEGER,
  -- Whoop's cycle record, filed on the day the cycle started (like strain).
  whoop_steps INTEGER,
  whoop_kcal REAL,
  day_avg_hr INTEGER,
  day_max_hr INTEGER
);

CREATE TABLE IF NOT EXISTS workouts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  external_id TEXT UNIQUE,
  date TEXT NOT NULL,
  workout_type TEXT,
  start_time TEXT,
  duration_min REAL,
  calories REAL,
  avg_hr INTEGER,
  max_hr INTEGER,
  distance_mi REAL,
  -- Migration 0016: Whoop's per-session strain and heart-rate zone minutes (JSON array, zones 0–5).
  strain REAL,
  hr_zones TEXT,
  -- Migration 0027: the session's climb in feet, from either source.
  elevation_gain_ft REAL
);
CREATE INDEX IF NOT EXISTS idx_workouts_date ON workouts(date);

-- Migration 0028: the Health Auto Export metric names the webhook does not read, one row per name
-- (audit #44 item 89); listed on /tools/import.
CREATE TABLE IF NOT EXISTS ignored_health_metrics (
  name TEXT PRIMARY KEY,       -- exactly as Health Auto Export sent it ("environmental_audio_exposure")
  units TEXT,                  -- as last sent; NULL when it carried none
  first_seen TEXT NOT NULL,    -- ISO instant of the first delivery that carried it
  last_seen TEXT NOT NULL,     -- ISO instant of the latest
  deliveries INTEGER NOT NULL DEFAULT 1,
  points INTEGER NOT NULL DEFAULT 0,  -- dated points over every delivery
  latest_date TEXT             -- the newest point's date, YYYY-MM-DD
);

-- Single-row OAuth state for the Whoop connection. `revoked` is set when Whoop rejects the saved
-- refresh token: the row is kept (rather than deleted) so /api/whoop/status can explain why
-- syncing stopped instead of silently reporting "connected" while every nightly run fails.
CREATE TABLE IF NOT EXISTS whoop_tokens (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  access_token TEXT NOT NULL,
  refresh_token TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked INTEGER NOT NULL DEFAULT 0,
  last_synced_at TEXT,
  last_error TEXT,
  last_error_at TEXT
);

-- Stock inventory: sealed containers and the active (opened) ones. `form` says what a container
-- is — 'vial' (lyophilized powder, oil, pen) or a pill bottle ('tablet' | 'capsule'). vial_amount
-- is ALWAYS the total content of one container: for a bottle that is unit_count × per-pill
-- strength (100 × 25 mg tabs → 2500 mg), so the depletion/runway math stays form-agnostic and
-- the UI translates back to label terms (shared/utils/vialForm.ts).
-- A sealed batch has quantity = number of identical containers on hand; opening one decrements
-- the batch and spawns an active row (quantity 1) with opened_date (+ bac_water_ml for vials).
-- Active remaining amount is derived at read time from journal_entries.peptides doses
-- of the same compound logged on/after opened_date (see app/utils/vialInventory.ts).
CREATE TABLE IF NOT EXISTS vials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  compound TEXT NOT NULL,
  supplier TEXT,
  vial_amount REAL NOT NULL,
  vial_unit TEXT NOT NULL DEFAULT 'mg',
  form TEXT NOT NULL DEFAULT 'vial', -- 'vial' | 'tablet' | 'capsule'
  unit_count INTEGER,                -- tablets/capsules per bottle; NULL for vials
  quantity INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'sealed', -- 'sealed' | 'active' | 'finished'
  opened_date TEXT,
  bac_water_ml REAL,
  lot TEXT,
  expiry TEXT,
  cost REAL,
  notes TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_vials_compound ON vials(compound);
CREATE INDEX IF NOT EXISTS idx_vials_status ON vials(status);

-- AI-written health digests (daily "yesterday" recap + weekly summary), generated on a schedule
-- and stored for in-app viewing. Unique on (type, period_end) so re-generating a period upserts.
CREATE TABLE IF NOT EXISTS digests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL, -- 'daily' | 'weekly'
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  summary TEXT NOT NULL,
  stats TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  model TEXT,        -- which model wrote it (migration 0004); NULL before then
  prompt_hash TEXT   -- hash of the exact prompt, so a rewrite of the prompt is visible per digest
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_digests_type_period ON digests(type, period_end);

-- Progress photos (chest/bicep/face selfies) tied to a date, stored in PHOTOS_BUCKET (R2).
-- date is what drives calendar/comparison views and defaults from EXIF DateTimeOriginal on
-- upload; taken_at keeps the full EXIF timestamp when present, purely for reference.
-- thumb_r2_key is a small client-generated JPEG (Workers has no sharp/native image resizing)
-- uploaded alongside the original; nullable since rows from before this existed have none -
-- grids fall back to the full-size r2_key for those.
-- frame_offset_x/y (percent of image size, e.g. -30) and frame_scale (1 = no zoom) let a photo be
-- manually repositioned/zoomed for consistent framing across a comparison set without touching
-- the original pixels - applied as a CSS transform wherever the photo renders. Defaults are a
-- no-op so existing rows render unchanged. frame_flip (0/1) mirrors the photo left-to-right to
-- undo a mirror selfie; unlike the pan/zoom it also applies in the lightbox and on the day page,
-- since it corrects the photo rather than framing it for a comparison.
CREATE TABLE IF NOT EXISTS progress_photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  category TEXT NOT NULL, -- PHOTO_CATEGORIES values, shared/utils/photoCategories.ts ('chest' | ... | 'crown' | 'acne_chest' | 'acne_face' | 'face_left' | ... | 'right_upper_arm')
  r2_key TEXT NOT NULL,
  thumb_r2_key TEXT,
  taken_at TEXT,
  created_at TEXT NOT NULL,
  frame_offset_x REAL NOT NULL DEFAULT 0,
  frame_offset_y REAL NOT NULL DEFAULT 0,
  frame_scale REAL NOT NULL DEFAULT 1,
  frame_flip INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_progress_photos_date ON progress_photos(date);
CREATE INDEX IF NOT EXISTS idx_progress_photos_category ON progress_photos(category);

-- The standing protocol as data (the protocol plan; migration 0013, edited on /journal/protocol).
-- protocol_items is everything taken, and `kind` says how it is tracked: 'logged' rows are
-- weekday-scheduled and scored against journal_entries.peptides (the calendar rings, the adherence
-- panel, the digests' schedule check), 'standing' rows are taken on a cadence but deliberately not
-- logged (daily meds like tadalafil, and the whole supplement/skin stack — the retired
-- `supplements` table, dropped by 0014, was copied in by 0013), and 'as_needed' rows have no
-- schedule at all. protocol_versions is each item's dated history: a dose change, a cadence
-- change, a start or a stop are all a new version, so "hCG 300 IU Tue/Fri/Sun until 2026-10-23,
-- then 250 IU Tue/Fri" is two rows and nothing is edited in place. Whether an item is active is
-- derived from its versions (an open to_date), never stored. shared/utils/protocolStore.ts maps
-- the rows into the rule shapes everything reads; server/utils/protocolLoader.ts reads them.
CREATE TABLE IF NOT EXISTS protocol_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,                        -- for 'logged' items, exactly the dose-log compound name
  kind TEXT NOT NULL,                        -- 'logged' | 'standing' | 'as_needed'
  category TEXT NOT NULL,                    -- 'injectable' | 'oral' | 'supplement' | 'skin'
  injected INTEGER NOT NULL DEFAULT 0,
  on_hand INTEGER NOT NULL DEFAULT 0,        -- owned but not being taken: its open version holds the dose on hand, and this flag wins over it
  notes TEXT,                                -- prompt clause while it runs: how to READ the data, pronoun-free
  stop_note TEXT,                            -- prompt clause once its last version has ended: why it stopped
  sort INTEGER NOT NULL DEFAULT 100,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_protocol_items_kind ON protocol_items(kind);

CREATE TABLE IF NOT EXISTS protocol_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id INTEGER NOT NULL REFERENCES protocol_items(id) ON DELETE CASCADE,
  from_date TEXT,       -- first day at this dose/cadence; NULL = long-standing, before records began ('logged' items always have one)
  to_date TEXT,         -- last day, inclusive; NULL while current
  dose_label TEXT,      -- "250 IU", "5 mg tablet", "2 capsules"; NULL when unknown
  weekdays TEXT,        -- JSON array of 0–6 (0 = Sunday); all seven = daily; NULL = no fixed days
  note TEXT,            -- prompt clause for this version: why it changed, or a freeform schedule
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_protocol_versions_item ON protocol_versions(item_id, from_date);

-- Planned protocol cycles ("blasts"/"runs") — a named, dated phase layered on top of the
-- standing schedule. The plan is stored relative to start_date (per-compound week numbers in
-- the compounds JSON, shape shared/utils/cycles.ts:CyclePlanItem[]) so shifting the start is a
-- one-field edit. actual_end is only set when a cycle ends off-plan (cut early on bad labs, or
-- extended); status (upcoming/active/done) is always derived from the dates, never stored.
-- Read by the adherence panel, calendar rings, home dashboard strip, and the AI prompt
-- context (server/utils/cycleContext.ts).
--
-- start_precision records how much of start_date is a commitment: 'day' is a picked start,
-- while 'month'/'quarter' mean "sometime in Oct 2026" / "sometime in Q4 2026" and store only
-- the first day of that month/quarter as an anchor. Tentative cycles stay 'upcoming' and
-- derive nothing dated — no rings, no adherence, no checkpoint windows (shared/utils/cycles.ts
-- :isTentative) — so a guessed date can't invent expectations.
CREATE TABLE IF NOT EXISTS cycles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  goal TEXT,
  start_date TEXT NOT NULL,
  start_precision TEXT NOT NULL DEFAULT 'day',  -- 'day' | 'month' | 'quarter'; see below
  planned_weeks INTEGER NOT NULL,
  planned_days INTEGER,             -- exact span when not a whole number of weeks; see below
  actual_end TEXT,
  compounds TEXT NOT NULL DEFAULT '[]',
  notes TEXT,
  created_at TEXT NOT NULL
);

-- Planned blood draws (migration 0007; shared/utils/plannedDraws.ts). A draw on file is a
-- labs_entries row written by an upload; this is the row that exists BEFORE it: the date it is
-- booked for, where, what is being drawn, and what the result is meant to answer (one question
-- per line in `purpose` — the AI summary for the fulfilling draw opens by answering them).
-- Status (upcoming / today / overdue / done / missed) is derived from the date and the draws on
-- file, never stored. labs_date is the one stored link: the upload save sets it when a draw
-- lands within a few days of the plan. cycle_id + checkpoint_key ('baseline' | 'mid' | 'end' |
-- 'recovery') book the draw as a cycle checkpoint; no foreign key, so deleting a cycle leaves
-- the plan standing. Read by the /labs section, the home strip, the calendar, the cycle dossier
-- and the AI prompt context (server/utils/plannedDrawContext.ts).
CREATE TABLE IF NOT EXISTS planned_draws (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  lab TEXT,
  panel TEXT,
  fasting INTEGER NOT NULL DEFAULT 1,
  purpose TEXT,
  cycle_id INTEGER,
  checkpoint_key TEXT,
  labs_date TEXT,
  created_at TEXT NOT NULL
);

-- Blood removed on purpose — a donation or a therapeutic phlebotomy — against the hematocrit
-- campaign (migration 0017; shared/utils/hematocrit.ts, /labs/hematocrit). One row per visit.
CREATE TABLE IF NOT EXISTS phlebotomies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  kind TEXT NOT NULL,            -- 'donation' | 'therapeutic'
  ml INTEGER,                    -- volume removed; a whole-blood donation is ~500 mL
  pre_hgb REAL,                  -- the finger-stick hemoglobin before, g/dL, when given
  notes TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_phlebotomies_date ON phlebotomies(date);

-- Dated marker goals (migration 0020; shared/utils/markerGoals.ts): what a draw is read against,
-- as rows a verdict can be computed from — "hematocrit seen falling", "estradiol under 100 pg/mL
-- by 2027-03-01". A goal may gate a planned cycle (cycle_id): its dossier and the home strip
-- roll the goals up to GO / NO-GO / UNDECIDED, and the prompts read the rows.
CREATE TABLE IF NOT EXISTS marker_goals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  marker TEXT NOT NULL,          -- biomarker key (app/data/biomarkers.ts)
  comparator TEXT NOT NULL,      -- 'below' | 'at_most' | 'above' | 'at_least' | 'falling' | 'rising'
  target REAL,                   -- the threshold, in the marker's unit; NULL for falling/rising
  by_date TEXT,                  -- when it should hold by, YYYY-MM-DD; NULL = no deadline
  cycle_id INTEGER REFERENCES cycles(id) ON DELETE SET NULL,  -- the cycle it gates, if one
  stated TEXT NOT NULL,          -- the day the goal was set: a trend goal needs a draw after it
  note TEXT,                     -- why, in a line
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_marker_goals_cycle ON marker_goals(cycle_id);

-- Drug-gene notes (migration 0022, audit #43 item 78): hand-entered pharmacogenomic findings.
-- In the database, never in the (public) repository.
CREATE TABLE IF NOT EXISTS pgx_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  gene TEXT NOT NULL,                    -- "TPMT"
  genotype TEXT,                         -- "*1/*3A — intermediate metabolizer"
  compounds TEXT NOT NULL DEFAULT '[]',  -- JSON array of compound names the note applies to
  markers TEXT NOT NULL DEFAULT '[]',    -- JSON array of marker keys it applies to
  note TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- The owner's own label figures for a drink (migration 0024; shared/utils/drinks.ts): the
-- built-in drink table was written from memory, so a drink whose can has been read carries a row
-- here and every figure reads it instead. The figures are for one container of serving_oz.
CREATE TABLE IF NOT EXISTS drink_labels (
  key TEXT PRIMARY KEY,          -- the drink's name, trimmed and lowercased (drinkKey)
  name TEXT NOT NULL,            -- as the owner logs it
  serving_oz REAL NOT NULL,      -- the container the figures describe, fl oz
  kcal REAL NOT NULL,
  caffeine_mg REAL NOT NULL,
  sodium_mg REAL NOT NULL,
  sugar_g REAL NOT NULL,
  barcode TEXT,                  -- the UPC/EAN it was looked up by, when it was
  updated_at TEXT NOT NULL
);

-- Share invites: owner-minted links (/share/<id>) that grant read-only role sessions.
-- Redemption is gated by expires_at/max_uses; setting revoked=1 (or deleting the row) also
-- invalidates every session cookie minted from the invite — the auth middleware re-checks
-- invite liveness on each guest request.
CREATE TABLE IF NOT EXISTS invites (
  -- SHA-256 (hex) of the URL token, never the token itself: the token is the credential, so a
  -- database copy (including the plaintext dump `pnpm sync:local` writes) must not carry live
  -- links. See hashInviteToken in server/utils/auth.ts.
  id TEXT PRIMARY KEY,               -- sha256 hex of the URL token (which is 24 random bytes, base64url)
  role TEXT NOT NULL,                -- 'friend' | 'doctor'
  label TEXT,                        -- who this link is for, e.g. "Dr. Smith"
  created_at TEXT NOT NULL,
  expires_at TEXT,                   -- redemption deadline (NULL = no deadline)
  max_uses INTEGER,                  -- NULL = unlimited redemptions
  uses INTEGER NOT NULL DEFAULT 0,
  revoked INTEGER NOT NULL DEFAULT 0
);

-- Vaccination log: one row per dose. Exists because "when was your last tetanus shot?" had no
-- answer (2026-09-09). /journal/vaccines groups rows into per-family coverage with next-due
-- dates (shared/utils/vaccines.ts); recent shots feed the AI digest and lab-summary prompts as
-- an acute-response caveat (server/utils/vaccineContext.ts). vaccine is freeform,
-- usually a KNOWN_VACCINES name via autocomplete; product is the brand/formulation.
CREATE TABLE IF NOT EXISTS vaccinations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  vaccine TEXT NOT NULL,
  product TEXT,
  notes TEXT,       -- shown to the AI too, e.g. "given after the 07:50 blood draw"
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_vaccinations_date ON vaccinations(date);

-- Standing personal facts that are looked up, not trended — blood type first (2026-09-09).
-- Key/value so the next fact (height, allergies, …) is a one-line addition to PROFILE_FIELDS in
-- shared/utils/profile.ts with no migration. Rendered on the /journal/vaccines card and read
-- by the ask-the-data prompt. A cleared value deletes the row rather than storing ''.
CREATE TABLE IF NOT EXISTS profile (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Scheduled-task run log (2026-09-24, migration 0002). One row per run of every cron task —
-- demo:reset, whoop:sync, digest:daily/weekly, db:backup — written by runLoggedTask
-- (server/utils/taskRuns.ts). The tasks rethrow after logging, so a failure is both a row here
-- and a failed invocation in Cloudflare's cron log. /api/health reads each task's last good run
-- against its cadence. `result` is the task's small JSON summary; rows older than 90 days are
-- pruned as new runs land. Written to the main DB only (the demo DB has the table, unused).
CREATE TABLE IF NOT EXISTS task_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task TEXT NOT NULL,
  started_at TEXT NOT NULL,   -- ISO timestamp
  finished_at TEXT NOT NULL,
  duration_ms INTEGER NOT NULL,
  ok INTEGER NOT NULL,        -- 1 = finished cleanly, 0 = threw
  result TEXT,                -- JSON summary on success
  error TEXT                  -- the error message on failure
);
CREATE INDEX IF NOT EXISTS idx_task_runs_task_started ON task_runs(task, started_at);

-- Write audit log (2026-09-24, migration 0003). Every owner write to the tracked tables (journal
-- days and sodas, supplements, vials, vaccinations, cycles, photos, profile, lab/DEXA saves) logs
-- the row as it was BEFORE the write, keyed by table + primary key (server/utils/audit.ts). That
-- before-image is what makes a delete or an overwrite recoverable from /tools/data: restoring
-- puts it back (and is itself logged, so a restore can be undone). Demo-sandbox writes and
-- automated ones (Health Auto Export webhook, Whoop sync, digests) are not logged. The weekly
-- audit:purge task drops entries after a year and, for photo deletes 30+ days old, removes the
-- R2 files that the delete deliberately left in place (purged_at; no restore after that).
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,             -- ISO timestamp
  action TEXT NOT NULL,         -- 'create' | 'update' | 'delete' | 'restore'
  table_name TEXT NOT NULL,
  row_key TEXT NOT NULL,        -- the primary key value (date, id, or profile key), as text
  summary TEXT,                 -- a short label for the history list ("Magnesium 400 mg")
  before TEXT,                  -- JSON of the whole row before the write; NULL for a create
  restored_at TEXT,             -- set once this entry has been restored
  purged_at TEXT                -- photo deletes: set when the R2 files were finally removed
);
CREATE INDEX IF NOT EXISTS idx_audit_log_at ON audit_log(at);
CREATE INDEX IF NOT EXISTS idx_audit_log_row ON audit_log(table_name, row_key);

-- Saved /ask conversations (2026-09-28, migration 0004). A thread per conversation, titled from
-- its first question; its turns in order. The fact sheet is rebuilt per request, so only the
-- questions and Ticker's answers are stored. Owner-only and never in the demo sandbox. Deleting a
-- thread deletes its messages.
CREATE TABLE IF NOT EXISTS ask_threads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL      -- last turn; the thread list sorts by it
);
CREATE INDEX IF NOT EXISTS idx_ask_threads_updated ON ask_threads(updated_at);

CREATE TABLE IF NOT EXISTS ask_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  thread_id INTEGER NOT NULL REFERENCES ask_threads(id) ON DELETE CASCADE,
  role TEXT NOT NULL,           -- 'user' | 'assistant'
  content TEXT NOT NULL,
  model TEXT,                   -- the model that wrote an assistant turn
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ask_messages_thread ON ask_messages(thread_id, id);

-- TICKER's memory (2026-10-08, migration 0009): the /ticker pet's counter, the runner's high
-- score and its once-only reaction stamps, as key/value JSON like `profile`, so the pet is the
-- same on every device. The allowlisted keys are in shared/utils/schemas.ts (zTickerStateSave);
-- `pets` is written only by server/api/ticker/pet.post.ts. The demo sandbox has the table but keeps
-- its memory in the browser — it is shared by every demo visitor.
CREATE TABLE IF NOT EXISTS ticker_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,        -- JSON
  updated_at TEXT NOT NULL
);

-- Visitors' footprints: one row per guest (share-link session) per home-timezone day, created the
-- first time the guest opens /ticker that day. pets and best_run are what they left behind: the
-- owner's TICKER mentions them on its next look, and best_run is the visitors' leaderboard. label
-- is copied from the invite at the time (invites can be deleted; the footprint stays).
CREATE TABLE IF NOT EXISTS ticker_visits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,         -- YYYY-MM-DD, home timezone
  invite_id TEXT NOT NULL,    -- invites.id (sha256 hex) the session was minted from
  role TEXT NOT NULL,         -- 'friend' | 'doctor'
  label TEXT,
  pets INTEGER NOT NULL DEFAULT 0,
  best_run INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  bests TEXT                  -- JSON {game: best score} for every game after the runner (migration 0010)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ticker_visits_day ON ticker_visits(invite_id, date);

-- The owner's hand-written context for the prompts and the charts (migration 0026, audit #44
-- item 58): dated one-off events, goal statements, and notes on single readings. Rows, not
-- constants: the repository is public and these are personal prose. Entered on /tools/context.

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
