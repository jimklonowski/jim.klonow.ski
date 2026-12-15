/// <reference path="../../worker-configuration.d.ts" />
import type { H3Event } from 'h3'
import type { AuthContext } from './auth'
import { normalizeForm } from '#shared/utils/vialForm'
import { normalizeWorkoutType } from '#shared/utils/workoutTypes'
import { zDateRange } from '#shared/utils/schemas'
import type { CheckpointKey } from '#shared/utils/cycles'
import type { PlannedDraw } from '#shared/utils/plannedDraws'
import type { HealthMetricsEntry, SleepSource } from '#shared/types/journal'

// nitro-cloudflare-dev types `context.cloudflare.env` as PlatformProxy["env"] (unknown) since it
// isn't parameterized with our Env — cast through the generated global Env from worker-configuration.d.ts.
//
// Demo sessions are transparently routed to the sandbox database: every endpoint that reads or
// writes through here works unchanged, but a demo cookie can never see or touch real data.
// event.context.auth is set by server/middleware/auth.ts before any /api handler runs.
export function getDb(event: H3Event): D1Database {
  const env = event.context.cloudflare.env as unknown as Env
  const auth = event.context.auth as AuthContext | null | undefined
  return auth?.role === 'demo' ? env.DEMO_DB : env.DB
}

// Auth infrastructure (invite liveness, share-link redemption) must always hit the real DB —
// invites only exist there, and a visitor holding a demo cookie can still open a share link.
export function getRealDb(event: H3Event): D1Database {
  return (event.context.cloudflare.env as unknown as Env).DB
}

export function getLabsBucket(event: H3Event): R2Bucket {
  return (event.context.cloudflare.env as unknown as Env).LABS_BUCKET
}

export function getPhotosBucket(event: H3Event): R2Bucket {
  return (event.context.cloudflare.env as unknown as Env).PHOTOS_BUCKET
}

/**
 * True when a D1 error is SQLite reporting that a table doesn't exist — the one failure a list
 * handler should quietly read as "nothing here yet" (a sandbox or environment that hasn't had
 * the migration). Anything else is a real outage and must surface: swallowing every error as
 * an empty list made a D1 incident look exactly like having no vaccinations or cycles.
 */
export function isMissingTable(err: unknown): boolean {
  return err instanceof Error && /no such table/i.test(err.message)
}

/**
 * True when a write was refused because a row it points at does not exist — a goal saved against
 * a cycle that was deleted in another tab. The caller's mistake to report (a 409), not a 500.
 */
export function isForeignKeyError(err: unknown): boolean {
  return /FOREIGN KEY constraint failed/i.test(err instanceof Error ? err.message : String(err))
}

/**
 * The read every list endpoint does: run one SELECT on the role's database and map the rows.
 * The handler still owns its auth check (who may read what differs per table) and anything
 * role-specific it does to the result.
 *
 * `missingTableOk` is for tables an environment may not have yet (a new table before its
 * migration reaches the demo sandbox): that one error reads as an empty list, and anything
 * else still throws. See isMissingTable. `binds` are the statement's ?1, ?2… values (the
 * dateRange clause below uses them).
 */
export async function listRows<T = Record<string, unknown>>(
  event: H3Event,
  sql: string,
  map?: (row: Record<string, unknown>) => T,
  { missingTableOk = false, binds = [] }: { missingTableOk?: boolean, binds?: unknown[] } = {}
): Promise<T[]> {
  let results: Record<string, unknown>[] | undefined
  try {
    ({ results } = await getDb(event).prepare(sql).bind(...binds).all())
  }
  catch (err) {
    if (missingTableOk && isMissingTable(err)) return []
    throw err
  }
  const rows = results ?? []
  return map ? rows.map(map) : rows as T[]
}

