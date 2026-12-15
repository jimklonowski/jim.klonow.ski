// Unit tests for the day-save three-way merge (shared/utils/journalMerge.ts), audit #42 item 1.
// Same plain node:test + native TS type-stripping setup as cycles.test.mjs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mergeDaySave } from '../shared/utils/journalMerge.ts'

const day = (over = {}) => ({
  weight_lbs: null, bp_systolic: null, bp_diastolic: null, rhr: null, hrv: null,
  sodas: [], water: [], food: {}, ...over
})
const pour = (time, oz = 12) => ({ time, oz })
const soda = (time, drink = 'Coke', size = '12oz can') => ({ time, drink, size })

test('no row yet: the form is written as is', () => {
  const form = day({ water: [pour('08:00')], food: { lunch: 'gyros' } })
  assert.deepEqual(mergeDaySave(form, day(), null), { fields: form, kept: [] })
})

test('nothing changed elsewhere: the form decides, removals included', () => {
  const base = day({ water: [pour('08:00'), pour('10:00')], sodas: [soda('12:00')], food: { lunch: 'gyros' } })
  const form = day({ water: [pour('08:00')], sodas: [], food: { lunch: '' } }) // removed a pour, the soda, cleared lunch
  const { fields, kept } = mergeDaySave(form, base, base)
  assert.deepEqual(fields.water, [pour('08:00')])
  assert.deepEqual(fields.sodas, [])
  assert.deepEqual(fields.food, {})
  assert.deepEqual(kept, [])
})

test('a pour tapped elsewhere while the form was open survives the save', () => {
  const base = day({ water: [pour('08:00')] })
  const form = day({ water: [pour('08:00')], food: { dinner: 'rice + beef bowl' } }) // the form only added dinner
  const current = day({ water: [pour('08:00'), pour('11:30')] }) // the phone added a pour
  const { fields, kept } = mergeDaySave(form, base, current)
  assert.deepEqual(fields.water, [pour('08:00'), pour('11:30')])
  assert.deepEqual(fields.food, { dinner: 'rice + beef bowl' })
  assert.deepEqual(kept, ['1 water pour'])
})

test('the form\'s own list edits still apply on top of what arrived elsewhere, in time order', () => {
  const base = day({ sodas: [soda('12:00'), soda('15:00', 'Dr Pepper')] })
  const form = day({ sodas: [soda('15:00', 'Dr Pepper'), soda('18:00', 'Sprite')] }) // removed the 12:00, added an 18:00
  const current = day({ sodas: [soda('12:00'), soda('15:00', 'Dr Pepper'), soda('13:30', 'Coke Zero')] }) // phone added 13:30
  const { fields, kept } = mergeDaySave(form, base, current)
  assert.deepEqual(fields.sodas, [soda('13:30', 'Coke Zero'), soda('15:00', 'Dr Pepper'), soda('18:00', 'Sprite')])
  assert.deepEqual(kept, ['1 soda'])
})

test('duplicate identical items are counted, not collapsed', () => {
  // Two identical 12 oz pours at the same minute are two pours; removing one removes one.
  const base = day({ water: [pour('08:00'), pour('08:00')] })
  const form = day({ water: [pour('08:00')] })
  const current = day({ water: [pour('08:00'), pour('08:00'), pour('09:00')] })
  const { fields } = mergeDaySave(form, base, current)
  assert.deepEqual(fields.water, [pour('08:00'), pour('09:00')])
})

// --- a save sent twice (audit #44 item 2) ---
// The form's base only moves when the form is rebuilt from the row. A save whose response was
// lost, or one followed by a failed list refresh or a failed move, is sent again with the SAME
// base — while the row already holds what the first one wrote.

test('a replayed save does not add its rows a second time', () => {
  const base = day({ water: [pour('08:00')], sodas: [soda('12:00')] })
  const form = day({ water: [pour('08:00'), { ...pour('10:00'), id: 'tap-aaaaaaaa' }], sodas: [soda('12:00'), { ...soda('15:00', 'Sprite'), id: 'tap-bbbbbbbb' }] })
  const current = form // the first send landed
  const { fields, kept } = mergeDaySave(form, base, current)
  assert.deepEqual(fields.water, form.water)
  assert.deepEqual(fields.sodas, form.sodas)
  assert.deepEqual(kept, [], 'its own earlier write is not "logged elsewhere"')
})

test('a replayed save still keeps what really was logged elsewhere, and says only that', () => {
  const mine = { ...pour('10:00'), id: 'tap-aaaaaaaa' }
  const phone = { ...pour('11:30'), id: 'tap-cccccccc' }
  const base = day({ water: [pour('08:00')] })
  const form = day({ water: [pour('08:00'), mine] })
  const current = day({ water: [pour('08:00'), mine, phone] }) // first send landed, then the phone tapped
  const { fields, kept } = mergeDaySave(form, base, current)
  assert.deepEqual(fields.water, [pour('08:00'), mine, phone])
  assert.deepEqual(kept, ['1 water pour'])
})

