import type { ProtocolRule } from '#shared/utils/protocolRules'
import type { ProtocolData } from '#shared/utils/protocolStore'
import { fmtDay, scheduleContext } from '#shared/utils/protocolProse'
import { diffDays, eachDay, roundTo, shiftDays } from '#shared/utils/dates'
import { mean } from '#shared/utils/stats'
import { computeTrends, formatTrendLines, type TrendFinding } from '#shared/utils/trends'
import { fmtSodaOz, sodaTotals, type SodaTotals } from '#shared/utils/soda'
import { LATE_CAFFEINE_HOUR, drinkTotals, hydrationOz, isSodaEntry, lateCaffeineMg, sodasOnly } from '#shared/utils/drinks'
import { fmtWaterOz, waterTotals } from '#shared/utils/water'
import { caffeineDayFact, dayUnderWayFact, intakeTargetsFor, proteinTargetDayFact, proteinTargetWeekFact, sodiumFibreFact, waterGoalDayFact, waterGoalWeekFact, type IntakeTargets } from '#shared/utils/intakeTargets'
import type { LeanScan } from '#shared/utils/proteinTarget'
import { bpGoal, bpLabel, bpWeekAverage, type BpReading, type BpWeek } from '#shared/utils/bloodPressure'
import { TREND_LOOKBACK_DAYS, describeTrend, weighInsOf, weightTrend } from '#shared/utils/weightTrend'
import { MEAL_SLOTS, MEAL_SLOT_LABELS, dayNutrition, hasFullFigures, isWholeDay, mealHistory, type EstimateIndex } from '#shared/utils/nutrition'
import { CHRONIC_DAYS, readiness } from '#shared/utils/readiness'
import { SCORECARD_FACT_HEAD, bedtimeDayFact, readinessDayFact, readinessWeekFact, scorecardFactLines } from '#shared/utils/digestCues'
import { offBaseline, offBaselineFact, offBaselineWeekFact } from '#shared/utils/offBaseline'
import { weeklyScorecard } from '#shared/utils/weeklyScorecard'
import { isTrainingType } from '#shared/utils/trainingSplit'
import { phaseIntent } from '#shared/utils/phase'
import type { HealthMetricsEntry, JournalRow, SodaEntry, WorkoutEntry } from '#shared/types/journal'

// The digest's fact sheet: reads a period's vitals / sleep / recovery / doses / workouts from D1
// and renders them as the plain lines the prompt hands the model (digestPrompts.ts), plus the
// stats stored beside the recap. Every number the model cites is computed here, not by it.

function fmtDuration(min: number): string {
  // Round the total BEFORE splitting: floor/round separately turned a weekly average of 419.7
  // into "6h 60m" — in the AI prompt, no less.
  const total = Math.round(min)
  const h = Math.floor(total / 60)
  const m = total % 60
  return h ? `${h}h ${m}m` : `${m}m`
}

const avg = mean

// compound → the dates it was logged, the shape tallySchedule scores against.
function doseDatesOf(entries: JournalRow[]): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>()
  for (const e of entries) {
    for (const p of e.peptides ?? []) {
      if (!p.compound) continue
      let set = map.get(p.compound)
      if (!set) map.set(p.compound, set = new Set())
      set.add(e.date)
    }
  }
  return map
}

// --- D1 reads ---

// The columns the digest reads (see the SELECTs below).
type HealthRow = Pick<HealthMetricsEntry,
  'date' | 'recovery_score' | 'strain' | 'sleep_total_min' | 'sleep_performance_pct'
  | 'sleep_deep_min' | 'sleep_rem_min' | 'body_fat_pct' | 'lean_body_mass_lbs' | 'steps' | 'sleep_start'
  | 'skin_temp_c' | 'whoop_resp_rate' | 'resp_rate' | 'whoop_rhr'>
type WorkoutRow = Pick<WorkoutEntry, 'date' | 'workout_type' | 'duration_min' | 'calories' | 'avg_hr' | 'hr_zones'> & { strain?: number | null }

const JOURNAL_COLS = `date, weight_lbs, bp_systolic, bp_diastolic, rhr, ${PREFERRED_HRV_SQL} AS hrv, peptides, sodas, water, food, notes`

// Rows are parsed by server/utils/db.ts parseJournalRow — the one copy. This file carried its own
// (notes null instead of '', no reconstitutions) until audit #42 item 40.

/**
 * The period's meal log against the figures (library, hand entries, model estimates): how many
 * days logged food, kcal and protein per day over the days logged through to dinner whose meals
 * ALL have figures (the hub's own rule — a lunch-only day read as a light one, audit #43 item 34),
 * and the three most-logged meals.
 */
function foodSummary(entries: JournalRow[], estimates: EstimateIndex) {
  const days = entries.filter(e => MEAL_SLOTS.some(s => e.food?.[s]?.trim()))
  let covered = 0
  let kcal = 0
  let protein = 0
  for (const e of days) {
    if (!isWholeDay(e)) continue
    const n = dayNutrition(e, estimates)
    if (!hasFullFigures(n)) continue
    covered++
    kcal += n.kcal
    protein += n.protein_g
  }
  const top = mealHistory(days).slice(0, 3).map(h => (h.count > 1 ? `${h.text} ×${h.count}` : h.text))
  return {
    daysLogged: days.length,
    daysCovered: covered,
    kcal: covered ? Math.round(kcal / covered) : 0,
    protein_g: covered ? Math.round(protein / covered) : 0,
    top
  }
}

