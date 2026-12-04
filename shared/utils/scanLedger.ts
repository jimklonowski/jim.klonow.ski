// The between-scans ledger on /labs/dexa (audit #44 item 70). A DEXA scan says what the body
// became; the months before it are on the record already — the training, the food log, the scale,
// the dose. This lines the two up, one block per pair of consecutive scans: what the scans say
// changed, beside what was logged in between. Facts only: every figure is a count, a mean or a
// difference of things on file, and nothing here says what caused what.
//
// A period runs from the day after one scan through the next (the span scanPeriodBalance and the
// DEXA summary's training count already use). The newest block is the running one — the latest
// scan to today — with the same logged figures and no scan change yet: what the next scan will
// be read against.
//
// What each figure is:
//   lean / fat   the two scans' own figures and their difference; a move under the scanner's
//                repeatability is flagged, never hidden.
//   strength     sessions the trackers filed as strength work (isStrengthType), per week.
//   protein      the mean over days logged through dinner with figures on every meal — the one
//                rule every intake average uses — against the target as the period's opening scan
//                gives it (the profile keeps no history: it is today's rule, on that scan).
//   intake       the mean over the same days. Between two scans the stored energy is the scans'
//                own fat and lean change (energyBalance.ts), so maintenance = intake − stored.
//   trend        the trend weight at each end and its change per week.
//   dose         the testosterone schedule in force, each change dated, and what the dose log
//                actually holds for the same days.
//
// A figure resting on too little (a thinly logged period, a period a few days old) is marked or
// left out rather than shown as though it stood for the whole span. Pure;
// tests/scanLedger.test.mjs.
//
// Relative imports carry an explicit .ts: tests load this under Node's native type stripping.
import { diffDays, roundTo, shiftDays } from './dates.ts'
import { parseDoseLabel } from './drawLedger.ts'
import { COMPOUND_SHORT } from './drawTimingView.ts'
import { MIN_COVERAGE, fmtStored, scanPairCalibration, trendAsOf } from './energyBalance.ts'
import { dayNutrition, fmtKcal, hasFullFigures, isDayDone, isWholeDay, type EstimateIndex, type MealSlot } from './nutrition.ts'
import { proteinTargetFor, type ProteinTarget } from './proteinTarget.ts'
import { cadenceOf, doseLabelOn, ruleActiveOn, type ProtocolRule } from './protocolRules.ts'
import { isStrengthType, isTrainingType } from './trainingSplit.ts'
import { RATE_WINDOW_DAYS, fmtRate, weighInsOf, weightTrend } from './weightTrend.ts'

/** A per-week figure needs at least a week to be one. */
export const MIN_PER_WEEK_DAYS = 7

interface Region { lean_lbs?: number | null }

/** A scan as the ledger reads it (a DexaEntry fits). */
export interface LedgerScan {
  date: string
  total: { lean_mass_lbs?: number | null, fat_mass_lbs?: number | null, body_fat_pct?: number | null }
  regions?: { arms?: Region, trunk?: Region, legs?: Region } | null
}

export interface LedgerDay {
  date: string
  weight_lbs?: number | null
  food?: Partial<Record<MealSlot, string | null | undefined>> | null
  sodas?: Array<{ drink?: string | null, size?: string | null }> | null
  peptides?: Array<{ compound: string, dose: number, unit: string }> | null
}

export interface LedgerWorkout {
  date: string
  workout_type?: string | null
  duration_min?: number | null
}

export interface ScanLedgerInputs {
  scans: readonly LedgerScan[]
  today: string
  /** The journal days; null while the list has not arrived. */
  journal: readonly LedgerDay[] | null
  /** False when the food log is not part of this view (the doctor's rows carry none). */
  food: boolean
  estimates: EstimateIndex
  /** Sessions already merged across trackers; null while the list has not arrived. */
  workouts: readonly LedgerWorkout[] | null
  /** The schedule with planned cycles layered in (mergeRules). */
  rules: readonly ProtocolRule[]
  profile: Record<string, string> | null | undefined
}

