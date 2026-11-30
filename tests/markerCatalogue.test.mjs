// The marker catalogue additions of audit #43 item 65 (app/data/biomarkers.ts +
// server/data/markerCaveats.ts): each key exists with a unit, a category and a range, the
// sensitive estradiol is its own key, and the drug caveats name the right compounds.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { BIOMARKERS } from '../app/data/biomarkers.ts'
import { MARKER_CAVEATS } from '../server/data/markerCaveats.ts'

test('cystatin C, free T4/T3, DHT and the sensitive estradiol are catalogued with units and ranges', () => {
  const expect = {
    cystatin_c: ['mg/L', 'metabolic'],
    t4_free: ['ng/dL', 'hormones'],
    t3_free: ['pg/mL', 'hormones'],
    dht: ['ng/dL', 'hormones'],
    estradiol_sensitive: ['pg/mL', 'hormones'],
    ck: ['U/L', 'metabolic']
  }
  for (const [key, [unit, category]] of Object.entries(expect)) {
    const m = BIOMARKERS[key]
    assert.ok(m, `${key} is catalogued`)
    assert.equal(m.unit, unit, `${key} unit`)
    assert.equal(m.category, category, `${key} category`)
    assert.ok(m.refMin !== undefined || m.refMax !== undefined, `${key} has a range`)
    assert.ok(!m.computed, `${key} is measured, so it is storable`)
  }
  assert.ok(BIOMARKERS.estradiol_sensitive.refMax < BIOMARKERS.estradiol.refMax, 'the LC/MS/MS range sits below the immunoassay\'s')
})

test('DHT is caveated on the 5-ARIs and the thyroid pair on growth hormone', () => {
  assert.deepEqual(MARKER_CAVEATS.dht.compounds, ['Finasteride', 'Dutasteride'])
  assert.match(MARKER_CAVEATS.dht.note, /two thirds/)
  for (const key of ['t4_free', 't3_free']) {
    assert.deepEqual(MARKER_CAVEATS[key].compounds, ['HGH', 'Somatropin'], key)
    assert.match(MARKER_CAVEATS[key].note, /T4 to T3/)
  }
})

test('the caveat table is general knowledge: compounds and how to read a marker on them, nobody\'s record', () => {
  // What is personal — a note on one reading, a dated event, a goal — is a row in the database
  // (migration 0026). This file is in a public repository (audit #44 item 58).
  for (const [key, caveat] of Object.entries(MARKER_CAVEATS)) {
    assert.ok(BIOMARKERS[key], `${key} is a catalogued marker`)
    assert.ok(caveat.compounds.length && caveat.note.length > 80, key)
    assert.doesNotMatch(caveat.note, /\b20\d\d-\d\d-\d\d\b/, `${key}: no dated event in a caveat`)
  }
  const source = readFileSync(new URL('../server/data/markerCaveats.ts', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /READING_NOTES|\b20\d\d-\d\d-\d\d\b/, 'no per-draw note, and no date, in the file')
  assert.equal(existsSync(new URL('../server/data/protocolEvents.ts', import.meta.url)), false, 'the events and the goal are rows, not a file')
})