/**
 * `?from=YYYY-MM-DD&to=YYYY-MM-DD` on a date-keyed list, as a WHERE clause over `column` plus
 * its binds. Both ends are optional and inclusive; without either, the list is whole — which is
 * what every chart asks for, since they draw the full history. `column` is always a code
 * constant, never request input.
 */
export function dateRange(event: H3Event, column: string): { where: string, binds: string[] } {
  const { from, to } = validatedQuery(event, zDateRange)
  const parts: string[] = []
  const binds: string[] = []
  if (from) {
    binds.push(from)
    parts.push(`${column} >= ?${binds.length}`)
  }
  if (to) {
    binds.push(to)
    parts.push(`${column} <= ?${binds.length}`)
  }
  return { where: parts.length ? `WHERE ${parts.join(' AND ')}` : '', binds }
}

/** An R2 key from a URL segment, or a 400 — decodeURIComponent throws on a malformed escape. */
export function decodeObjectKey(raw: string | undefined): string {
  if (!raw) throw createError({ statusCode: 400, message: 'Missing key' })
  try {
    return decodeURIComponent(raw)
  }
  catch {
    // e.g. "/api/labs/pdf/%E0%A4%A" — a truncated percent-escape used to be an unhandled 500.
    throw createError({ statusCode: 400, message: 'Malformed key' })
  }
}

// R2 objects are private; every source key is served through the authenticated proxy route.
export function toPdfUrl(key: string): string {
  return `/api/labs/pdf/${encodeURIComponent(key)}`
}

export function toPhotoUrl(key: string): string {
  return `/api/journal/photos/file/${encodeURIComponent(key)}`
}

export function parseProgressPhotoRow(row: Record<string, unknown>) {
  const thumbKey = row.thumb_r2_key as string | null
  return {
    id: row.id as number,
    date: row.date as string,
    category: row.category as string,
    url: toPhotoUrl(row.r2_key as string),
    thumbUrl: thumbKey ? toPhotoUrl(thumbKey) : null,
    taken_at: (row.taken_at as string | null) ?? null,
    created_at: row.created_at as string,
    frameOffsetX: (row.frame_offset_x as number | null) ?? 0,
    frameOffsetY: (row.frame_offset_y as number | null) ?? 0,
    frameScale: (row.frame_scale as number | null) ?? 1,
    frameFlip: row.frame_flip === 1
  }
}

/**
 * The day's HRV as every reader of the journal sees it: Whoop's overnight figure when it has one
 * for the date, else the journal row's own (Apple Health's, or one typed in). Apple's readings
 * are thin — a handful of spot samples, some days none — where Whoop measures every night
 * (Jim, 2026-12-08). The two are different statistics (Whoop's is RMSSD, Apple's SDNN), so a day
 * is one or the other, never a blend; the stored journal value is left as it is, and a save from
 * the day's form keeps it (server/utils/daySave.ts: the merge reads the row through this same
 * expression, and writes an untouched HRV back as the row holds it).
 *
 * Select it `AS hrv` in a query that names its columns, or `AS preferred_hrv` beside a
 * `SELECT *` — parseJournalRow reads either.
 */
export const PREFERRED_HRV_SQL = 'COALESCE((SELECT CAST(ROUND(h.whoop_hrv_ms) AS INTEGER) FROM health_metrics h WHERE h.date = journal_entries.date), journal_entries.hrv)'

export function parseJournalRow(row: Record<string, unknown>) {
  return {
    date: row.date as string,
    weight_lbs: (row.weight_lbs as number | null) ?? null,
    bp_systolic: (row.bp_systolic as number | null) ?? null,
    bp_diastolic: (row.bp_diastolic as number | null) ?? null,
    rhr: (row.rhr as number | null) ?? null,
    hrv: (row.preferred_hrv as number | null | undefined) ?? (row.hrv as number | null) ?? null,
    peptides: JSON.parse((row.peptides as string) || '[]'),
    reconstitutions: JSON.parse((row.reconstitutions as string) || '[]'),
    food: JSON.parse((row.food as string) || '{}'),
    sodas: JSON.parse((row.sodas as string) || '[]'),
    // `|| '[]'` also covers a row read before migration 0011 added the column.
    water: JSON.parse((row.water as string) || '[]'),
    notes: (row.notes as string | null) ?? ''
  }
}

