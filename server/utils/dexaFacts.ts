// A DEXA scan as prompt fact lines — the one spelling for the DEXA summary
// (server/api/dexa/generate-summary.post.ts) and the /ask fact sheet (askContext.ts). The sheet
// used to print only each scan's totals, so "which arm is bigger?" and "where did the lean mass
// go?" had no figures behind them (audit #44 item 83).
import { symmetryPairs, type DexaSymmetry } from '#shared/utils/dexaSymmetry'
import type { ScanMass } from '#shared/utils/energyBalance'

/** A dexa_entries row as stored: the blocks are JSON text. */
export interface ScanRow {
  date: string
  weight_lbs: number
  total: string
  regions: string
  vat: string | null
  ag_ratio: number | null
  bone_density: string | null
  symmetry: string | null
}

interface Region {
  fat_pct?: number
  fat_lbs?: number
  lean_lbs?: number
}

export const SCAN_COLUMNS = 'date, weight_lbs, total, regions, vat, ag_ratio, bone_density, symmetry'

const num = (v: unknown, decimals = 1) => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(decimals) : '—')

/** What the lines of a scan mean — said once above a list of them. */
export const SCAN_FACT_LEGEND = 'Masses in lbs. A region reads fat % / fat lbs / lean lbs (android and gynoid carry no lean figure). Lean symmetry is the right and left limb\'s lean lbs, with the gap between them against the smaller side and whether it is within what limbs usually differ by.'

/**
 * One scan: its totals, its regions, then VAT / A/G / bone and the lean symmetry when the scan
 * carries them. `isNew` marks the scan a summary is about. `gaps` adds, to the symmetry line,
 * the read the DEXA page shows under its bars (shared/utils/dexaSymmetry.ts): the gap in lbs,
 * as a share of the smaller side, and whether it is within the typical difference.
 */
export function scanFactLines(row: ScanRow, { isNew = false, gaps = false }: { isNew?: boolean, gaps?: boolean } = {}): string[] {
  const total = JSON.parse(row.total || '{}') as Record<string, number>
  const regions = JSON.parse(row.regions || '{}') as Record<string, Region | undefined>
  const vat = row.vat ? JSON.parse(row.vat) as Record<string, number> : null
  const bone = row.bone_density ? JSON.parse(row.bone_density) as Record<string, number> : null
  const symmetry = row.symmetry ? JSON.parse(row.symmetry) as DexaSymmetry : null

  const region = (key: string) => {
    const r = regions[key]
    if (!r) return null
    const lean = r.lean_lbs != null ? ` / ${num(r.lean_lbs)} lean` : ''
    return `${key} ${num(r.fat_pct)}% / ${num(r.fat_lbs)} fat${lean}`
  }

  const lines = [
    `${isNew ? 'NEW ' : ''}${row.date}: scale weight ${num(row.weight_lbs)} · DEXA total ${num(total.total_mass_lbs)} · fat ${num(total.fat_mass_lbs)} (${num(total.body_fat_pct)}%) · lean ${num(total.lean_mass_lbs)} · BMC ${num(total.bmc_lbs)} · fat-free ${num(total.fat_free_lbs)}`,
    `  regions (fat% / fat lbs / lean lbs): ${['arms', 'legs', 'trunk', 'android', 'gynoid'].map(region).filter(Boolean).join('; ')}`
  ]
  const extras = [
    vat ? `VAT ${num(vat.volume_in3, 2)} in³ (${num(vat.fat_mass_lbs, 2)} lbs)` : null,
    row.ag_ratio != null ? `A/G ${num(row.ag_ratio, 2)}` : null,
    bone ? `total-body BMD ${num(bone.total_bmd, 3)} g/cm² (T ${num(bone.t_score)}, Z ${num(bone.z_score)})` : null
  ].filter(Boolean)
  if (extras.length) lines.push(`  ${extras.join(' · ')}`)
  if (symmetry) {
    const read = gaps
      ? symmetryPairs(symmetry).map(p => `${p.limb} ${p.larger ? `${p.larger} +${p.gap.toFixed(1)} lbs (${p.gapPct.toFixed(1)}%)` : 'level'}, ${p.within ? 'within' : 'above'} the typical ≤ ${p.typical} lbs`)
      : []
    lines.push(`  lean symmetry (lbs): arms R ${num(symmetry.right_arm_lean)} / L ${num(symmetry.left_arm_lean)}; legs R ${num(symmetry.right_leg_lean)} / L ${num(symmetry.left_leg_lean)}${read.length ? ` — ${read.join('; ')}` : ''}`)
  }
  return lines
}

/** A stored scan's whole-body fat and lean mass, for the energy balance (energyBalance.ts). */
export function scanMass(row: Pick<ScanRow, 'date' | 'total'>): ScanMass {
  const total = JSON.parse(row.total || '{}') as Record<string, number | undefined>
  return { date: row.date, fat_lbs: total.fat_mass_lbs, lean_lbs: total.lean_mass_lbs }
}