/** Days of a range that logged any water, and the oz/day over just those days — unlogged days are unknown, not zero. */
function waterSummary(entries: JournalRow[]): { days: number, oz: number, perDay: number } {
  // A day's water is its pours plus its sports drinks (shared/utils/drinks.ts hydrationOz).
  const logged = entries.filter(e => hydrationOz(e) > 0)
  const days = logged.length
  const oz = Math.round(logged.reduce((s, e) => s + hydrationOz(e), 0) * 10) / 10
  return { days, oz, perDay: days ? Math.round(oz / days) : 0 }
}

async function journalInRange(db: D1Database, start: string, end: string): Promise<JournalRow[]> {
  const { results } = await db.prepare(
    `SELECT ${JOURNAL_COLS} FROM journal_entries WHERE date >= ?1 AND date <= ?2 ORDER BY date ASC`
  ).bind(start, end).all()
  return (results ?? []).map(parseJournalRow)
}

async function healthInRange(db: D1Database, start: string, end: string): Promise<HealthRow[]> {
  const { results } = await db.prepare(
    'SELECT date, recovery_score, strain, sleep_total_min, sleep_performance_pct, sleep_deep_min, sleep_rem_min, body_fat_pct, lean_body_mass_lbs, steps, sleep_start, skin_temp_c, whoop_resp_rate, resp_rate, whoop_rhr FROM health_metrics WHERE date >= ?1 AND date <= ?2 ORDER BY date ASC'
  ).bind(start, end).all()
  return (results ?? []).map(r => ({
    date: r.date as string,
    recovery_score: (r.recovery_score as number | null) ?? null,
    strain: (r.strain as number | null) ?? null,
    sleep_total_min: (r.sleep_total_min as number | null) ?? null,
    sleep_performance_pct: (r.sleep_performance_pct as number | null) ?? null,
    sleep_deep_min: (r.sleep_deep_min as number | null) ?? null,
    sleep_rem_min: (r.sleep_rem_min as number | null) ?? null,
    body_fat_pct: (r.body_fat_pct as number | null) ?? null,
    lean_body_mass_lbs: (r.lean_body_mass_lbs as number | null) ?? null,
    steps: (r.steps as number | null) ?? null,
    sleep_start: (r.sleep_start as string | null) ?? null,
    // The night's body signals, for the off-baseline cue (shared/utils/offBaseline.ts).
    skin_temp_c: (r.skin_temp_c as number | null) ?? null,
    whoop_resp_rate: (r.whoop_resp_rate as number | null) ?? null,
    resp_rate: (r.resp_rate as number | null) ?? null,
    whoop_rhr: (r.whoop_rhr as number | null) ?? null
  }))
}

/**
 * Every weigh-in on or before `end`, oldest first. The trend is a running average with a long
 * memory, and the pages run it over the whole history: over six weeks only, the digest's trend
 * could sit a tenth of a pound off the tile and the scorecard it is printed beside.
 */
async function weighInsThrough(db: D1Database, end: string): Promise<Array<{ date: string, weight_lbs: number }>> {
  const { results } = await db.prepare(
    'SELECT date, weight_lbs FROM journal_entries WHERE weight_lbs IS NOT NULL AND date <= ?1 ORDER BY date ASC'
  ).bind(end).all<{ date: string, weight_lbs: number }>()
  return results ?? []
}

const fmtSteps = (n: number) => Math.round(n).toLocaleString('en-US')

async function workoutsInRange(db: D1Database, start: string, end: string): Promise<WorkoutRow[]> {
  const { results } = await db.prepare(
    'SELECT * FROM workouts WHERE date >= ?1 AND date <= ?2 ORDER BY date ASC'
  ).bind(start, end).all()
  // Merge Whoop/Apple/Peloton recordings of the same session so counts and totals aren't inflated.
  return mergeWorkouts((results ?? []).map(parseWorkoutRow))
}

// The most recent weigh-in strictly before `date`, for the weight delta — a row WITH a weight,
// not merely the previous row: a soda or water tap creates a journal row with no vitals, and
// reading that as "the prior entry" lost the delta whenever yesterday was tap-only (audit #42
// item 13). The delta line names the day it compares against, so a weigh-in from several days
// back reads honestly.
async function priorWeighIn(db: D1Database, date: string): Promise<{ date: string, weight_lbs: number } | null> {
  const row = await db.prepare(
    'SELECT date, weight_lbs FROM journal_entries WHERE date < ?1 AND weight_lbs IS NOT NULL ORDER BY date DESC LIMIT 1'
  ).bind(date).first<{ date: string, weight_lbs: number }>()
  return row ?? null
}

// Dates of lab draws inside the period, so the digest can point at fresh results.
async function labDatesInRange(db: D1Database, start: string, end: string): Promise<string[]> {
  const { results } = await db.prepare(
    'SELECT date FROM labs_entries WHERE date >= ?1 AND date <= ?2 ORDER BY date ASC'
  ).bind(start, end).all()
  return (results ?? []).map(r => r.date as string)
}

// --- line helpers ---