export function parseLabsRow(row: Record<string, unknown>) {
  return {
    date: row.date as string,
    fasting: !!row.fasting,
    sources: (JSON.parse((row.sources as string) || '[]') as string[]).map(toPdfUrl),
    markers: JSON.parse((row.markers as string) || '{}'),
    qualitative: JSON.parse((row.qualitative as string) || '[]'),
    // Per-reading provenance (migration 0021); {} on draws saved before it.
    readings: JSON.parse((row.readings as string | null | undefined) || '{}'),
    ai_summary: (row.ai_summary as string | null) ?? null,
    // Provenance (migration 0004); null for summaries written before it.
    ai_summary_model: (row.ai_summary_model as string | null | undefined) ?? null,
    ai_summary_prompt_hash: (row.ai_summary_prompt_hash as string | null | undefined) ?? null,
    ai_summary_at: (row.ai_summary_at as string | null | undefined) ?? null
  }
}

export function parseHealthMetricsRow(row: Record<string, unknown>): HealthMetricsEntry {
  return {
    date: row.date as string,
    vo2_max: (row.vo2_max as number | null) ?? null,
    body_fat_pct: (row.body_fat_pct as number | null) ?? null,
    lean_body_mass_lbs: (row.lean_body_mass_lbs as number | null) ?? null,
    sleep_total_min: (row.sleep_total_min as number | null) ?? null,
    sleep_rem_min: (row.sleep_rem_min as number | null) ?? null,
    sleep_deep_min: (row.sleep_deep_min as number | null) ?? null,
    sleep_core_min: (row.sleep_core_min as number | null) ?? null,
    sleep_awake_min: (row.sleep_awake_min as number | null) ?? null,
    recovery_score: (row.recovery_score as number | null) ?? null,
    strain: (row.strain as number | null) ?? null,
    sleep_performance_pct: (row.sleep_performance_pct as number | null) ?? null,
    // Migration 0015 (audit #43 item 56); `?? null` also covers a row read before it applied.
    steps: (row.steps as number | null | undefined) ?? null,
    active_kcal: (row.active_kcal as number | null | undefined) ?? null,
    basal_kcal: (row.basal_kcal as number | null | undefined) ?? null,
    resp_rate: (row.resp_rate as number | null | undefined) ?? null,
    spo2_pct: (row.spo2_pct as number | null | undefined) ?? null,
    waist_in: (row.waist_in as number | null | undefined) ?? null,
    dietary_water_oz: (row.dietary_water_oz as number | null | undefined) ?? null,
    sleep_start: (row.sleep_start as string | null | undefined) ?? null,
    sleep_end: (row.sleep_end as string | null | undefined) ?? null,
    // Migration 0016 (audit #43 item 57): Whoop's recovery/sleep extras.
    skin_temp_c: (row.skin_temp_c as number | null | undefined) ?? null,
    whoop_spo2_pct: (row.whoop_spo2_pct as number | null | undefined) ?? null,
    whoop_resp_rate: (row.whoop_resp_rate as number | null | undefined) ?? null,
    sleep_consistency_pct: (row.sleep_consistency_pct as number | null | undefined) ?? null,
    sleep_efficiency_pct: (row.sleep_efficiency_pct as number | null | undefined) ?? null,
    // Migration 0019: which device the night came from.
    sleep_source: (row.sleep_source as SleepSource | null | undefined) ?? null,
    // Migration 0027: the readings both feeds already carried.
    ...Object.fromEntries(HEALTH_EXTRA_FIELDS.map(f => [f, (row[f] as number | null | undefined) ?? null])) as Record<HealthExtraField, number | null>
  }
}

