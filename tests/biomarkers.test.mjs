// Derived markers (app/data/biomarkers.ts computeMarkers) — computed at read time, never stored.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { BIOMARKERS, computeMarkers, isEchoOnly, statusLabel } from '../app/data/biomarkers.ts'
import { PSA_FIRST_YEAR_RISE, PSA_REFERRAL, PSA_VELOCITY_WATCH } from '../shared/utils/clinicalCalcs.ts'

const panel = { glucose: 90, insulin: 9, triglycerides: 80, hdl: 50, cholesterol: 180, ldl: 100 }

// Audit #44 item 26: the PSA card's text named a 1.4 ng/mL rise while the calculator under the
// cards flagged a velocity of 0.75. Both lines now come from clinicalCalcs' constants.
test('the PSA card names the same follow-up lines the calculator uses', () => {
  const text = BIOMARKERS.psa.description
  assert.equal(BIOMARKERS.psa.refMax, PSA_REFERRAL)
  assert.ok(text.includes(`above ${PSA_REFERRAL.toFixed(1)}`), text)
  assert.ok(text.includes(`faster than ${PSA_VELOCITY_WATCH} ng/mL a year`), text)
  assert.ok(text.includes(`more than ${PSA_FIRST_YEAR_RISE} ng/mL within the first year`), text)
  assert.ok(PSA_FIRST_YEAR_RISE > PSA_VELOCITY_WATCH, 'the first-year line is the looser of the two')
})

test('a fasting draw gets every derived marker its inputs allow', () => {
  const m = computeMarkers(panel, true)
  assert.equal(m.homa_ir, 2) // 90 × 9 / 405
  assert.equal(m.trig_hdl_ratio, 1.6)
  assert.equal(m.remnant_cholesterol, 30)
})

test('HOMA-IR is a fasting index — a non-fasting draw gets none (audit #43 item 14)', () => {
  const m = computeMarkers(panel, false)
  assert.equal(m.homa_ir, undefined)
  // Trig/HDL stays: older CHW panels print no fasting line, so "non-fasting" there is often unknown.
  assert.equal(m.trig_hdl_ratio, 1.6)
})

test('a reported value is never overwritten by a computed one', () => {
  assert.equal(computeMarkers({ ...panel, homa_ir: 1.1 }, true).homa_ir, 1.1)
  assert.equal(computeMarkers({ ...panel, homa_ir: 1.1 }, false).homa_ir, 1.1)
})

test('nothing is derived from a censored reading (audit #43 item 15)', () => {
  const t = { testosterone_total: 1500, testosterone_free: 250 }
  // The CHW immunoassay ceiling — free T % over a bound is not a measurement. The caller says
  // which inputs are bounds (the draw's own notes, shared/utils/labNotes.ts isCensored).
  assert.equal(computeMarkers(t, true, k => k === 'testosterone_total').free_t_pct, undefined)
  assert.equal(computeMarkers(t, true, () => false).free_t_pct, 1.67)
  assert.equal(computeMarkers(t, true).free_t_pct, 1.67, 'no predicate, nothing censored')
})

test('an echo-only row is a scan, not a draw (audit #43 item 16)', () => {
  // Jim's 2025-09-05 shape: five cardiac measurements and untagged section findings.
  assert.equal(isEchoOnly({ markers: { la_volume_index: 30, ejection_fraction: 60 }, qualitative: [{ name: 'Left Ventricle', result: 'normal' }, { name: 'Rhythm', result: 'sinus' }] }), true)
  // Findings only, tagged.
  assert.equal(isEchoOnly({ markers: {}, qualitative: [{ name: 'Mitral Valve', result: 'trace', category: 'echo' }] }), true)
  // An echo saved onto a blood draw's own date: the row stays a draw.
  assert.equal(isEchoOnly({ markers: { la_volume_index: 30, hematocrit: 51.7 }, qualitative: [] }), false)
  // A genetic result alone is not an echo; nor is an empty row.
  assert.equal(isEchoOnly({ markers: {}, qualitative: [{ name: 'APOE', result: 'e3/e3', category: 'genetic' }] }), false)
  assert.equal(isEchoOnly({ markers: {}, qualitative: [] }), false)
  assert.equal(isEchoOnly({ markers: { hematocrit: 51.7 } }), false)
})

test('OPT is earned inside the optimal band; in range otherwise reads IN (audit #43 item 27)', () => {
  const t = BIOMARKERS.testosterone_total // ref 250–1100, optimal 600–1000
  assert.equal(statusLabel(400, t), 'IN', 'in range, below the optimal band')
  assert.equal(statusLabel(800, t), 'OPT')
  assert.equal(statusLabel(1050, t), 'IN', 'in range, above the optimal band')
  assert.equal(statusLabel(1500, t), 'HIGH')
  assert.equal(statusLabel(200, t), 'LOW')
  assert.equal(statusLabel(null, t), '—')
  // A marker with no optimal band never earns OPT.
  assert.equal(BIOMARKERS.hematocrit.optimalMin ?? BIOMARKERS.hematocrit.optimalMax, undefined)
  assert.equal(statusLabel(45, BIOMARKERS.hematocrit), 'IN')
  // A one-sided optimal band (hs-CRP: optimal below 0.5).
  assert.equal(statusLabel(0.3, BIOMARKERS.hs_crp), 'OPT')
  assert.equal(statusLabel(0.8, BIOMARKERS.hs_crp), 'IN')
})

// The prompt audit, PA10: the extraction prompt prints each key's stored unit, read from the
// catalogue. A key in the handler's list with no catalogue entry would go out with no unit, and
// its value would be dropped on the save.
test('every key the PDF extraction can return is a marker in the catalogue', () => {
  const src = readFileSync(new URL('../server/api/labs/process-pdf.post.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  const list = /const BLOODWORK_KEY_LIST = `([^`]+)`/.exec(src)?.[1] ?? ''
  const keys = [...list.matchAll(/→ (\w+)$/gm)].map(m => m[1])
  assert.ok(keys.length > 70, `the list was found (${keys.length} lines)`)
  assert.deepEqual(keys.filter(k => !BIOMARKERS[k]), [], 'keys with no catalogue entry')
  assert.deepEqual(keys.filter(k => BIOMARKERS[k]?.computed), [], 'a computed marker is never read off a report')
  assert.equal(list.split('\n').every(l => /^.+ → \w+$/.test(l)), true, 'every line is "LAB NAME → key"')
})