test('two taps alike in everything but their id are two taps', () => {
  // The form adds a 12 oz pour at 10:00 and the phone taps one the same minute: different ids,
  // so neither is taken for a replay of the other.
  const mine = { ...pour('10:00'), id: 'tap-aaaaaaaa' }
  const phone = { ...pour('10:00'), id: 'tap-cccccccc' }
  const { fields, kept } = mergeDaySave(day({ water: [mine] }), day(), day({ water: [phone] }))
  assert.deepEqual(fields.water, [phone, mine])
  assert.deepEqual(kept, ['1 water pour'])
})

test('a replayed removal does not take a second identical row', () => {
  // Two identical pours, the form removed one, the first send landed: one is left and stays.
  const base = day({ water: [pour('08:00'), pour('08:00'), pour('09:00')], sodas: [soda('12:00')] })
  const form = day({ water: [pour('08:00'), pour('09:00')], sodas: [] })
  const current = form
  const { fields, kept } = mergeDaySave(form, base, current)
  assert.deepEqual(fields.water, [pour('08:00'), pour('09:00')])
  assert.deepEqual(fields.sodas, [])
  assert.deepEqual(kept, [])
})

test('food merges per slot: the form\'s edit wins, an untouched slot takes the quick-logged value', () => {
  const base = day({ food: { breakfast: 'protein shake' } })
  const form = day({ food: { breakfast: 'protein + creatine shake', dinner: 'gyros' } }) // edited breakfast, added dinner
  const current = day({ food: { breakfast: 'protein shake', lunch: 'costco pizza', snack_pm: 'almonds' } }) // hub quick-logged lunch + a snack
  const { fields, kept } = mergeDaySave(form, base, current)
  assert.deepEqual(fields.food, { breakfast: 'protein + creatine shake', lunch: 'costco pizza', snack_pm: 'almonds', dinner: 'gyros' })
  assert.deepEqual(kept, ['lunch', 'snack pm'])
})

test('clearing a slot on the form clears it even if it was also changed elsewhere', () => {
  const base = day({ food: { lunch: 'gyros' } })
  const form = day({ food: { lunch: '' } })
  const current = day({ food: { lunch: 'gyros + fries' } })
  assert.deepEqual(mergeDaySave(form, base, current).fields.food, {})
})

test('vitals the form left alone take what the webhook wrote; an edited vital wins', () => {
  const base = day({ weight_lbs: null, rhr: 55 })
  const form = day({ weight_lbs: null, rhr: 57 }) // user corrected RHR, left weight blank
  const current = day({ weight_lbs: 173.8, rhr: 55, hrv: 41 }) // Apple Health landed weight + HRV
  const { fields, kept } = mergeDaySave(form, base, current)
  assert.equal(fields.weight_lbs, 173.8)
  assert.equal(fields.rhr, 57)
  assert.equal(fields.hrv, 41)
  assert.deepEqual(kept, ['weight', 'HRV'])
})

test('a vital shown from another source goes back as the row holds it, and is not news', () => {
  // The form loaded Whoop's 62; the row's own HRV is Apple's 48. Nothing happened elsewhere.
  const seen = day({ rhr: 55, hrv: 62 })
  const untouched = mergeDaySave(day({ rhr: 55, hrv: 62 }), seen, seen, { hrv: 48 })
  assert.equal(untouched.fields.hrv, 48, 'the journal keeps its own figure')
  assert.deepEqual(untouched.kept, [], 'no "kept what was logged elsewhere" on every save')
  // A row with no HRV of its own stays without one: Whoop's figure is not copied into it.
  assert.equal(mergeDaySave(day({ hrv: 62 }), seen, seen, { hrv: null }).fields.hrv, null)
  // Typed over, the form's figure is the row's.
  assert.equal(mergeDaySave(day({ rhr: 55, hrv: 50 }), seen, seen, { hrv: 48 }).fields.hrv, 50)
  assert.equal(mergeDaySave(day({ rhr: 55, hrv: null }), seen, seen, { hrv: 48 }).fields.hrv, null, 'cleared is cleared')
  // Whoop's night landing while the page was open IS news — and still not written to the row.
  const arrived = mergeDaySave(day({ hrv: 48 }), day({ hrv: 48 }), day({ hrv: 62 }), { hrv: 48 })
  assert.deepEqual(arrived.kept, ['HRV'])
  assert.equal(arrived.fields.hrv, 48)
})

test('a vital the user cleared stays cleared when nothing arrived elsewhere', () => {
  const base = day({ weight_lbs: 170 })
  const form = day({ weight_lbs: null })
  assert.equal(mergeDaySave(form, base, base).fields.weight_lbs, null)
})