/**
 * Migration 0027's columns, all numbers: Apple Health's breathing disturbances, walking heart
 * rate, cardio recovery, daylight and gait; Whoop's resting heart rate and HRV, the night's need
 * and how it went, the nap, and the cycle's steps, energy and heart rate.
 */
export const HEALTH_EXTRA_FIELDS = [
  'breathing_disturbances', 'walking_hr_avg', 'cardio_recovery_bpm', 'daylight_min',
  'walking_speed_mph', 'walking_step_length_in', 'walking_asymmetry_pct', 'walking_double_support_pct',
  'whoop_rhr', 'whoop_hrv_ms',
  'sleep_need_min', 'sleep_need_baseline_min', 'sleep_debt_min', 'sleep_need_strain_min',
  'sleep_in_bed_min', 'sleep_disturbances', 'sleep_cycles', 'nap_min',
  'whoop_steps', 'whoop_kcal', 'day_avg_hr', 'day_max_hr'
] as const satisfies ReadonlyArray<keyof HealthMetricsEntry>
type HealthExtraField = (typeof HEALTH_EXTRA_FIELDS)[number]

export const HEALTH_METRIC_FIELDS = [
  'vo2_max', 'body_fat_pct', 'lean_body_mass_lbs',
  'sleep_total_min', 'sleep_rem_min', 'sleep_deep_min', 'sleep_core_min', 'sleep_awake_min',
  'recovery_score', 'strain', 'sleep_performance_pct',
  'steps', 'active_kcal', 'basal_kcal', 'resp_rate', 'spo2_pct', 'waist_in', 'dietary_water_oz',
  'sleep_start', 'sleep_end',
  'skin_temp_c', 'whoop_spo2_pct', 'whoop_resp_rate', 'sleep_consistency_pct', 'sleep_efficiency_pct',
  'sleep_source',
  ...HEALTH_EXTRA_FIELDS
] as const

export type HealthMetricField = (typeof HEALTH_METRIC_FIELDS)[number]
/** What a field holds: numbers throughout, except the two sleep stamps and the sleep source. */
export type HealthMetricValues = Partial<Record<HealthMetricField, number | string>>

/**
 * The night as one unit — total, stages, awake, stamps and the device it came from. Both sources
 * write it (Apple Health through the webhook, Whoop through its sync and webhook), and the whole
 * group moves together: a writer that supplies any of it supplies all of it, with nulls for what
 * it lacks, so a stageless session never leaves another source's stages beside its total.
 */
const SLEEP_GROUP: ReadonlySet<HealthMetricField> = new Set<HealthMetricField>([
  'sleep_total_min', 'sleep_rem_min', 'sleep_deep_min', 'sleep_core_min', 'sleep_awake_min', 'sleep_start', 'sleep_end', 'sleep_source'
])

/**
 * How much a night is worth, for choosing between the two sources (migration 0019): a staged
 * Apple Watch night (3) over Whoop's night (2) over a stageless Apple Health session (1) — the
 * Watch's nap on 2026-11-07, which replaced Whoop's night because it was delivered later. A row
 * from before the column (null source) is Apple Health's. Ties are the same source re-sent or
 * re-scored, and the newer write wins.
 */
const sleepRank = (t: string) => `CASE
  WHEN ${t}.sleep_source = 'whoop' THEN 2
  WHEN COALESCE(${t}.sleep_rem_min, 0) + COALESCE(${t}.sleep_deep_min, 0) + COALESCE(${t}.sleep_core_min, 0) > 0 THEN 3
  WHEN ${t}.sleep_total_min IS NOT NULL THEN 1
  ELSE 0 END`