export interface Change {
  from: number
  to: number
  delta: number
}

export interface DoseSpan {
  from: string
  to: string
  /** "75 mg"; '' while the compound was off the schedule. */
  label: string
  /** "Mon+Thu" / "daily"; '' while off. */
  cadence: string
  /** The label × doses a week, when the label leads with a number. */
  weekly: { amount: number, unit: string } | null
}

export interface DoseLine {
  compound: string
  /** The schedule over the period, oldest first; empty when the compound was only ever logged. */
  spans: DoseSpan[]
  /**
   * The dose log over the same days: null with nothing logged, undefined while the log has not
   * arrived. `perWeek` is null for a period under a week old.
   */
  logged: { doses: number, total: number, unit: string, perWeek: number | null } | null | undefined
}

export interface ScanPeriod {
  /** The opening scan. */
  from: string
  /** The closing scan — or today, for the running period. */
  to: string
  /** Running: no closing scan yet. */
  open: boolean
  days: number
  lean: { total: Change | null, arms: Change | null, trunk: Change | null, legs: Change | null } | null
  fat: Change | null
  bodyFat: Change | null
  strength: { sessions: number, days: number, minutes: number, perWeek: number | null, minutesPerWeek: number | null, training: number } | null
  protein: { grams: number, loggedDays: number, metDays: number | null, target: ProteinTarget | null, thin: boolean } | null
  intake: { kcal: number | null, loggedDays: number, thin: boolean, storedKcalPerDay: number | null, maintenanceKcal: number | null } | null
  trend: { from: number, to: number, delta: number, ratePerWeek: number | null } | null
  doses: DoseLine[]
}

const change = (a: number | null | undefined, b: number | null | undefined, dp = 1): Change | null =>
  (a == null || b == null || !Number.isFinite(a) || !Number.isFinite(b) ? null : { from: a, to: b, delta: roundTo(b - a, dp) })

// "Testosterone Cypionate (resumed)" is logged against the same compound.
const baseCompound = (name: string) => name.replace(/\s*\([^)]*\)\s*$/, '')
const isTestosterone = (compound: string) => COMPOUND_SHORT[compound] === 'T'

/**
 * A compound's schedule over (from, to]: one span per run of days at the same dose and cadence.
 * Read a day at a time off the rules, so a dose step, a cadence handover and a cycle taking the
 * compound over all land as what they are — a change on a date — and a handover that changes
 * nothing is no change at all.
 */
export function doseSpans(rules: readonly ProtocolRule[], compound: string, from: string, to: string): DoseSpan[] {
  const mine = rules.filter(r => r.compound === compound)
  const spans: DoseSpan[] = []
  for (let day = shiftDays(from, 1); day <= to; day = shiftDays(day, 1)) {
    // The last matching rule wins: mergeRules lists a cycle's rules after the standing ones.
    const rule = mine.filter(r => ruleActiveOn(r, day)).at(-1) ?? null
    const label = rule ? doseLabelOn(rule, day) : ''
    const cadence = rule ? cadenceOf(rule.weekdays) : ''
    const last = spans.at(-1)
    if (last && last.label === label && last.cadence === cadence) {
      last.to = day
      continue
    }
    const parsed = rule ? parseDoseLabel(label) : null
    spans.push({ from: day, to: day, label, cadence, weekly: parsed ? { amount: roundTo(parsed.amount * rule!.weekdays.length, 2), unit: parsed.unit } : null })
  }
  // Never on the schedule in the period: nothing to say.
  return spans.some(s => s.label) ? spans : []
}