// "5 (coke zero x3, dr pepper x2)" plus ounces — freeform drink names are normalized
// (trim/lowercase) before counting so near-duplicate spellings don't split the tally, and the
// size labels are parsed for volume (shared/utils/soda.ts) because ounces, not count, is the
// number that tracks the goal.
function sodaSummary(entries: JournalRow[]): SodaTotals & { breakdown: string } {
  const byDrink = new Map<string, { label: string, n: number }>()
  const all: SodaEntry[] = []
  for (const e of entries) {
    // Sodas only: the drink list also holds sports drinks and coffee (otherDrinksLine has those).
    for (const s of sodasOnly(e.sodas)) {
      all.push(s)
      const label = (s.drink ?? 'unspecified').trim() || 'unspecified'
      const key = label.toLowerCase()
      const cur = byDrink.get(key) ?? { label, n: 0 }
      cur.n++
      byDrink.set(key, cur)
    }
  }
  const breakdown = [...byDrink.values()].sort((a, b) => b.n - a.n).map(d => d.n > 1 ? `${d.label} x${d.n}` : d.label).join(', ')
  return { ...sodaTotals(all), breakdown }
}

// "2, ~15 oz (Sprite, Cherry Coke)"; over several days also "~24 oz/day".
function sodaLine(s: SodaTotals & { breakdown: string }, days = 1): string {
  const oz = fmtSodaOz(s)
  const perDay = days > 1 && s.oz ? `, ~${Math.round(s.oz / days)} oz/day` : ''
  return `${s.count}${oz ? `, ${oz}${perDay}` : ''} (${s.breakdown})`
}

// "Gatorade 20oz bottle x2, Coffee 16oz cup" — the logged drinks that are not sodas, or ''.
function otherDrinksLine(entries: JournalRow[]): string {
  const counts = new Map<string, number>()
  for (const e of entries) {
    for (const s of e.sodas ?? []) {
      if (isSodaEntry(s)) continue
      const label = [s.drink?.trim() || 'drink', s.size?.trim()].filter(Boolean).join(' ')
      counts.set(label, (counts.get(label) ?? 0) + 1)
    }
  }
  return [...counts].map(([label, n]) => n > 1 ? `${label} x${n}` : label).join(', ')
}

// "Caffeine: 150 mg from drinks, last at 16:20, 109 mg after 14:00" for one day; over a range
// the daily average and how many days had late caffeine. '' when the drinks carried none.
function caffeineLine(entries: JournalRow[], estimates: EstimateIndex): string {
  const days = entries.map(e => ({ t: drinkTotals(e.sodas, estimates.drinks), late: lateCaffeineMg(e.sodas, estimates.drinks) })).filter(d => d.t.caffeine_mg > 0)
  if (!days.length) return ''
  if (entries.length === 1) {
    const { t, late } = days[0]!
    return caffeineDayFact(t.caffeine_mg, t.lastCaffeine, late, LATE_CAFFEINE_HOUR)
  }
  const total = days.reduce((s, d) => s + d.t.caffeine_mg, 0)
  const lateDays = days.filter(d => d.late > 0).length
  return `Caffeine: ~${Math.round(total / days.length)} mg/day from logged drinks over ${days.length} day${days.length === 1 ? '' : 's'}${lateDays ? `, with caffeine after ${LATE_CAFFEINE_HOUR}:00 on ${lateDays} of them` : ''}`
}

// Dated journal notes as one fact-sheet line; notes are freeform so newlines are flattened
// and each is capped to keep the prompt bounded.
function noteLines(entries: JournalRow[]): string[] {
  return entries
    .filter(e => e.notes?.trim())
    .map((e) => {
      const flat = e.notes!.trim().replace(/\s*\n+\s*/g, ' / ')
      return `${fmtDay(e.date)}: "${flat.length > 280 ? flat.slice(0, 277) + '...' : flat}"`
    })
}

function tallyDoses(entries: JournalRow[]) {
  const map = new Map<string, { days: Set<string>, total: number, unit: string }>()
  for (const e of entries) {
    for (const p of e.peptides ?? []) {
      if (!p.compound) continue
      const cur = map.get(p.compound) ?? { days: new Set<string>(), total: 0, unit: p.unit }
      cur.days.add(e.date)
      cur.total += p.dose
      map.set(p.compound, cur)
    }
  }
  return [...map.entries()]
    .map(([compound, v]) => ({ compound, days: v.days.size, total: roundTo(v.total, 2), unit: v.unit }))
    .sort((a, b) => b.days - a.days)
}

/**
 * The water goal and protein target in force on `asOf` (shared/utils/intakeTargets.ts): the
 * profile's settings, and the DEXA scans the lean-based protein rule reads. A database without
 * either table yet reads as nothing set; any other failure propagates rather than passing the
 * tracker's default off as the owner's goal. `profile` and `scans` (every scan, as the pages
 * hold them) ride along for the weekly scorecard, which also reads the training phase and prices
 * a pound from the scans.
 */
interface IntakeContext {
  targets: IntakeTargets
  profile: Record<string, string>
  scans: Array<{ date: string, total: LeanScan['total'] & { fat_mass_lbs?: number | null } }>
}
async function intakeTargetsOn(db: D1Database, asOf: string): Promise<IntakeContext> {
  const optional = async <T>(read: () => Promise<T[]>): Promise<T[]> => {
    try {
      return await read()
    }
    catch (err) {
      if (isMissingTable(err)) return []
      throw err
    }
  }
  const [facts, scans] = await Promise.all([
    optional(async () => (await db.prepare('SELECT key, value FROM profile WHERE key IN (\'water_goal_oz\', \'protein_target_g\', \'protein_per_lb_lean\', \'phase\', \'target_rate_lb_wk\', \'phase_since\')').all<{ key: string, value: string }>()).results ?? []),
    // Every scan: the protein rule takes the latest on or before `asOf` itself (proteinTargetFor).
    optional(async () => (await db.prepare('SELECT date, total FROM dexa_entries ORDER BY date ASC').all<{ date: string, total: string | null }>()).results ?? [])
  ])
  const profile = Object.fromEntries(facts.map(r => [r.key, r.value]))
  const parsed = scans.map(s => ({ date: s.date, total: JSON.parse(s.total || '{}') as IntakeContext['scans'][number]['total'] }))
  return { targets: intakeTargetsFor(profile, parsed, asOf), profile, scans: parsed }
}

