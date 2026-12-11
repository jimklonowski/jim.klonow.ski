// The one local-mirror helper behind the journal widgets (app/utils/journalPatch.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { overlayTaps, patchJournalDay, setPendingTapSource, withSlot } from '../app/utils/journalPatch.ts'

const ref = value => ({ value })
const water = (id, date = '2026-10-21', oz = 12) => ({ id, kind: 'water', date, time: '09:00', oz })
const soda = (id, date = '2026-10-21') => ({ id, kind: 'soda', date, time: '13:00', drink: 'Dr Pepper', size: '12oz can' })
const meal = (slot, text, date = '2026-10-21', was = '') => ({ id: `meal-${slot}`, kind: 'meal', date, slot, text, was })

test('overlayTaps: each queued tap goes on its day after the server\'s rows, once', () => {
  const list = [{ date: '2026-10-20', water: [{ time: '08:00', oz: 8 }] }, { date: '2026-10-21', sodas: [{ time: '12:00', id: 'srv' }] }]
  const out = overlayTaps(list, [water('tap-w'), soda('tap-s'), water('tap-y', '2026-10-20', 16)])
  assert.notEqual(out, list)
  assert.deepEqual(list[1], { date: '2026-10-21', sodas: [{ time: '12:00', id: 'srv' }] }, 'the input is not mutated')
  assert.deepEqual(out[0].water, [{ time: '08:00', oz: 8 }, { time: '09:00', oz: 16, id: 'tap-y' }])
  assert.deepEqual(out[1].sodas, [{ time: '12:00', id: 'srv' }, { time: '13:00', drink: 'Dr Pepper', size: '12oz can', id: 'tap-s' }])
  assert.deepEqual(out[1].water, [{ time: '09:00', oz: 12, id: 'tap-w' }])
  // Already there by id (it landed; only the answer was lost), or nothing queued: the same array.
  assert.equal(overlayTaps(out, [water('tap-w'), soda('tap-s')]), out)
  assert.equal(overlayTaps(list, []), list)
  // A day with no row yet gets one, in date order; a null list reads as empty.
  assert.deepEqual(overlayTaps([{ date: '2026-10-19' }, { date: '2026-10-22', water: null }], [water('a'), water('b', '2026-10-22')]).map(e => [e.date, e.water?.length]), [['2026-10-19', undefined], ['2026-10-21', 1], ['2026-10-22', 1]])
})

test('patchJournalDay keeps the queued taps on the day a server list is written into', () => {
  setPendingTapSource(() => [water('tap-a')])
  try {
    const data = ref([{ date: '2026-10-21', water: [{ time: '09:00', oz: 12, id: 'tap-a' }] }])
    // The next tap's answer: the server's list, which cannot hold the queued one.
    patchJournalDay(data, '2026-10-21', { water: [{ time: '10:00', oz: 12, id: 'tap-b' }] })
    assert.deepEqual(data.value[0].water.map(w => w.id), ['tap-b', 'tap-a'])
    // A patch to another field of the day (the food card) leaves the lists as they are.
    const before = data.value[0].water
    patchJournalDay(data, '2026-10-21', { food: { breakfast: 'eggs' } })
    assert.equal(data.value[0].water, before)
  }
  finally {
    setPendingTapSource(() => [])
  }
})

test('an existing day is replaced by a NEW array with the patch merged in', () => {
  const data = ref([{ date: '2026-10-20', sodas: [] }, { date: '2026-10-21', sodas: [], water: [{ oz: 12 }] }])
  const before = data.value
  patchJournalDay(data, '2026-10-21', { sodas: [{ time: '12:00' }] })
  assert.notEqual(data.value, before, 'reassigned, not mutated')
  assert.deepEqual(data.value[1], { date: '2026-10-21', sodas: [{ time: '12:00' }], water: [{ oz: 12 }] })
  assert.deepEqual(data.value[0], before[0])
})

