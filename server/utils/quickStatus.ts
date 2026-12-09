import type { H3Event } from 'h3'
import type { SodaEntry, WaterEntry } from '#shared/types/journal'
import { hydrationOz } from '#shared/utils/drinks'
import { duePlan } from '#shared/utils/dueDoses'
import { dayNutrition, type MealSlot } from '#shared/utils/nutrition'
import { nextPlannedDraw } from '#shared/utils/plannedDraws'
import { proteinTargetFor, type LeanScan } from '#shared/utils/proteinTarget'
import { quickStatus, type QuickStatus } from '#shared/utils/quickStatus'
import { WATER_DEFAULT_GOAL_OZ, waterSetting } from '#shared/utils/water'
import { isEchoOnly } from '../../app/data/biomarkers'
import { getDb, isMissingTable } from './db'
import { loadDoseContext } from './doseLog'
import { loadEstimateIndex } from './nutritionEstimate'
import { loadPlannedDraws } from './plannedDrawContext'

// The day in one line (audit #44 item 73): the reads behind `GET /api/quick/status`. Every
// figure is read the way the page that shows it reads it — the schedule and the dose log as the
// one-tap dose log reads them (loadDoseContext), the day's meals through the estimate index, the
// protein target from the profile (and the latest scan, for a g/lb target), the planned draws
// against the blood draws on file. Reads only; the wording is shared/utils/quickStatus.ts.

export interface QuickStatusAnswer extends QuickStatus {
  date: string
  time: string
  water: { oz: number, goalOz: number }
  protein: { grams: number, targetGrams: number | null, mealsWithoutFigures: number }
  draw: { date: string, status: string, inDays: number } | null
}

/** The blood draws on file up to `date`: an echo-only row is a scan and answers no planned draw. */
async function drawDates(db: D1Database, date: string): Promise<string[]> {
  try {
    const { results } = await db.prepare('SELECT date, markers, qualitative FROM labs_entries WHERE date <= ?1 ORDER BY date ASC').bind(date)
      .all<{ date: string, markers: string | null, qualitative: string | null }>()
    return (results ?? [])
      .filter(r => !isEchoOnly({ markers: JSON.parse(r.markers || '{}'), qualitative: JSON.parse(r.qualitative || '[]') }))
      .map(r => r.date)
  }
  catch (err) {
    if (isMissingTable(err)) return []
    throw err
  }
}

/** Every scan's whole-body figures, for a protein target set as grams per pound of lean mass. */
async function leanScans(db: D1Database): Promise<LeanScan[]> {
  try {
    const { results } = await db.prepare('SELECT date, total FROM dexa_entries ORDER BY date ASC').all<{ date: string, total: string | null }>()
    return (results ?? []).map(r => ({ date: r.date, total: JSON.parse(r.total || '{}') }))
  }
  catch (err) {
    if (isMissingTable(err)) return []
    throw err
  }
}

export async function loadQuickStatus(event: H3Event, at: { date: string, time: string }): Promise<QuickStatusAnswer> {
  const db = getDb(event)
  const { date, time } = at
  const [doses, day, profileRows, index, plans, draws, scans] = await Promise.all([
    loadDoseContext(event, date),
    db.prepare('SELECT food, water, sodas FROM journal_entries WHERE date = ?1').bind(date).first<{ food: string | null, water: string | null, sodas: string | null }>(),
    db.prepare('SELECT key, value FROM profile').all<{ key: string, value: string }>(),
    loadEstimateIndex(db),
    loadPlannedDraws(db),
    drawDates(db, date),
    leanScans(db)
  ])
  const profile = Object.fromEntries((profileRows.results ?? []).map(r => [r.key, r.value]))
  const entry = {
    food: JSON.parse(day?.food || '{}') as Partial<Record<MealSlot, string>>,
    water: JSON.parse(day?.water || '[]') as WaterEntry[],
    sodas: JSON.parse(day?.sodas || '[]') as SodaEntry[]
  }
  const nutrition = dayNutrition(entry, index)
  const water = { oz: hydrationOz(entry), goalOz: waterSetting(profile, 'water_goal_oz', WATER_DEFAULT_GOAL_OZ) }
  const protein = {
    grams: Math.round(nutrition.protein_g),
    targetGrams: proteinTargetFor(profile, scans, date)?.grams ?? null,
    mealsWithoutFigures: nutrition.missing.length
  }
  // A link made after `date` is set aside, as the prompts do: the plan was still open that day.
  const next = nextPlannedDraw(plans.map(p => (p.labs_date && p.labs_date > date ? { ...p, labs_date: null } : p)), draws, date)
  const draw = next ? { date: next.plan.date, status: next.status, inDays: next.inDays } : null

  return {
    date,
    time,
    ...quickStatus({ plan: duePlan({ ...doses, date, time }), water, protein, draw }),
    water,
    protein,
    draw
  }
}