/**
 * The owner's blood-pressure goal (profile `bp_goal`), or the default when none is set, the text
 * is not a reading, or the database has no profile table yet. Any other failure propagates, like
 * the intake targets above: this used to answer the default for ANY failed read, so one blip
 * while a recap was being built judged the week against 130/80 instead of the owner's goal
 * (audit #44 item 56).
 */
async function bpGoalOf(db: D1Database): Promise<BpReading> {
  try {
    const row = await db.prepare('SELECT value FROM profile WHERE key = ?1').bind('bp_goal').first<{ value: string }>()
    return bpGoal(row?.value)
  }
  catch (err) {
    if (isMissingTable(err)) return bpGoal(null)
    throw err
  }
}

/** "7-day average 122/74 over 5 readings: elevated by the AHA categories; goal under 130/80 met" */
function bpWeekText(w: BpWeek): string {
  return `${w.days}-day average ${w.systolic}/${w.diastolic} over ${w.n} reading${w.n === 1 ? '' : 's'}: ${w.category.label} by the AHA categories; goal under ${w.goal.systolic}/${w.goal.diastolic} ${w.met ? 'met' : 'not met'}`
}

export interface DigestFacts {
  lines: string[]
  stats: Record<string, unknown>
  /** Whether the period has anything worth a recap; baselines and schedule lines don't count. */
  hasData: boolean
}

// --- Daily ---