/** The ledger, newest period first: the running one, then each pair of consecutive scans. */
export function scanLedger(i: ScanLedgerInputs): ScanPeriod[] {
  const scans = [...i.scans].sort((a, b) => a.date.localeCompare(b.date))
  if (!scans.length) return []

  const points = i.journal ? weightTrend(weighInsOf(i.journal), i.today).points : []
  // Every day logged whole with figures on every meal, once: the one rule for an intake average.
  const whole = i.food && i.journal
    ? i.journal.flatMap((e) => {
        if (!isWholeDay(e) || !isDayDone(e, i.today)) return []
        const n = dayNutrition(e, i.estimates)
        return hasFullFigures(n) ? [{ date: e.date, kcal: n.kcal, protein: n.protein_g }] : []
      })
    : null
  const compounds = [...new Set([
    ...i.rules.map(r => r.compound),
    ...(i.journal ?? []).flatMap(e => (e.peptides ?? []).map(p => baseCompound(p.compound)))
  ])].filter(isTestosterone).sort()

  const period = (a: LedgerScan, b: LedgerScan | null): ScanPeriod => {
    const from = a.date
    const to = b?.date ?? i.today
    const days = diffDays(from, to)
    const weeks = days / 7
    const inPeriod = <T extends { date: string }>(rows: readonly T[]) => rows.filter(r => r.date > from && r.date <= to)
    const perWeek = (n: number, dp = 1) => (days >= MIN_PER_WEEK_DAYS ? roundTo(n / weeks, dp) : null)

    // --- strength: the sessions filed as strength work, among all training sessions ---
    let strength: ScanPeriod['strength'] = null
    if (i.workouts) {
      const logged = inPeriod(i.workouts)
      const sessions = logged.filter(w => isStrengthType(w.workout_type))
      const minutes = Math.round(sessions.reduce((s, w) => s + (w.duration_min ?? 0), 0))
      strength = {
        sessions: sessions.length,
        days: new Set(sessions.map(w => w.date)).size,
        minutes,
        perWeek: perWeek(sessions.length),
        minutesPerWeek: perWeek(minutes, 0),
        training: logged.filter(w => isTrainingType(w.workout_type)).length
      }
    }

    // --- protein and intake over the days logged whole ---
    let protein: ScanPeriod['protein'] = null
    let intake: ScanPeriod['intake'] = null
    if (whole) {
      const logged = inPeriod(whole)
      const thin = !days || logged.length / days < MIN_COVERAGE
      const mean = (pick: (d: typeof logged[number]) => number) => Math.round(logged.reduce((s, d) => s + pick(d), 0) / logged.length)
      if (logged.length) {
        const target = proteinTargetFor(i.profile, scans, from)
        protein = {
          grams: mean(d => d.protein),
          loggedDays: logged.length,
          metDays: target ? logged.filter(d => d.protein >= target.grams).length : null,
          target,
          thin
        }
      }
      // The energy the scans' own fat and lean change stored — a scan fact, known whatever the log holds.
      const pair = b ? scanPairCalibration({ date: a.date, fat_lbs: a.total.fat_mass_lbs, lean_lbs: a.total.lean_mass_lbs }, { date: b.date, fat_lbs: b.total.fat_mass_lbs, lean_lbs: b.total.lean_mass_lbs }) : null
      const storedKcalPerDay = pair && days ? Math.round(pair.storedKcal / days) : null
      const kcal = logged.length ? mean(d => d.kcal) : null
      if (kcal != null || storedKcalPerDay != null) {
        intake = {
          kcal,
          loggedDays: logged.length,
          thin,
          storedKcalPerDay,
          maintenanceKcal: kcal != null && storedKcalPerDay != null && !thin ? Math.round((kcal - storedKcalPerDay) / 10) * 10 : null
        }
      }
    }

    // --- the trend weight at each end ---
    const before = trendAsOf(points, from)
    const after = trendAsOf(points, to)
    // The change is the difference of the two figures as printed, so the row always adds up;
    // the rate is read off the unrounded trend.
    const trend = before != null && after != null && days > 0
      ? { from: roundTo(before, 1), to: roundTo(after, 1), delta: roundTo(roundTo(after, 1) - roundTo(before, 1), 1), ratePerWeek: days >= RATE_WINDOW_DAYS ? roundTo(((after - before) / days) * 7, 1) : null }
      : null

    // --- testosterone: the schedule in force, and the dose log for the same days ---
    const doses: DoseLine[] = []
    for (const compound of compounds) {
      const spans = doseSpans(i.rules, compound, from, to)
      const shots = inPeriod(i.journal ?? []).flatMap(e => (e.peptides ?? []).filter(p => baseCompound(p.compound) === compound && p.dose > 0))
      // One unit only: the schedule's, else the log's first. A dose in another unit is not summed in.
      const unit = spans.find(s => s.weekly)?.weekly?.unit ?? shots[0]?.unit ?? null
      const same = shots.filter(p => p.unit === unit)
      const total = roundTo(same.reduce((s, p) => s + p.dose, 0), 2)
      const logged = !i.journal ? undefined : unit && same.length ? { doses: same.length, total, unit, perWeek: perWeek(total, 0) } : null
      if (spans.length || logged) doses.push({ compound, spans, logged })
    }

    return {
      from,
      to,
      open: !b,
      days,
      lean: b
        ? {
            total: change(a.total.lean_mass_lbs, b.total.lean_mass_lbs),
            arms: change(a.regions?.arms?.lean_lbs, b.regions?.arms?.lean_lbs),
            trunk: change(a.regions?.trunk?.lean_lbs, b.regions?.trunk?.lean_lbs),
            legs: change(a.regions?.legs?.lean_lbs, b.regions?.legs?.lean_lbs)
          }
        : null,
      fat: b ? change(a.total.fat_mass_lbs, b.total.fat_mass_lbs) : null,
      bodyFat: b ? change(a.total.body_fat_pct, b.total.body_fat_pct) : null,
      strength,
      protein,
      intake,
      trend,
      doses
    }
  }

  const out: ScanPeriod[] = []
  const latest = scans.at(-1)!
  // The running period, once a day has passed since the latest scan.
  if (i.today > latest.date) out.push(period(latest, null))
  for (let k = scans.length - 1; k > 0; k--) out.push(period(scans[k - 1]!, scans[k]!))
  return out
}