// Shared by the Apple Health webhook and the Whoop sync task - health_metrics has no manual-entry
// UI, so whichever source has a value for a field just overwrites it (no null-only-patch needed)
// — except the night, which both sources write and the rank above arbitrates.
// One statement, not SELECT-then-INSERT: Whoop pushes sleep.updated and recovery.updated within
// moments of each other after a night, and on a date with no row yet both deliveries used to see
// "missing", race to INSERT, and the loser die on the PRIMARY KEY — a 502 that Whoop retried and
// the menu wore as ⚠ until the next clean sync. ON CONFLICT touches only this call's fields, so
// concurrent writers with different fields still merge instead of clobbering each other.
/** The health_metrics upsert for one date as a statement, or null when there is nothing to write. */
export function healthMetricsStatement(db: D1Database, date: string, fields: HealthMetricValues): D1PreparedStatement | null {
  const given = HEALTH_METRIC_FIELDS.filter(f => fields[f] != null)
  if (given.length === 0) return null
  const night = given.some(f => SLEEP_GROUP.has(f))
  const cols = night ? HEALTH_METRIC_FIELDS.filter(f => fields[f] != null || SLEEP_GROUP.has(f)) : given
  const wins = `(${sleepRank('excluded')}) >= (${sleepRank('health_metrics')})`
  return db.prepare(`
    INSERT INTO health_metrics (date, ${cols.join(', ')})
    VALUES (?1, ${cols.map((_, i) => `?${i + 2}`).join(', ')})
    ON CONFLICT(date) DO UPDATE SET ${cols.map(f => SLEEP_GROUP.has(f)
      ? `${f} = CASE WHEN ${wins} THEN excluded.${f} ELSE health_metrics.${f} END`
      : `${f} = excluded.${f}`).join(', ')}
  `).bind(date, ...cols.map(f => fields[f] ?? null))
}

export async function upsertHealthMetrics(db: D1Database, date: string, fields: HealthMetricValues): Promise<boolean> {
  const stmt = healthMetricsStatement(db, date, fields)
  if (!stmt) return false
  await stmt.run()
  return true
}

/**
 * Runs prepared statements in batches (one round trip each) instead of one await per row — the
 * Whoop sync, the health webhook and the snapshot used to loop `await …run()` over every date and
 * workout, a D1 round trip apiece (audit #42 item 35). A batch is one transaction, so the chunk
 * size keeps a single failure from rolling back more than a slice; twenty mirrors the demo reset.
 */
export async function runBatched(db: D1Database, statements: D1PreparedStatement[], size = 20): Promise<number> {
  for (let i = 0; i < statements.length; i += size) {
    await db.batch(statements.slice(i, i + size))
  }
  return statements.length
}

export function parseWorkoutRow(row: Record<string, unknown>) {
  return {
    id: row.id as number,
    external_id: (row.external_id as string | null) ?? null,
    date: row.date as string,
    workout_type: (row.workout_type as string | null) ?? null,
    start_time: (row.start_time as string | null) ?? null,
    duration_min: (row.duration_min as number | null) ?? null,
    calories: (row.calories as number | null) ?? null,
    avg_hr: (row.avg_hr as number | null) ?? null,
    max_hr: (row.max_hr as number | null) ?? null,
    distance_mi: (row.distance_mi as number | null) ?? null,
    // Migration 0016: Whoop's per-session strain and zone minutes; null from Apple and before it.
    strain: (row.strain as number | null | undefined) ?? null,
    hr_zones: parseHrZones(row.hr_zones),
    // Migration 0027: feet climbed, from either source; null before it and for a flat session.
    elevation_gain_ft: (row.elevation_gain_ft as number | null | undefined) ?? null
  }
}

/** The six zone minutes as stored (a JSON array), or null for anything else. */
function parseHrZones(raw: unknown): number[] | null {
  if (typeof raw !== 'string' || !raw) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) && parsed.every(v => typeof v === 'number') ? parsed : null
  }
  catch {
    return null
  }
}

