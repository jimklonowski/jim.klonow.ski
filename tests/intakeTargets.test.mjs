// The water goal and protein target as digest fact lines (shared/utils/intakeTargets.ts), and
// the digest prompts that read them (server/utils/digestPrompts.ts) — audit #44 item 33.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { caffeineDayFact, dayPartOf, dayUnderWayFact, intakeTargetsFor, proteinTargetDayFact, proteinTargetWeekFact, sodiumFibreFact, waterGoalDayFact, waterGoalWeekFact } from '../shared/utils/intakeTargets.ts'
import { dailyDigestPrompt, readerContext, weeklyDigestPrompt } from '../server/utils/digestPrompts.ts'
import { labsSummaryPrompt } from '../server/utils/summaryPrompts.ts'
import { clinicalCalcs } from '../shared/utils/clinicalCalcs.ts'
import { AS_NEEDED, RULES, STANDING } from './_fixtures/protocol.mjs'
import { GOALS } from './_fixtures/context.mjs'

const SCANS = [
  { date: '2031-01-10', total: { lean_mass_lbs: 140 } },
  { date: '2031-06-10', total: { lean_mass_lbs: 150.25 } },
  { date: '2031-09-10', total: {} }
]

test('the targets in force: the profile\'s water goal or the default, a fixed protein target or the lean rule as of the date', () => {
  const none = intakeTargetsFor({}, SCANS, '2031-07-01')
  assert.deepEqual(none, { waterGoalOz: 100, waterGoalSet: false, protein: null })
  assert.equal(intakeTargetsFor(null, [], '2031-07-01').protein, null)
  const fixed = intakeTargetsFor({ water_goal_oz: '120', protein_target_g: '185', protein_per_lb_lean: '1' }, SCANS, '2031-07-01')
  assert.equal(fixed.waterGoalOz, 120)
  assert.equal(fixed.waterGoalSet, true)
  assert.deepEqual(fixed.protein, { grams: 185, source: 'fixed' }, 'the typed figure is the override')
  const lean = intakeTargetsFor({ protein_per_lb_lean: '1.1' }, SCANS, '2031-07-01').protein
  assert.deepEqual([lean.grams, lean.source, lean.scanDate], [165, 'lean', '2031-06-10'])
  assert.equal(intakeTargetsFor({ protein_per_lb_lean: '1.1' }, SCANS, '2031-03-01').protein.grams, 154, 'a digest for March reads the January scan')
  assert.equal(intakeTargetsFor({ water_goal_oz: 'abc' }, [], '2031-07-01').waterGoalSet, false, 'an unparseable goal is not a goal')
})

test('the Water goal line: the goal, whether it is the owner\'s, and the verdict on the amount', () => {
  const set = intakeTargetsFor({ water_goal_oz: '100' }, [], '2031-07-01')
  const dflt = intakeTargetsFor({}, [], '2031-07-01')
  assert.equal(waterGoalDayFact(set, 104), 'Water goal: 100 oz/day — met (104 oz)')
  assert.equal(waterGoalDayFact(set, 100), 'Water goal: 100 oz/day — met (100 oz)')
  assert.equal(waterGoalDayFact(set, 99.6), 'Water goal: 100 oz/day — 0.4 oz short (99.6 oz)', 'met on the amount, never on a rounded figure')
  assert.equal(waterGoalDayFact(dflt, 84), 'Water goal: 100 oz/day (the tracker\'s default; none is set on the profile) — 16 oz short (84 oz)')
  assert.equal(waterGoalWeekFact(set, [104, 0, 60, 100, 0, 0, 99]), 'Water goal: 100 oz/day — met on 2 of the 4 days that logged water', 'an unlogged day is unknown, not a miss')
  assert.equal(waterGoalWeekFact(set, [120]), 'Water goal: 100 oz/day — met on 1 of the 1 day that logged water')
  assert.equal(waterGoalWeekFact(set, [0, 0]), 'Water goal: 100 oz/day')
})