// --- the ledger in words -----------------------------------------------------------------------

export interface ScanLedgerRow {
  key: string
  label: string
  /** The figure: "+1.2 lb". */
  value: string
  /** What it is made of: "17.0 → 18.2 lb". */
  detail: string
  /** The figure rests on too little to stand for the period, or sits inside the scanner's noise. */
  soft: boolean
}

const signed = (n: number, dp = 1) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(dp)}`
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** "150 mg/wk" for a span whose label is a number of something; "75 mg Mon+Thu" style otherwise. */
function spanText(s: DoseSpan): string {
  if (!s.label) return 'off'
  return s.weekly ? `${s.weekly.amount} ${s.weekly.unit}/wk` : `${s.label} ${s.cadence}`
}

export interface RowOptions {
  /** Prints a date. */
  fmt: (date: string) => string
  /** The scanner's repeatability on a tissue mass, lbs: a smaller move is flagged as inside it. */
  massNoise: number
}

/** One period as label · figure · detail rows, in reading order; a row with nothing to say is left out. */
export function scanPeriodRows(p: ScanPeriod, { fmt, massNoise }: RowOptions): ScanLedgerRow[] {
  const rows: ScanLedgerRow[] = []

  const mass = (key: string, label: string, c: Change | null | undefined, extra = '') => {
    if (!c) return
    const quiet = Math.abs(c.delta) < massNoise
    rows.push({
      key,
      label,
      value: `${signed(c.delta)} lb`,
      detail: [`${c.from.toFixed(1)} → ${c.to.toFixed(1)} lb`, extra, quiet ? `inside the scanner's ±${massNoise} lb` : ''].filter(Boolean).join(' · '),
      soft: quiet
    })
  }
  mass('lean', 'Lean mass', p.lean?.total)
  mass('arms', 'Arms lean', p.lean?.arms)
  mass('trunk', 'Trunk lean', p.lean?.trunk)
  mass('legs', 'Legs lean', p.lean?.legs)
  mass('fat', 'Fat mass', p.fat, p.bodyFat ? `body fat ${p.bodyFat.from.toFixed(1)} → ${p.bodyFat.to.toFixed(1)} %` : '')

  if (p.strength) {
    const s = p.strength
    const other = s.training - s.sessions
    rows.push({
      key: 'strength',
      label: 'Strength',
      value: s.perWeek != null ? `${s.perWeek.toFixed(1)} sessions/wk` : plural(s.sessions, 'session'),
      detail: [
        s.sessions ? `${plural(s.sessions, 'session')} on ${plural(s.days, 'day')}` : 'none logged',
        s.sessions && s.minutesPerWeek != null ? `${s.minutesPerWeek} min/wk` : s.sessions ? `${s.minutes} min` : '',
        other > 0 ? `${plural(other, 'other training session')}` : ''
      ].filter(Boolean).join(' · '),
      soft: false
    })
  }

  const coverage = (logged: number) => `${logged} of ${plural(p.days, 'day')} logged whole`
  if (p.protein) {
    const t = p.protein.target
    rows.push({
      key: 'protein',
      label: 'Protein',
      value: `${p.protein.grams} g/day`,
      detail: [
        t ? `target ${t.grams} g · met on ${p.protein.metDays} of ${p.protein.loggedDays}` : 'no target set',
        coverage(p.protein.loggedDays),
        p.protein.thin ? 'too few to stand for the period' : ''
      ].filter(Boolean).join(' · '),
      soft: p.protein.thin
    })
  }
  if (p.intake) {
    const n = p.intake
    rows.push({
      key: 'intake',
      label: 'Intake',
      value: n.kcal != null ? `${fmtKcal(n.kcal)} kcal/day` : '—',
      detail: [
        n.maintenanceKcal != null ? `maintenance ≈ ${fmtKcal(n.maintenanceKcal)}` : '',
        n.storedKcalPerDay != null ? `the scans' change = ${fmtStored(n.storedKcalPerDay)}` : '',
        coverage(n.loggedDays),
        n.kcal != null && n.thin ? 'too few to stand for the period' : ''
      ].filter(Boolean).join(' · '),
      soft: n.kcal == null || n.thin
    })
  }

  if (p.trend) {
    rows.push({
      key: 'trend',
      label: 'Weight trend',
      value: p.trend.ratePerWeek != null ? fmtRate(p.trend.ratePerWeek) : `${signed(p.trend.delta)} lb`,
      detail: `${p.trend.from.toFixed(1)} → ${p.trend.to.toFixed(1)} lb${p.trend.ratePerWeek != null ? ` (${signed(p.trend.delta)})` : ''}`,
      soft: false
    })
  }

  for (const d of p.doses) {
    const short = COMPOUND_SHORT[d.compound] ?? d.compound
    const first = d.spans[0]
    const steady = d.spans.length === 1 && first
    rows.push({
      key: `dose-${d.compound}`,
      label: p.doses.length > 1 ? d.compound : `${short} schedule`,
      value: d.spans.length ? d.spans.map((s, k) => (k ? `${spanText(s)} from ${fmt(s.from)}` : spanText(s))).join(' → ') : 'not scheduled',
      detail: [
        steady && first.weekly ? `${first.label} ${first.cadence}` : '',
        d.logged
          ? d.logged.perWeek != null
            ? `logged ${d.logged.perWeek} ${d.logged.unit}/wk in ${plural(d.logged.doses, 'dose')}`
            : `logged ${d.logged.total} ${d.logged.unit} in ${plural(d.logged.doses, 'dose')}`
          : d.logged === null ? 'none logged' : ''
      ].filter(Boolean).join(' · '),
      soft: false
    })
  }

  return rows
}

/** "Jun 12 → Sep 30 · 110 d" / "since Sep 30 · 65 d · no closing scan yet". */
export function scanPeriodTitle(p: ScanPeriod, fmt: (date: string) => string): string {
  return p.open ? `since ${fmt(p.from)} · ${p.days} d · no closing scan yet` : `${fmt(p.from)} → ${fmt(p.to)} · ${p.days} d`
}
