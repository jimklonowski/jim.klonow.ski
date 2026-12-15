// The energy balance in words: the caption under the food tiles on /journal/trends, and the same
// sentences in the /ask fact sheet (audit #44 item 83) — one wording, so the chat reports the
// maintenance figure the page shows and the working behind it, not a figure of its own. The
// arithmetic is energyBalance.ts and phase.ts; this only says it. `day` formats a date the way
// the reader wants it ("Nov 12" on the page, the ISO date in a prompt). Pure;
// tests/energyWords.test.mjs.
//
// Relative imports carry an explicit .ts: tests load this under Node's native type stripping.
import { shiftDays } from './dates.ts'
import {
  KCAL_PER_LB_DEFAULT, MIN_COVERAGE, fmtStored, type Calibration, type DayIntake, type EnergyBalance, type ScanPeriodBalance
} from './energyBalance.ts'
import { dayNutrition, fmtKcal, hasFullFigures, isDayDone, isWholeDay, type EstimateIndex } from './nutrition.ts'
import { phaseKcalLine, phaseTrendLine, type PhaseRead } from './phase.ts'

type Day = Parameters<typeof dayNutrition>[0] & { date: string }

const signedLbs = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)} lb`

/**
 * Every day the balance may count: logged through to dinner with figures on every meal, its
 * calories with the drinks folded in. isDayDone keeps today out until its dinner is in, which
 * for a past day isWholeDay already covers.
 */
export function wholeDayIntake(entries: readonly Day[], estimates: EstimateIndex, today: string): DayIntake[] {
  return entries.flatMap((e) => {
    const n = dayNutrition(e, estimates)
    return hasFullFigures(n) && isWholeDay(e) && isDayDone(e, today) ? [{ date: e.date, kcal: n.kcal }] : []
  })
}

/** Why a span's days were left out — the fix differs: put figures on the meals, or log through dinner. */
export function leftOutText(entries: readonly Day[], estimates: EstimateIndex, from: string, to: string, days: number, counted: number): string {
  let unfigured = 0
  for (const e of entries) {
    if (e.date < from || e.date > to || !isWholeDay(e)) continue
    if (!hasFullFigures(dayNutrition(e, estimates))) unfigured++
  }
  const short = Math.max(0, days - counted - unfigured)
  const parts = [
    unfigured ? `${unfigured} with a meal without figures` : '',
    short ? `${short} not logged through dinner` : ''
  ].filter(Boolean)
  return parts.length ? ` (left out: ${parts.join(', ')})` : ''
}

export interface BalanceFacts {
  balance: EnergyBalance
  calibration: Calibration | null
  /** The watch's own figure over the balance's days (appleExpenditure). */
  apple: { kcal: number, days: number } | null
  /** Maintenance across the calibration's own period (scanPeriodBalance). */
  scanPeriod: ScanPeriodBalance | null
}

export interface BalanceWording {
  day: (iso: string) => string
  /** Why days of a span were left out, as leftOutText gives it; omitted, the count stands alone. */
  leftOut?: (from: string, to: string, days: number, counted: number) => string
}

/**
 * The figure's working, the watch's figure, the scan period — a line each, only where it can be
 * read. Empty when no day of the window was logged whole: there is nothing to say yet.
 */
export function balanceLines({ balance: b, calibration: c, apple, scanPeriod: p }: BalanceFacts, { day, leftOut = () => '' }: BalanceWording): string[] {
  if (!b.loggedDays) return []
  const span = `${day(b.from)} – ${day(b.to)}`
  const lines: string[] = []
  if (b.status === 'few-days') {
    lines.push(`Maintenance needs ${Math.round(MIN_COVERAGE * 100)} % of days logged through dinner with every meal figured: ${b.loggedDays} of ${b.windowDays} in ${span}${leftOut(b.from, b.to, b.windowDays, b.loggedDays)}.`)
  }
  else if (b.status === 'no-weight') {
    lines.push(`Maintenance needs a weigh-in within a week before ${day(shiftDays(b.from, -1))} and before ${day(b.to)}.`)
  }
  else {
    const price = b.source === 'dexa'
      ? `priced by DEXA ${day(c!.from)} → ${day(c!.to)}`
      : b.directionMismatch
        ? `the ${fmtKcal(KCAL_PER_LB_DEFAULT)} default — the scans moved the other way`
        : `the ${fmtKcal(KCAL_PER_LB_DEFAULT)} default — no DEXA pair to price it`
    lines.push(`Maintenance ≈ ${fmtKcal(b.maintenanceKcal!)} kcal/day, ${span}: intake ${fmtKcal(b.intakeKcal!)} on ${b.loggedDays} of ${b.windowDays} days, trend ${signedLbs(b.weightDelta!)} × ${fmtKcal(b.kcalPerLb)} kcal/lb (${price}) = ${fmtStored(b.storedKcalPerDay!)}.`)
  }
  if (apple) lines.push(`Apple active + resting energy, same days: ${fmtKcal(apple.kcal)} kcal/day (${apple.days} days with both).`)
  if (p) {
    const pc = p.calibration
    const head = `Between scans ${day(pc.from)} → ${day(pc.to)}: fat ${signedLbs(pc.fatDelta)}, lean ${signedLbs(pc.leanDelta)} = ${fmtStored(p.storedKcalPerDay)}`
    lines.push(p.maintenanceKcal != null
      ? `${head}; maintenance ≈ ${fmtKcal(p.maintenanceKcal)} (intake ${fmtKcal(p.intakeKcal!)} on ${p.loggedDays} of ${pc.days} days).`
      : `${head}; intake counted on ${p.loggedDays} of ${pc.days} days${leftOut(shiftDays(pc.from, 1), pc.to, pc.days, p.loggedDays)} — too few to read a maintenance.`)
  }
  return lines
}

/**
 * The phase against the record, two sentences: the trend beside the target rate, and the intake
 * the target implies beside the intake logged over the balance's window.
 */
export function phaseLines(read: PhaseRead, balance: EnergyBalance, calibration: Calibration | null, day: (iso: string) => string): { trend: string, kcal: string } {
  return {
    trend: phaseTrendLine(read),
    kcal: phaseKcalLine(read, balance.maintenanceKcal, {
      price: read.source === 'dexa' && calibration ? `priced by DEXA ${day(calibration.from)} → ${day(calibration.to)}` : 'the default price',
      window: `${day(balance.from)} – ${day(balance.to)}`
    })
  }
}
