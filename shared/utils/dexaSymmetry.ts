// Left against right, from a DEXA scan's symmetry page: how far the two arms (or legs) are apart
// in lean tissue, and whether that is more than limbs usually differ. One reading for the DEXA
// page's bars and for the /ask fact sheet (audit #44 item 83), which used to carry no regional
// figure at all. Pure; tests/dexaSymmetry.test.mjs.

/** Live Lean Rx's own guidance on the symmetry page: arms often differ by up to 0.5 lbs of lean
 * tissue and legs by up to 1.5 before it reads as an imbalance worth training around. */
export const ARM_TYPICAL_GAP_LBS = 0.5
export const LEG_TYPICAL_GAP_LBS = 1.5

/** The four figures a scan's symmetry page carries, lean lbs. */
export interface DexaSymmetry {
  right_arm_lean?: number | null
  left_arm_lean?: number | null
  right_leg_lean?: number | null
  left_leg_lean?: number | null
}

export interface SymmetryPair {
  limb: 'arms' | 'legs'
  right: number
  left: number
  /** |right − left|, lbs. */
  gap: number
  /** The gap against the smaller side, %, the way the report expresses it. */
  gapPct: number
  /** The side carrying more lean tissue; null when they are level. */
  larger: 'right' | 'left' | null
  /** What limbs of this kind usually differ by, lbs. */
  typical: number
  within: boolean
}

function pair(limb: SymmetryPair['limb'], right: number | null | undefined, left: number | null | undefined, typical: number): SymmetryPair | null {
  if (right == null || left == null || !Number.isFinite(right) || !Number.isFinite(left)) return null
  const gap = Math.abs(right - left)
  const smaller = Math.min(right, left)
  return {
    limb,
    right,
    left,
    gap,
    gapPct: smaller ? (gap / smaller) * 100 : 0,
    larger: right > left ? 'right' : left > right ? 'left' : null,
    typical,
    within: gap <= typical
  }
}

/** The arms and the legs, each only when the scan carries both sides. */
export function symmetryPairs(s: DexaSymmetry | null | undefined): SymmetryPair[] {
  if (!s) return []
  return [
    pair('arms', s.right_arm_lean, s.left_arm_lean, ARM_TYPICAL_GAP_LBS),
    pair('legs', s.right_leg_lean, s.left_leg_lean, LEG_TYPICAL_GAP_LBS)
  ].filter((p): p is SymmetryPair => p !== null)
}

/** "within typical · Δ 0.4 lbs · 4.1%" — the read under a pair of bars. */
export function symmetryCaption(p: SymmetryPair): string {
  return `${p.within ? 'within typical' : 'above typical'} · Δ ${p.gap.toFixed(1)} lbs · ${p.gapPct.toFixed(1)}%`
}