// `rules` is the effective dosing schedule (standing + planned cycles) and `today` the
// home-timezone date, both for the schedule check — see scheduleContext in protocolProse.ts.
// `clock` is the home-timezone time (HH:MM) the recap is being written at. It matters only when
// `date` is today (the dashboard's same-day regenerate): the day's intake and activity lines are
// then running totals and say so, and the sheet opens with the hour (dayUnderWayFact). The cron
// writes yesterday, a closed day, and none of this applies.
export async function dailyDigestFacts(db: D1Database, date: string, rules: ProtocolRule[], today: string, clock?: string | null): Promise<DigestFacts> {
  const openAt = clock && date >= today ? clock : null
  const soFar = openAt ? ' so far' : ''
  const [journal, health, workouts, prev, baseJournal, monthHealth, labDates, estimates, trendJournal, { targets }, weighIns] = await Promise.all([
    journalInRange(db, date, date),
    healthInRange(db, date, date),
    workoutsInRange(db, date, date),
    priorWeighIn(db, date),
    journalInRange(db, shiftDays(date, -7), shiftDays(date, -1)),
    // The four weeks before the day: the readiness cue's strain windows; the last seven of them
    // are the comparison baseline.
    healthInRange(db, shiftDays(date, -CHRONIC_DAYS), shiftDays(date, -1)),
    labDatesInRange(db, date, date),
    loadEstimateIndex(db),
    // Six weeks of mornings: the HRV baseline the readiness cue reads.
    journalInRange(db, shiftDays(date, -TREND_LOOKBACK_DAYS), date),
    // The "Water goal" and "Protein target" lines the prompt's ground rules read (audit #44 item 33).
    intakeTargetsOn(db, date),
    weighInsThrough(db, date)
  ])
  const entry = journal[0] ?? null
  const h = health[0] ?? null
  const baseHealth = monthHealth.filter(x => x.date >= shiftDays(date, -7))

  const lines: string[] = []
  // Lines worked out from the history, or that the watch files by itself every day (audit #44
  // item 82): they inform a recap, they never make an empty day worth one — see hasData.
  let derived = 0
  const context = (line: string) => {
    lines.push(line)
    derived++
  }
  const wt = weightTrend(weighInsOf(weighIns), date)
  if (entry?.weight_lbs != null) {
    const delta = prev?.weight_lbs != null ? `${entry.weight_lbs - prev.weight_lbs >= 0 ? '+' : ''}${roundTo(entry.weight_lbs - prev.weight_lbs)} vs ${fmtDay(prev.date)}` : ''
    lines.push(`Weight: ${entry.weight_lbs} lbs (${[describeTrend(wt), delta].filter(Boolean).join('; ')})`)
  }
  const bp = bpLabel(entry)
  if (bp) {
    // One reading is noise; the week's average and its AHA category ride with it (item 83).
    const week = bpWeekAverage([...baseJournal, ...journal], date, await bpGoalOf(db))
    lines.push(`Blood pressure: ${bp}${week && week.n > 1 ? ` (${bpWeekText(week)})` : ''}`)
  }
  if (entry?.rhr != null) lines.push(`Resting HR: ${entry.rhr} bpm`)
  if (entry?.hrv != null) lines.push(`HRV: ${entry.hrv} ms`)
  if (h?.recovery_score != null) lines.push(`Whoop recovery: ${h.recovery_score}%`)
  if (h?.strain != null) lines.push(`Whoop strain${soFar}: ${roundTo(h.strain)}`)
  if (h?.sleep_total_min != null) {
    const stages = [
      h.sleep_deep_min != null ? `${fmtDuration(h.sleep_deep_min)} deep` : null,
      h.sleep_rem_min != null ? `${fmtDuration(h.sleep_rem_min)} REM` : null
    ].filter(Boolean)
    lines.push(`Sleep: ${fmtDuration(h.sleep_total_min)}${h.sleep_performance_pct != null ? ` (${h.sleep_performance_pct}% performance)` : ''}${stages.length ? ` — ${stages.join(', ')}` : ''}`)
    // When that night began, against the nights before it: a late one explains a short one.
    const bedtime = bedtimeDayFact(h.sleep_start, baseHealth.filter(x => (x.sleep_total_min ?? 0) > 0).map(x => x.sleep_start))
    if (bedtime) context(bedtime)
  }
  // The cue the home page showed for the day: an easy day, a steady one, or good to train.
  const cue = readiness(trendJournal, [...monthHealth, ...health], date)
  if (cue) context(readinessDayFact(cue))
  // The night's skin temp, breathing rate and resting HR against their own four weeks (audit #44
  // item 84): said only when two ran well over — the home page's line under the cue.
  const offLine = offBaselineFact(offBaseline(trendJournal, [...monthHealth, ...health], date))
  if (offLine) context(offLine)

  const doses = (entry?.peptides ?? []).map(p => `${p.compound} ${p.dose}${p.unit}`)
  if (doses.length) lines.push(`Doses logged: ${doses.join(', ')}`)
  else lines.push('Doses logged: none')

  if (workouts.length) {
    lines.push(`Workouts${soFar}: ${workouts.map(w => `${w.workout_type ?? 'Workout'}${w.duration_min != null ? ` ${w.duration_min}min` : ''}${w.calories != null ? ` ${w.calories}kcal` : ''}${w.strain != null ? ` strain ${w.strain}` : ''}`).join('; ')}`)
  }
  if (h?.steps != null && h.steps > 0) context(`Steps${soFar}: ${fmtSteps(h.steps)}`)

  const sodas = sodaSummary(journal)
  if (sodas.count) lines.push(`Sodas${soFar}: ${sodaLine(sodas)}`)
  const others = otherDrinksLine(journal)
  if (others) lines.push(`Other drinks (not sodas): ${others}`)
  const caffeine = caffeineLine(journal, estimates)
  if (caffeine) lines.push(caffeine)

  // Pours plus the day's sports drinks, which count toward the water goal.
  const pours = waterTotals(entry?.water)
  const water = { count: pours.count, oz: hydrationOz(entry) }
  const sportsOz = drinkTotals(entry?.sodas).hydratingOz
  if (water.oz) {
    lines.push(`Water${soFar}: ${fmtWaterOz(water.oz)}${pours.count ? ` over ${pours.count} pour${pours.count === 1 ? '' : 's'}` : ''}${sportsOz ? ` (incl. ${sportsOz} oz of sports drink)` : ''}`)
    // Only beside a water line: a day with none logged is unknown, and gets no goal to miss.
    // On a day still under way the remainder is "to go", never "short".
    lines.push(waterGoalDayFact(targets, water.oz, openAt))
  }

  // The meals as typed, then the day's total — a floor while any meal has no figures.
  const mealSlots = MEAL_SLOTS.filter(s => entry?.food?.[s]?.trim())
  const nutrition = dayNutrition(entry, estimates)
  if (mealSlots.length) {
    const list = mealSlots.map(s => `${MEAL_SLOT_LABELS[s].toLowerCase()} — ${entry!.food[s]!.trim()}`).join('; ')
    const missing = nutrition.missing.length
    const allLabel = nutrition.meals.every(m => !m.estimate || m.estimate.source !== 'ai')
    const figures = nutrition.estimated
      ? ` ${allLabel ? 'Label figures' : 'Est.'} ≈ ${Math.round(nutrition.kcal)} kcal, ${Math.round(nutrition.protein_g)} g protein, ${Math.round(nutrition.carbs_g)} g carbs, ${Math.round(nutrition.fat_g)} g fat`
      + `${nutrition.sodaKcal ? ` (incl. ~${nutrition.sodaKcal} kcal from drinks)` : ''}`
      + `${missing ? `; ${missing} meal${missing === 1 ? '' : 's'} without figures yet, so this is a floor` : ''}.`
      : ''
    lines.push(`Meals: ${list}.${figures}`)
    // Judged only on a day logged through to dinner with figures for every meal; else a floor.
    if (targets.protein && nutrition.estimated) lines.push(proteinTargetDayFact(targets.protein, nutrition.protein_g, isWholeDay(entry!) && hasFullFigures(nutrition)))
  }
  // Sodium and fibre (item 71): meals that carry a figure plus the drinks' sodium; a floor
  // while any logged meal has none.
  // Complete only on a day logged through to dinner (audit #44 item 34).
  const sodiumFibre = sodiumFibreFact(nutrition, entry != null && isWholeDay(entry))
  if (sodiumFibre) lines.push(sodiumFibre)

  const notes = noteLines(journal)
  if (notes.length) lines.push(`Your note for the day — ${notes.join('; ')}`)

  if (labDates.length) lines.push('Labs were drawn this day — results are on the labs page.')

  const stats = {
    weight_lbs: entry?.weight_lbs ?? null,
    weight_trend: wt.trend,
    weight_rate_wk: wt.ratePerWeek,
    rhr: entry?.rhr ?? null,
    hrv: entry?.hrv ?? null,
    recovery: h?.recovery_score ?? null,
    strain: h?.strain != null ? roundTo(h.strain) : null,
    sleep_min: h?.sleep_total_min ?? null,
    doses: doses.length,
    workouts: workouts.length,
    sodas: sodas.count,
    soda_oz: sodas.oz || null,
    water_oz: water.oz || null,
    kcal_est: nutrition.estimated ? Math.round(nutrition.kcal) : null,
    protein_g_est: nutrition.estimated ? Math.round(nutrition.protein_g) : null
  }

  // Baseline is context, not data — decide whether the day is worth summarizing first.
  // The gaps endpoint (server/api/journal/digest/gaps.get.ts) mirrors these signals in SQL so
  // "fill gaps" never offers a day this line would skip — change one, change both.
  const hasData = lines.length - derived > 1 || doses.length > 0 || workouts.length > 0

  // The hour, first on the sheet when the day is still under way — added after the hasData
  // decision, like the schedule check below, so it never makes an empty day look worth a recap.
  if (openAt) lines.unshift(dayUnderWayFact(openAt))

  // Planned vs logged, with the weekday already resolved — pushed after the hasData decision
  // because it says something even on an empty day.
  const schedule = scheduleContext(rules, date, date, doseDatesOf(journal), today)
  if (schedule) lines.push(schedule)

  const base: string[] = []
  const bWeight = avg(baseJournal.map(e => e.weight_lbs!))
  if (bWeight != null) base.push(`avg weight ${roundTo(bWeight)} lbs`)
  const bRhr = avg(baseJournal.map(e => e.rhr!))
  if (bRhr != null) base.push(`avg resting HR ${roundTo(bRhr)} bpm`)
  const bHrv = avg(baseJournal.map(e => e.hrv!))
  if (bHrv != null) base.push(`avg HRV ${roundTo(bHrv)} ms`)
  const bRec = avg(baseHealth.map(x => x.recovery_score!))
  if (bRec != null) base.push(`avg recovery ${roundTo(bRec)}%`)
  const bSleep = avg(baseHealth.map(x => x.sleep_total_min!))
  if (bSleep != null) base.push(`avg sleep ${fmtDuration(bSleep)}`)
  const bSteps = avg(baseHealth.map(x => x.steps!).filter(v => v != null && v > 0))
  if (bSteps != null) base.push(`avg steps ${fmtSteps(bSteps)}`)
  if (base.length) lines.push(`Prior 7 days, for comparison: ${base.join(', ')}`)

  return { lines, stats, hasData }
}