export function parseVialRow(row: Record<string, unknown>) {
  return {
    id: row.id as number,
    compound: row.compound as string,
    supplier: (row.supplier as string | null) ?? null,
    vial_amount: row.vial_amount as number,
    vial_unit: (row.vial_unit as string) || 'mg',
    // Both undefined until the form/unit_count migration lands — every pre-existing row is a vial.
    form: normalizeForm(row.form),
    unit_count: (row.unit_count as number | null) ?? null,
    quantity: (row.quantity as number | null) ?? 1,
    status: (row.status as string) || 'sealed',
    opened_date: (row.opened_date as string | null) ?? null,
    bac_water_ml: (row.bac_water_ml as number | null) ?? null,
    lot: (row.lot as string | null) ?? null,
    expiry: (row.expiry as string | null) ?? null,
    cost: (row.cost as number | null) ?? null,
    notes: (row.notes as string | null) ?? null,
    created_at: (row.created_at as string | null) ?? null
  }
}

export function parsePlannedDrawRow(row: Record<string, unknown>): PlannedDraw {
  return {
    id: row.id as number,
    date: row.date as string,
    lab: (row.lab as string | null) ?? null,
    panel: (row.panel as string | null) ?? null,
    fasting: !!row.fasting,
    purpose: (row.purpose as string | null) ?? null,
    cycle_id: (row.cycle_id as number | null) ?? null,
    checkpoint_key: (row.checkpoint_key as CheckpointKey | null) ?? null,
    labs_date: (row.labs_date as string | null) ?? null,
    created_at: (row.created_at as string | null) ?? undefined
  }
}

export function parseDigestRow(row: Record<string, unknown>) {
  return {
    id: row.id as number,
    type: row.type as string,
    period_start: row.period_start as string,
    period_end: row.period_end as string,
    summary: row.summary as string,
    stats: JSON.parse((row.stats as string) || '{}'),
    created_at: (row.created_at as string | null) ?? null,
    model: (row.model as string | null | undefined) ?? null,
    prompt_hash: (row.prompt_hash as string | null | undefined) ?? null
  }
}

export interface WorkoutUpsert {
  external_id: string | null
  date: string
  workout_type: string | null
  start_time: string | null
  duration_min: number | null
  calories: number | null
  avg_hr: number | null
  max_hr: number | null
  distance_mi: number | null
  /** Whoop only (migration 0016); Apple's rows carry neither. */
  strain?: number | null
  hr_zones?: number[] | null
  /** Feet climbed (migration 0027); either source may carry it. */
  elevation_gain_ft?: number | null
}

const hrZonesJson = (w: WorkoutUpsert) => (w.hr_zones ? JSON.stringify(w.hr_zones) : null)

// Shared by the Apple Health webhook and the Whoop sync task. When external_id is present the
// row is upserted on it (idempotent re-sync). Without one, the UNIQUE(external_id) constraint
// offers no protection (SQLite treats NULLs as distinct) and Health Auto Export re-sends
// overlapping windows on a schedule — so id-less rows are deduped on their natural key
// (date + start_time + workout_type) instead of inserted unconditionally.
/**
 * A workout with an external id upserts in one statement — returned here so a sync can batch
 * dozens of them. Null for a workout without an id: that path needs a read first (upsertWorkout).
 */