// A daily regenerated on the day itself: the sheet had only the date, so 05:00 and 17:00 read
// alike and the model wrote "water ended 8 oz short" at 15:20.
test('a day still under way: the water left is "to go", and the sheet and the prompt carry the hour', () => {
  const set = intakeTargetsFor({ water_goal_oz: '100' }, [], '2031-07-01')
  assert.equal(waterGoalDayFact(set, 8, '05:10'), 'Water goal: 100 oz/day — 92 oz to go (8 oz so far at 05:10; the day is still under way, so this is what is left, not a shortfall)')
  assert.equal(waterGoalDayFact(set, 104, '15:20'), 'Water goal: 100 oz/day — met already (104 oz so far)')
  assert.doesNotMatch(waterGoalDayFact(set, 92, '15:20'), /short \(/, 'never the closed day\'s verdict')
  assert.equal(waterGoalDayFact(set, 92, null), 'Water goal: 100 oz/day — 8 oz short (92 oz)', 'a closed day is still judged')

  assert.deepEqual(['00:00', '04:59', '05:00', '07:59', '08:00', '11:59', '12:00', '16:59', '17:00', '20:59', '21:00', '23:59'].map(dayPartOf),
    ['before dawn', 'before dawn', 'early morning', 'early morning', 'morning', 'morning', 'afternoon', 'afternoon', 'evening', 'evening', 'late evening', 'late evening'])
  const line = dayUnderWayFact('05:10')
  assert.match(line, /^Day still under way: this recap is being written at 05:10 Chicago time \(early morning\) on the day itself\./)
  assert.match(line, /running totals as of that time, not the day's final figures/)

  const protocol = { rules: RULES, standing: STANDING, asNeeded: AS_NEEDED, supplements: [] }
  const open = dailyDigestPrompt('2026-11-19', line, '', protocol, GOALS, '05:10')
  assert.match(open, /Check-in for Thursday, Nov 19, 2026, written at 05:10 Chicago time with the day still under way:/)
  assert.ok(open.includes('"Day still under way" line'), 'the rules point at the line the sheet prints')
  assert.match(open, /never say it "ended"/)
  assert.match(open, /what stands out about the day so far,/)
  const closed = dailyDigestPrompt('2026-11-19', 'Water: 92 oz', '', protocol, GOALS)
  assert.match(closed, /Recap for Thursday, Nov 19, 2026:/)
  assert.doesNotMatch(closed, /check-in|Check-in for|"Day still under way" line|day so far/, 'a closed day\'s prompt is unchanged')
})

test('the Protein target line: where the target comes from, and a verdict only on complete figures', () => {
  const fixed = { grams: 180, source: 'fixed' }
  const lean = intakeTargetsFor({ protein_per_lb_lean: '1' }, SCANS, '2031-07-01').protein
  assert.equal(proteinTargetDayFact(fixed, 184.6, true), 'Protein target: 180 g/day (set by hand) — met (185 g)')
  assert.equal(proteinTargetDayFact(fixed, 141.7, true), 'Protein target: 180 g/day (set by hand) — 38 g short (142 g)')
  assert.equal(proteinTargetDayFact(fixed, 90, false), 'Protein target: 180 g/day (set by hand) — not judged: the day\'s protein figure is a floor, not a total')
  assert.equal(proteinTargetDayFact(fixed, 190, false), 'Protein target: 180 g/day (set by hand) — met already (190 g so far)', 'a floor over the target has met it')
  assert.equal(proteinTargetDayFact(lean, 150, true), 'Protein target: 150 g/day (1 g per lb of lean mass × 150.3 lb lean on the 2031-06-10 DEXA) — met (150 g)')
  assert.equal(proteinTargetWeekFact(fixed, 150, 4), 'Protein target: 180 g/day (set by hand) — the average of 150 g over the 4 complete days is 30 g short')
  assert.equal(proteinTargetWeekFact(fixed, 181, 1), 'Protein target: 180 g/day (set by hand) — the average of 181 g over the 1 complete day meets it')
  assert.equal(proteinTargetWeekFact(fixed, null, 0), 'Protein target: 180 g/day (set by hand) — not judged: no day in the period has complete meal figures')
})

// The prompts name the two lines exactly as the fact sheet prints them, and the standing reader
// paragraph states nothing that can go stale.
test('the prompts read the lines the fact sheet emits, and the reader paragraph carries no perishable fact', () => {
  const protocol = { rules: RULES, standing: STANDING, asNeeded: AS_NEEDED, supplements: [] }
  const set = intakeTargetsFor({ water_goal_oz: '100', protein_target_g: '180' }, [], '2026-11-19')
  const facts = [waterGoalDayFact(set, 84), proteinTargetDayFact(set.protein, 150, true)].join('\n')
  for (const prompt of [dailyDigestPrompt('2026-11-19', facts, '', protocol, GOALS), weeklyDigestPrompt('2026-11-08', '2026-11-14', facts, '', protocol, GOALS)]) {
    for (const name of ['Water goal', 'Protein target']) {
      assert.ok(prompt.includes(`"${name}" line`), `the ground rules point at the ${name} line`)
      assert.ok(facts.split('\n').some(l => l.startsWith(`${name}: `)), `and the sheet has a line that starts "${name}: "`)
    }
    assert.ok(!/"(Water goal|Protein target)" fact/.test(prompt), 'no reference to a fact the sheet does not print')
    assert.ok(!/otherwise about 100 oz/.test(prompt), 'no fallback goal for the model to assume')
  }
  // The framing paragraph alone: everything before the generated schedule.
  const framing = readerContext('2026-11-19', protocol, GOALS).split('Intended dosing schedule')[0]
  assert.ok(framing.length > 400, 'the paragraph is there')
  // The only digits allowed are in two peptide names.
  const unnamed = framing.replace(/BPC-157|TB-500/g, '')
  assert.ok(!/\d/.test(unnamed), `no figure of any kind: ${unnamed.match(/[^.]*\d[^.]*/)?.[0] ?? ''}`)
  for (const stale of [/Primobolan|Anavar|Anastrozole/i, /not currently taking/i, /recently over/i, /running high/i]) {
    assert.ok(!stale.test(framing), `no perishable claim (${stale})`)
  }
  // The labs summary opens with the same kind of paragraph, and had the same three claims in it.
  const blank = { protocolBlock: '', supplementBlock: '', cycleBlock: '', vaccineBlock: '', eventBlock: '', plannedBlock: '', phlebotomyBlock: '', goalsBlock: '', accutaneBlock: '', calcsBlock: '', pgxBlock: '', qualitativeBlock: '' }
  const labs = labsSummaryPrompt({ ...blank, date: '2026-11-19', fasting: true, protocol, goals: GOALS, draws: [{ date: '2026-11-19', fasting: true }], markerLines: ['LDL [mg/dL]: NEW 2026-11-19: 90'], readingNotes: [] })
  const labsOpening = labs.split('Intended dosing schedule')[0]
  assert.ok(labsOpening.length > 400 && !/\d/.test(labsOpening), `the labs opening has no figure: ${labsOpening.match(/[^.]*\d[^.]*/)?.[0] ?? ''}`)
  for (const stale of [/Primobolan|Anavar|Anastrozole/i, /not currently taking/i, /has been climbing/i, /may read over/i]) {
    assert.ok(!stale.test(labsOpening), `no perishable claim in the labs opening (${stale})`)
  }
  assert.match(readerContext('2026-11-19', protocol, GOALS), /Intended dosing schedule/, 'the schedule still follows it')
  assert.match(readerContext('2026-11-19', protocol, GOALS), /Current goals \(stated 2026-10-23\)/, 'and the dated goals')
  assert.doesNotMatch(readerContext('2026-10-01', protocol, GOALS), /Current goals/, 'a prompt for a day before the goals were stated has none')
  assert.doesNotMatch(readerContext('2026-11-19', protocol, []), /Current goals/, 'and with no goal on file, none is invented')
  assert.match(labs, /Current goals \(stated 2026-10-23\)/, 'the labs summary reads the goal it is handed')
  // The prompt audit, PA8: the calculators hand over a PSA that is already doubled on a 5-ARI,
  // and the prompt used to tell the model to double an on-treatment PSA as well.
  assert.doesNotMatch(labs, /double an on-treatment PSA/, 'the prompt does not ask for a second doubling')
  const adjusted = clinicalCalcs([], { date: '2026-11-19', markers: { psa: 1 } }, { birthDate: null, fiveAri: () => null }).find(c => c.key === 'psa_adjusted')
  assert.ok(labs.includes(`"${adjusted.label}"`), `the prompt names the calculator's line as the calculator labels it ("${adjusted.label}")`)
})

// Audit #44 item 34: the sodium line called half a day complete, and the caffeine line could
// print "last at null".
test('sodium and fibre are complete only on a day logged through to dinner with every figure', () => {
  const full = { sodium_mg: 1840.4, sodiumMissing: 0, fiber_g: 21.6, fiberMissing: 0 }
  assert.equal(sodiumFibreFact(full, true), 'Sodium and fibre: sodium ≈ 1840 mg; fibre ≈ 22 g. The 2,300 mg/day sodium guideline is the reference for this complete figure.')
  const partial = sodiumFibreFact(full, false)
  assert.match(partial, /sodium ≈ 1840 mg \(a floor: the day is not logged through to dinner\)/, 'breakfast and lunch with full figures are still not the day')
  assert.match(partial, /fibre ≈ 22 g \(a floor: the day is not logged through to dinner\)/)
  assert.match(partial, /The sodium figure is a floor: do not compare it with the 2,300 mg\/day guideline/)
  assert.doesNotMatch(partial, /complete figure/)
  const missing = sodiumFibreFact({ sodium_mg: 900, sodiumMissing: 2, fiber_g: 10, fiberMissing: 1 }, true)
  assert.match(missing, /sodium ≈ 900 mg \(a floor: 2 meals without a sodium figure\)/)
  assert.match(missing, /fibre ≈ 10 g \(a floor: 1 meal without a fibre figure\)/)
  assert.match(sodiumFibreFact({ sodium_mg: 900, sodiumMissing: 1, fiber_g: 0, fiberMissing: 0 }, false), /\(a floor: 1 meal without a sodium figure, and the day is not logged through to dinner\)/)
  assert.equal(sodiumFibreFact({ sodium_mg: 0, sodiumMissing: 0, fiber_g: 12, fiberMissing: 0 }, true), 'Sodium and fibre: fibre ≈ 12 g.', 'no sodium figure, no guideline sentence')
  assert.equal(sodiumFibreFact({ sodium_mg: 0, sodiumMissing: 3, fiber_g: 0, fiberMissing: 3 }, true), '')
})

test('the caffeine line names the last drink\'s time only when one was logged', () => {
  assert.equal(caffeineDayFact(150, '16:20', 109, 14), 'Caffeine: 150 mg from logged drinks, last at 16:20, 109 mg of it after 14:00 (late caffeine costs sleep)')
  assert.equal(caffeineDayFact(95, null, 0, 14), 'Caffeine: 95 mg from logged drinks', 'a drink saved without a time: no "last at null"')
  assert.equal(caffeineDayFact(95, '', 0, 14), 'Caffeine: 95 mg from logged drinks')
  assert.equal(caffeineDayFact(95, '09:05', 0, 14), 'Caffeine: 95 mg from logged drinks, last at 09:05')
  assert.equal(caffeineDayFact(0, '09:05', 0, 14), '')
})