// --- Weekly ---

export async function weeklyDigestFacts(db: D1Database, start: string, end: string, rules: ProtocolRule[], today: string): Promise<DigestFacts> {
  const prevStart = shiftDays(start, -7)
  const prevEnd = shiftDays(start, -1)
  const [journal, spanHealth, workouts, prevJournal, prevWorkouts, labDates, estimates, trendJournal, { targets, profile, scans }, weighIns] = await Promise.all([
    journalInRange(db, start, end),
    // From four weeks before the week began: each day's readiness cue reads the 28 days of strain
    // before it. The week's own rows and the previous week's are cut from the same read.
    healthInRange(db, shiftDays(start, -CHRONIC_DAYS), end),
    workoutsInRange(db, start, end),
    journalInRange(db, prevStart, prevEnd),
    workoutsInRange(db, prevStart, prevEnd),
    labDatesInRange(db, start, end),
    loadEstimateIndex(db),
    // Six weeks: the HRV baselines of the week's cues, and the scorecard's 28 days of intake.
    journalInRange(db, shiftDays(end, -TREND_LOOKBACK_DAYS), end),
    intakeTargetsOn(db, end),
    weighInsThrough(db, end)
  ])
  const health = spanHealth.filter(x => x.date >= start)
  const prevHealth = spanHealth.filter(x => x.date >= prevStart && x.date <= prevEnd)

  const weights = journal.map(e => e.weight_lbs).filter((v): v is number => v != null)
  const lines: string[] = []
  // The trend and its rate carry the week (shared/utils/weightTrend.ts); the first-to-last
  // delta the line used to lead with is two single weigh-ins, mostly water.
  const wt = weightTrend(weighInsOf(weighIns), end)
  if (weights.length) {
    const last = weights[weights.length - 1]!
    lines.push(`Weight: ${last} lbs on the last weigh-in; ${describeTrend(wt)}; week avg ${roundTo(avg(weights)!)}, range ${Math.min(...weights)}–${Math.max(...weights)}`)
  }
  const rhr = avg(journal.map(e => e.rhr!).filter(v => v != null))
  if (rhr != null) lines.push(`Avg resting HR: ${roundTo(rhr)} bpm`)
  const hrv = avg(journal.map(e => e.hrv!).filter(v => v != null))
  if (hrv != null) lines.push(`Avg HRV: ${roundTo(hrv)} ms`)

  const sysVals = journal.map(e => e.bp_systolic).filter((v): v is number => v != null)
  const diaVals = journal.map(e => e.bp_diastolic).filter((v): v is number => v != null)
  const bpSys = avg(sysVals)
  const bpDia = avg(diaVals)
  if (bpSys != null && bpDia != null) {
    lines.push(`Avg blood pressure: ${Math.round(bpSys)}/${Math.round(bpDia)} (systolic range ${Math.min(...sysVals)}–${Math.max(...sysVals)}, ${sysVals.length} readings)`)
    // The same week as full readings, against the AHA categories and the goal (item 83).
    const week = bpWeekAverage(journal, end, await bpGoalOf(db), diffDays(start, end) + 1)
    if (week) lines.push(`Blood pressure, read as a clinician would: ${bpWeekText(week)}`)
  }

  const rec = avg(health.map(h => h.recovery_score!).filter(v => v != null))
  if (rec != null) lines.push(`Avg Whoop recovery: ${roundTo(rec)}%`)
  const strain = avg(health.map(h => h.strain!).filter(v => v != null))
  if (strain != null) lines.push(`Avg Whoop strain: ${roundTo(strain)}`)
  const sleep = avg(health.map(h => h.sleep_total_min!).filter(v => v != null))
  if (sleep != null) {
    const deep = avg(health.map(h => h.sleep_deep_min!))
    const rem = avg(health.map(h => h.sleep_rem_min!))
    const stages = [
      deep != null ? `${fmtDuration(deep)} deep` : null,
      rem != null ? `${fmtDuration(rem)} REM` : null
    ].filter(Boolean)
    lines.push(`Avg sleep: ${fmtDuration(sleep)}/night${stages.length ? ` (${stages.join(', ')})` : ''}`)
  }
  // What the home page called each morning of the week (audit #44 item 82).
  const cues = readinessWeekFact(eachDay(start, end).map(date => ({ date, cue: readiness(trendJournal, spanHealth, date) })))
  if (cues) lines.push(cues)
  // The nights that ran off their own baseline (item 84), each once.
  const offNights = offBaselineWeekFact(eachDay(start, end).map(date => ({ date, read: offBaseline(trendJournal, spanHealth, date) })))
  if (offNights) lines.push(offNights)

  const fat = avg(health.map(h => h.body_fat_pct!))
  const lean = avg(health.map(h => h.lean_body_mass_lbs!))
  if (fat != null || lean != null) {
    const parts = [
      fat != null ? `avg body fat ${roundTo(fat)}%` : null,
      lean != null ? `avg lean mass ${roundTo(lean)} lbs` : null
    ].filter(Boolean)
    lines.push(`Body composition (scale): ${parts.join(', ')}`)
  }

  const doses = tallyDoses(journal)
  if (doses.length) {
    lines.push(`Compounds used: ${doses.map(d => `${d.compound} (${d.days}d, ${d.total}${d.unit} total)`).join('; ')}`)
  }
  else lines.push('Compounds used: none logged')

  // Planned vs logged per compound, dates already resolved to weekdays.
  const schedule = scheduleContext(rules, start, end, doseDatesOf(journal), today)
  if (schedule) lines.push(schedule)

  if (workouts.length) {
    const totalMin = workouts.reduce((s, w) => s + (w.duration_min ?? 0), 0)
    const totalCal = workouts.reduce((s, w) => s + (w.calories ?? 0), 0)
    // Everything on the workouts list is counted here; the scorecard's Training row counts only
    // the sessions (a commute or a walk is activity, not training), so the two are told apart.
    const training = workouts.filter(w => isTrainingType(w.workout_type)).length
    const other = workouts.length - training
    lines.push(other
      ? `Workouts: ${workouts.length} logged, ${roundTo(totalMin)} min total${totalCal ? `, ${Math.round(totalCal)} kcal` : ''} — ${training} of them training session${training === 1 ? '' : 's'}, ${other === 1 ? 'the other a walk, commute or the like' : `the other ${other} walks, commutes or the like`}`
      : `Workouts: ${workouts.length} sessions, ${roundTo(totalMin)} min total${totalCal ? `, ${Math.round(totalCal)} kcal` : ''}`)
  }
  else lines.push('Workouts: none')

  const sodas = sodaSummary(journal)
  lines.push(sodas.count ? `Sodas: ${sodaLine(sodas, 7)}` : 'Sodas: none logged')
  const others = otherDrinksLine(journal)
  if (others) lines.push(`Other drinks (not sodas): ${others}`)
  const caffeine = caffeineLine(journal, estimates)
  if (caffeine) lines.push(caffeine)

  const water = waterSummary(journal)
  lines.push(water.days
    ? `Water: ~${water.perDay} oz/day over the ${water.days} day${water.days === 1 ? '' : 's'} it was logged (${fmtWaterOz(water.oz)} total)`
    : 'Water: none logged')
  if (water.days) lines.push(waterGoalWeekFact(targets, journal.map(e => hydrationOz(e))))

  const food = foodSummary(journal, estimates)
  lines.push(food.daysLogged
    ? `Food: meals logged on ${food.daysLogged} day${food.daysLogged === 1 ? '' : 's'}`
    + `${food.daysCovered ? `; ≈ ${food.kcal} kcal/day and ${food.protein_g} g protein/day over the ${food.daysCovered} day${food.daysCovered === 1 ? '' : 's'} logged through to dinner with figures for every meal` : ''}`
    + `${food.top.length ? `; most logged: ${food.top.join(', ')}` : ''}`
    : 'Food: no meals logged')
  if (targets.protein && food.daysLogged) lines.push(proteinTargetWeekFact(targets.protein, food.daysCovered ? food.protein_g : null, food.daysCovered))

  const notes = noteLines(journal)
  if (notes.length) lines.push(`Your notes this week — ${notes.join('; ')}`)

  if (labDates.length) lines.push(`Labs drawn ${labDates.map(fmtDay).join(', ')} — results are on the labs page.`)

  // Previous-week baseline so "better/worse than a typical week" is grounded in numbers.
  const base: string[] = []
  const pRec = avg(prevHealth.map(h => h.recovery_score!))
  if (pRec != null) base.push(`avg recovery ${roundTo(pRec)}%`)
  const pSleep = avg(prevHealth.map(h => h.sleep_total_min!))
  if (pSleep != null) base.push(`avg sleep ${fmtDuration(pSleep)}/night`)
  const pRhr = avg(prevJournal.map(e => e.rhr!))
  if (pRhr != null) base.push(`avg resting HR ${roundTo(pRhr)} bpm`)
  const pHrv = avg(prevJournal.map(e => e.hrv!))
  if (pHrv != null) base.push(`avg HRV ${roundTo(pHrv)} ms`)
  const pSys = avg(prevJournal.map(e => e.bp_systolic!))
  const pDia = avg(prevJournal.map(e => e.bp_diastolic!))
  if (pSys != null && pDia != null) base.push(`avg BP ${Math.round(pSys)}/${Math.round(pDia)}`)
  const pWeights = prevJournal.map(e => e.weight_lbs).filter((v): v is number => v != null)
  if (pWeights.length) base.push(`avg weight ${roundTo(avg(pWeights)!)} lbs`)
  base.push(`${prevWorkouts.length} workout${prevWorkouts.length === 1 ? '' : 's'}`)
  const pSodas = sodaSummary(prevJournal)
  const pOz = fmtSodaOz(pSodas)
  base.push(`${pSodas.count} soda${pSodas.count === 1 ? '' : 's'}${pOz ? ` (${pOz})` : ''}`)
  const pWater = waterSummary(prevJournal)
  if (pWater.days) base.push(`water ~${pWater.perDay} oz/day`)
  const pFood = foodSummary(prevJournal, estimates)
  if (pFood.daysCovered) base.push(`≈ ${pFood.kcal} kcal/day, ${pFood.protein_g} g protein/day`)
  const pSteps = avg(prevHealth.map(h => h.steps!).filter(v => v != null && v > 0))
  if (pSteps != null) base.push(`${fmtSteps(pSteps)} steps/day`)
  if (prevJournal.length || prevHealth.length || prevWorkouts.length) {
    lines.push(`Previous week (${fmtDay(prevStart)} – ${fmtDay(prevEnd)}), for comparison: ${base.join(', ')}`)
  }

  const hasData = journal.length > 0 || health.length > 0 || workouts.length > 0

  // The scorecard the dashboard prints above the weekly's prose (audit #43 item 79), from the same
  // function and the same inputs as the page: the whole weigh-in history, six weeks of days, every
  // scan, the profile's targets and phase. A recap written without it disagreed with the table
  // beside it (audit #44 item 82). Only for a week with something in it.
  if (hasData) {
    const firstFull = trendJournal[0]?.date ?? start
    const rows = weeklyScorecard({
      start,
      end,
      journal: [...weighIns.filter(w => w.date < firstFull), ...trendJournal],
      health,
      workouts,
      estimates,
      scans: scans.map(s => ({ date: s.date, fat_lbs: s.total?.fat_mass_lbs, lean_lbs: s.total?.lean_mass_lbs })),
      proteinTarget: targets.protein?.grams ?? null,
      waterGoalOz: targets.waterGoalOz,
      phase: phaseIntent(profile)
    })
    if (rows.length) lines.push('', SCORECARD_FACT_HEAD, ...scorecardFactLines(rows))
  }

  const stats = {
    weight_lbs: weights.at(-1) ?? null,
    weight_trend: wt.trend,
    weight_rate_wk: wt.ratePerWeek,
    weight_change: weights.length >= 2 ? roundTo(weights.at(-1)! - weights[0]!) : null,
    avg_recovery: rec != null ? roundTo(rec) : null,
    avg_strain: strain != null ? roundTo(strain) : null,
    avg_sleep_min: sleep != null ? Math.round(sleep) : null,
    avg_bp_systolic: bpSys != null ? Math.round(bpSys) : null,
    avg_bp_diastolic: bpDia != null ? Math.round(bpDia) : null,
    compounds: doses.length,
    workouts: workouts.length,
    sodas: sodas.count,
    soda_oz: sodas.oz || null,
    water_oz_per_day: water.days ? water.perDay : null,
    avg_kcal_est: food.daysCovered ? food.kcal : null,
    avg_protein_g_est: food.daysCovered ? food.protein_g : null
  }

  return { lines, stats, hasData }
}

// --- Long-horizon trends ---

// Protocol change-points and sustained metric shifts over the ~4 months ending `end`, so the
// recap can connect a month of elevated RHR to the TRT start instead of only seeing the
// period's own numbers. `protocol` is the request's schedule: its rules decide which changes may
// anchor a trend for months, its standing meds which log silences are not stops at all.
export async function digestTrends(db: D1Database, end: string, protocol: ProtocolData): Promise<{ lines: string[], findings: TrendFinding[] }> {
  const windowStart = shiftDays(end, -119)
  const [journal, health] = await Promise.all([
    journalInRange(db, windowStart, end),
    healthInRange(db, windowStart, end)
  ])
  const trends = computeTrends(journal, health, end, protocol.rules, protocol.standing)
  return { lines: formatTrendLines(trends, end, protocol.rules), findings: trends.findings }
}