export function workoutStatement(db: D1Database, w: WorkoutUpsert): D1PreparedStatement | null {
  if (!w.external_id) return null
  // One spelling per activity whichever source wrote it: Whoop's "disc-golf" and Apple's "Disc
  // Sports" both land as "Disc Golf", so the read-time merge can't flip the label between syncs.
  const workoutType = normalizeWorkoutType(w.workout_type)
  return db.prepare(`
    INSERT INTO workouts (external_id, date, workout_type, start_time, duration_min, calories, avg_hr, max_hr, distance_mi, strain, hr_zones, elevation_gain_ft)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
    ON CONFLICT(external_id) DO UPDATE SET
      date = excluded.date,
      workout_type = excluded.workout_type,
      start_time = excluded.start_time,
      duration_min = excluded.duration_min,
      calories = excluded.calories,
      avg_hr = excluded.avg_hr,
      max_hr = excluded.max_hr,
      distance_mi = excluded.distance_mi,
      strain = excluded.strain,
      hr_zones = excluded.hr_zones,
      elevation_gain_ft = excluded.elevation_gain_ft
  `).bind(w.external_id, w.date, workoutType, w.start_time, w.duration_min, w.calories, w.avg_hr, w.max_hr, w.distance_mi, w.strain ?? null, hrZonesJson(w), w.elevation_gain_ft ?? null)
}

/**
 * Many workouts in as few round trips as possible: the ones with an external id go in batches,
 * the rare id-less ones one at a time (their read-then-write cannot be batched).
 */
export async function upsertWorkouts(db: D1Database, workouts: WorkoutUpsert[]): Promise<number> {
  const statements: D1PreparedStatement[] = []
  for (const w of workouts) {
    const stmt = workoutStatement(db, w)
    if (stmt) statements.push(stmt)
    else await upsertWorkout(db, w)
  }
  await runBatched(db, statements)
  return workouts.length
}

export async function upsertWorkout(db: D1Database, w: WorkoutUpsert): Promise<void> {
  const stmt = workoutStatement(db, w)
  if (stmt) {
    await stmt.run()
  }
  else {
    const workoutType = normalizeWorkoutType(w.workout_type)
    // `IS` instead of `=` so NULL start_time/workout_type still match their own kind.
    const existing = await db.prepare(`
      SELECT id FROM workouts
      WHERE external_id IS NULL AND date = ?1 AND start_time IS ?2 AND workout_type IS ?3
    `).bind(w.date, w.start_time, workoutType).first<{ id: number }>()

    if (existing) {
      await db.prepare(`
        UPDATE workouts SET duration_min = ?2, calories = ?3, avg_hr = ?4, max_hr = ?5, distance_mi = ?6, elevation_gain_ft = ?7
        WHERE id = ?1
      `).bind(existing.id, w.duration_min, w.calories, w.avg_hr, w.max_hr, w.distance_mi, w.elevation_gain_ft ?? null).run()
    }
    else {
      await db.prepare(`
        INSERT INTO workouts (date, workout_type, start_time, duration_min, calories, avg_hr, max_hr, distance_mi, strain, hr_zones, elevation_gain_ft)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
      `).bind(w.date, workoutType, w.start_time, w.duration_min, w.calories, w.avg_hr, w.max_hr, w.distance_mi, w.strain ?? null, hrZonesJson(w), w.elevation_gain_ft ?? null).run()
    }
  }
}

export function parseDexaRow(row: Record<string, unknown>) {
  return {
    date: row.date as string,
    weight_lbs: row.weight_lbs as number,
    sources: (JSON.parse((row.sources as string) || '[]') as string[]).map(toPdfUrl),
    total: JSON.parse(row.total as string),
    regions: JSON.parse(row.regions as string),
    vat: row.vat ? JSON.parse(row.vat as string) : undefined,
    ag_ratio: (row.ag_ratio as number | null) ?? undefined,
    bone_density: row.bone_density ? JSON.parse(row.bone_density as string) : undefined,
    symmetry: row.symmetry ? JSON.parse(row.symmetry as string) : undefined,
    // AI summary + provenance (migration 0006); null until one is generated for the scan.
    ai_summary: (row.ai_summary as string | null | undefined) ?? null,
    ai_summary_model: (row.ai_summary_model as string | null | undefined) ?? null,
    ai_summary_prompt_hash: (row.ai_summary_prompt_hash as string | null | undefined) ?? null,
    ai_summary_at: (row.ai_summary_at as string | null | undefined) ?? null
  }
}
