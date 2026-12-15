// Left against right on a DEXA scan (shared/utils/dexaSymmetry.ts) — the reading under the DEXA
// page's bars and in the /ask fact sheet (audit #44 item 83).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ARM_TYPICAL_GAP_LBS, LEG_TYPICAL_GAP_LBS, symmetryCaption, symmetryPairs } from '../shared/utils/dexaSymmetry.ts'

test('a pair is its gap, the gap against the smaller side, and which side carries more', () => {
  const [arms, legs] = symmetryPairs({ right_arm_lean: 9.9, left_arm_lean: 9.4, right_leg_lean: 24.6, left_leg_lean: 25.2 })
  assert.equal(arms.limb, 'arms')
  assert.equal(arms.larger, 'right')
  assert.equal(arms.gap.toFixed(1), '0.5')
  assert.equal(arms.gapPct.toFixed(1), '5.3', 'half a pound on the 9.4 lb arm')
  assert.equal(arms.typical, ARM_TYPICAL_GAP_LBS)
  assert.equal(legs.larger, 'left')
  assert.equal(legs.typical, LEG_TYPICAL_GAP_LBS)
  assert.equal(symmetryCaption(legs), 'within typical · Δ 0.6 lbs · 2.4%')
})

test('the typical gap is a ceiling the gap may sit on: arms 0.5 lbs, legs 1.5', () => {
  const at = (right, left) => symmetryPairs({ right_arm_lean: right, left_arm_lean: left, right_leg_lean: right + 20, left_leg_lean: left + 20 })
  // Whole and half pounds, so the gap is the figure itself and not a float near it.
  assert.deepEqual(at(10, 9.5).map(p => p.within), [true, true])
  assert.deepEqual(at(10, 9).map(p => p.within), [false, true], 'a pound apart is over for arms, inside for legs')
  assert.deepEqual(at(10, 8).map(p => p.within), [false, false])
  assert.equal(symmetryCaption(at(10, 9)[0]), 'above typical · Δ 1.0 lbs · 11.1%')
})

test('level limbs have no larger side, and a pair missing a side is left out', () => {
  assert.equal(symmetryPairs({ right_arm_lean: 9, left_arm_lean: 9 })[0].larger, null)
  assert.deepEqual(symmetryPairs({ right_arm_lean: 9, right_leg_lean: 25, left_leg_lean: 25.5 }).map(p => p.limb), ['legs'])
  assert.deepEqual(symmetryPairs({ right_arm_lean: null, left_arm_lean: 9 }), [])
  assert.deepEqual(symmetryPairs(null), [])
  assert.deepEqual(symmetryPairs(undefined), [])
})