test('a day with no row yet is inserted in date order', () => {
  const data = ref([{ date: '2026-10-19' }, { date: '2026-10-21' }])
  patchJournalDay(data, '2026-10-20', { water: [{ oz: 12 }] })
  assert.deepEqual(data.value.map(e => e.date), ['2026-10-19', '2026-10-20', '2026-10-21'])
  assert.deepEqual(data.value[1], { date: '2026-10-20', water: [{ oz: 12 }] })
})

test('before the list has loaded there is nothing to mirror into', () => {
  const data = ref(null)
  patchJournalDay(data, '2026-10-20', { water: [] })
  assert.equal(data.value, null)
})

// --- a queued meal (audit #44 item 79): one slot of one day SET, not a row added ---

test('overlayTaps: a queued meal sets its slot, a queued clear empties it, and neither touches the rest', () => {
  const list = [{ date: '2026-10-21', food: { breakfast: 'oats', lunch: 'old lunch' }, water: [{ time: '08:00', oz: 8 }] }]
  const out = overlayTaps(list, [meal('lunch', 'chicken rice bowl'), meal('breakfast', '')])
  assert.deepEqual(out[0].food, { lunch: 'chicken rice bowl' })
  assert.deepEqual(out[0].water, [{ time: '08:00', oz: 8 }], 'the day\'s lists are untouched')
  assert.deepEqual(list[0].food, { breakfast: 'oats', lunch: 'old lunch' }, 'the input is not mutated')
  // The day already reads so (it landed and only the answer was lost, or the overlay ran before):
  // the same array, so an overlay on every server answer changes nothing it need not.
  assert.equal(overlayTaps(out, [meal('lunch', 'chicken rice bowl'), meal('breakfast', '')]), out)
  // A clear of a slot the day never had is nothing to show.
  assert.equal(overlayTaps(list, [meal('dinner', '')]), list)
  // A day with no row yet gets one, in date order — with only the meal on it.
  assert.deepEqual(overlayTaps([{ date: '2026-10-19' }, { date: '2026-10-22' }], [meal('dinner', 'steak')]), [{ date: '2026-10-19' }, { date: '2026-10-21', food: { dinner: 'steak' } }, { date: '2026-10-22' }])
  // A meal and a pour queued for the same day both show.
  const both = overlayTaps([], [water('tap-w'), meal('lunch', 'soup')])
  assert.deepEqual(both, [{ date: '2026-10-21', water: [{ time: '09:00', oz: 12, id: 'tap-w' }], food: { lunch: 'soup' } }])
})

test('patchJournalDay: a server answer for another slot leaves the queued meal showing', () => {
  setPendingTapSource(() => [meal('lunch', 'chicken rice bowl')])
  try {
    const data = ref([{ date: '2026-10-21', food: { lunch: 'chicken rice bowl' } }])
    // Dinner got through; the server's food cannot hold the lunch still in the outbox.
    patchJournalDay(data, '2026-10-21', { food: { dinner: 'steak' } })
    assert.deepEqual(data.value[0].food, { dinner: 'steak', lunch: 'chicken rice bowl' })
    // An empty patch re-reads the day through the overlay: how a meal just queued gets on screen.
    setPendingTapSource(() => [meal('lunch', 'soup')])
    patchJournalDay(data, '2026-10-21', {})
    assert.equal(data.value[0].food.lunch, 'soup')
  }
  finally {
    setPendingTapSource(() => [])
  }
})

test('withSlot: a new object with one slot set, or without it for an empty text', () => {
  const food = { breakfast: 'oats', lunch: 'soup' }
  assert.deepEqual(withSlot(food, 'lunch', 'salad'), { breakfast: 'oats', lunch: 'salad' })
  assert.deepEqual(withSlot(food, 'lunch', ''), { breakfast: 'oats' })
  assert.deepEqual(withSlot(food, 'dinner', 'steak'), { breakfast: 'oats', lunch: 'soup', dinner: 'steak' })
  assert.deepEqual(withSlot(null, 'dinner', 'steak'), { dinner: 'steak' })
  assert.deepEqual(withSlot(undefined, 'dinner', ''), {})
  assert.deepEqual(food, { breakfast: 'oats', lunch: 'soup' }, 'the input is not mutated')
})
