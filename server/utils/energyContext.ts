// The maintenance estimate as AI-prompt context (audit #44 item 83): the energy balance the food
// tiles on /journal/trends show, computed from the same inputs by the same functions
// (shared/utils/energyBalance.ts) and said in the page's own sentences
// (shared/utils/energyWords.ts) — so "what's my maintenance?" gets the page's figure with its
// working, where the /ask chat used to divide weekly averages for itself. With a training phase
// on file (shared/utils/phase.ts) the trend against the target rate and the intake the target
// implies follow. Pure given the rows the fact sheet has already read; '' with nothing to say.
import {
  ENERGY_WINDOW_DAYS, appleExpenditure, dexaCalibration, energyBalance, scanPeriodBalance, type AppleEnergyDay, type ScanMass
} from '#shared/utils/energyBalance'
import { balanceLines, leftOutText, phaseLines, wholeDayIntake } from '#shared/utils/energyWords'
import { diffDays } from '#shared/utils/dates'
import { nutritionWindow, type EstimateIndex } from '#shared/utils/nutrition'
import { phaseIntent, phaseLabel, phaseRead } from '#shared/utils/phase'
import { weighInsOf, weightTrend } from '#shared/utils/weightTrend'
import type { JournalRow } from '#shared/types/journal'

export interface EnergyContextInputs {
  /** Every journal day on file, oldest first: the windows reach back, and the trend wants every weigh-in. */
  journal: JournalRow[]
  estimates: EstimateIndex
  /** Apple's active and resting energy by day (health_metrics). */
  health: AppleEnergyDay[]
  /** Every scan's whole-body fat and lean mass (dexaFacts.ts scanMass). */
  scans: ScanMass[]
  /** The profile as key → value: the phase's three settings are read from it. */
  profile: Record<string, string>
  today: string
}

const iso = (d: string) => d

export function energyContext({ journal, estimates, health, scans, profile, today }: EnergyContextInputs): string {
  const intake = wholeDayIntake(journal, estimates, today)
  const trend = weightTrend(weighInsOf(journal), today)
  const calibration = dexaCalibration(scans)
  // The window ends today once today's dinner is logged, else yesterday — the page's rule.
  const balance = energyBalance(intake, trend.points, calibration, nutritionWindow(journal, today, ENERGY_WINDOW_DAYS).to)
  const lines = balanceLines(
    { balance, calibration, apple: appleExpenditure(health, balance.from, balance.to), scanPeriod: calibration ? scanPeriodBalance(intake, calibration) : null },
    { day: iso, leftOut: (from, to, days, counted) => leftOutText(journal, estimates, from, to, days, counted) }
  )

  const intent = phaseIntent(profile)
  if (intent) {
    const read = phaseRead({
      intent,
      rate: trend.ratePerWeek,
      points: trend.points,
      asOf: today,
      maintenanceKcal: balance.maintenanceKcal,
      intakeKcal: balance.status === 'ok' ? balance.intakeKcal : null,
      calibration
    })
    const said = phaseLines(read, balance, calibration, iso)
    const since = intent.since ? `, since ${intent.since}${intent.since <= today ? ` (${diffDays(intent.since, today)} days)` : ''}` : ''
    lines.push(`Training phase on file: ${phaseLabel(intent)}${since}. ${said.trend} ${said.kcal}`)
  }
  if (!lines.length) return ''

  return [
    `Energy balance (the working under the food tiles on /journal/trends. Maintenance is the logged intake minus what the trend weight stored, over the ${ENERGY_WINDOW_DAYS} days to the last finished day; only days logged through dinner with a figure on every meal count. It is read from the food log and the scale, not measured expenditure: a log that under-counts by a steady amount gives a maintenance low by the same amount. Quote these figures for maintenance and for an intake target rather than working one out from the weekly averages):`,
    ...lines
  ].join('\n')
}
