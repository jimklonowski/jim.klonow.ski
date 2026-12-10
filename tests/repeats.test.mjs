// Repeat without the keyboard (audit #44 item 74): which drinks and which meals get a one-tap
// chip (shared/utils/repeats.ts). The log here is made up.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  DRINK_NEAR_MINUTES, FAVORITE_MEAL_DAYS, FAVORITE_MEAL_MIN, RECENT_DRINK_CHIPS, RECENT_DRINK_DAYS,
  favoritesBySlot, recentDrinkTitle, recentDrinks, repeatDrinkKey, slotFavorites, snackSlotForTime
} from '../shared/utils/repeats.ts'
import { shiftDays } from '../shared/utils/dates.ts'
import { mealKey } from '../shared/utils/mealKey.ts'

const TODAY = '2026-11-20'
const day = (back, sodas = [], food = {}) => ({ date: shiftDays(TODAY, -back), sodas, food })
const can = (time, drink, size = '12oz can') => ({ time, drink, size })

// ── drinks ───────────────────────────────────────────────────────────────────

/** A fortnight: a lemon tea most mornings, a cola most afternoons, a sports bottle some evenings. */
function fortnight() {
  const days = []
  for (let back = 10; back >= 1; back--) {
    const sodas = [can('13:10', 'Cola')]
    if (back % 2) sodas.unshift(can('06:05', 'Lemon Tea'))
    if (back % 3 === 0) sodas.push(can('19:40', 'Sports Drink', '20oz bottle'))
    days.push(day(back, sodas))
  }
  return days
}

test('the chips are ranked for the time of day, then by count', () => {
  const morning = recentDrinks(fortnight(), { date: TODAY, time: '06:30' })
  assert.deepEqual(morning.map(d => d.drink), ['Lemon Tea', 'Cola', 'Sports Drink'], 'the morning drink first at 06:30, though the cola is logged twice as often')
  assert.deepEqual(morning.map(d => [d.count, d.near]), [[5, 5], [10, 0], [3, 0]])
  const afternoon = recentDrinks(fortnight(), { date: TODAY, time: '14:00' })
  assert.deepEqual(afternoon.map(d => d.drink), ['Cola', 'Lemon Tea', 'Sports Drink'])
  const evening = recentDrinks(fortnight(), { date: TODAY, time: '20:00' })
  assert.equal(evening[0].drink, 'Sports Drink')
  assert.equal(evening[0].size, '20oz bottle')
  assert.equal(evening[0].last, `${shiftDays(TODAY, -3)} 19:40`)
})

test('"around this time" is a window either side, and wraps midnight', () => {
  const log = [day(1, [can('23:30', 'Late Tea'), can('09:00', 'Cola')])]
  assert.equal(recentDrinks(log, { date: TODAY, time: '00:45' })[0].drink, 'Late Tea', '23:30 is 75 minutes from 00:45')
  const edge = [day(1, [can('10:00', 'Cola')])]
  const at = minutes => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
  assert.equal(recentDrinks(edge, { date: TODAY, time: at(600 + DRINK_NEAR_MINUTES) })[0].near, 1)
  assert.equal(recentDrinks(edge, { date: TODAY, time: at(600 + DRINK_NEAR_MINUTES + 1) })[0].near, 0)
  // No clock to rank by: count, then recency.
  assert.deepEqual(recentDrinks(fortnight(), { date: TODAY, time: '' }).map(d => d.drink), ['Cola', 'Lemon Tea', 'Sports Drink'])
})

test('the quick-add\'s own drink is left out, by name AND container', () => {
  const log = [day(1, [can('12:00', 'Cola'), can('12:30', 'Cola', '20oz bottle'), can('13:00', 'Lemon Tea')])]
  const chips = recentDrinks(log, { date: TODAY, time: '12:00', exclude: { drink: 'cola', size: '12oz  Can' } })
  assert.deepEqual(chips.map(d => d.key), ['lemon tea|12oz can', 'cola|20oz bottle'], 'the bottle of it is another chip; the excluded one matches without case or spacing')
  // A quick-add with no name excludes nothing.
  assert.equal(recentDrinks(log, { date: TODAY, time: '12:00', exclude: { drink: '', size: '12oz can' } }).length, 3)
  assert.equal(recentDrinks(log, { date: TODAY, time: '12:00', exclude: null }).length, 3)
})

test('one drink is one chip whatever its spelling, shown in the spelling used most', () => {
  const log = [
    day(3, [can('12:00', 'lemon tea'), can('15:00', 'Lemon Tea')]),
    day(2, [can('12:00', 'Lemon Tea '), can('15:00', 'LEMON  TEA', '12OZ CAN')]),
    day(1, [can('12:00', 'Lemon Tea')])
  ]
  const [chip, ...rest] = recentDrinks(log, { date: TODAY, time: '12:00' })
  assert.equal(rest.length, 0)
  assert.deepEqual([chip.drink, chip.size, chip.count], ['Lemon Tea', '12oz can', 5])
  assert.equal(repeatDrinkKey(' Lemon  Tea', null), 'lemon tea|')
  // A tie between spellings goes to the one logged last.
  const tie = [day(2, [can('12:00', 'lemon tea')]), day(1, [can('12:00', 'Lemon Tea')])]
  assert.equal(recentDrinks(tie, { date: TODAY, time: '12:00' })[0].drink, 'Lemon Tea')
})

test('a nameless drink is no chip; a drink with no size is its own', () => {
  const log = [day(1, [{ time: '12:00' }, { time: '12:05', drink: '  ', size: '12oz can' }, { time: '12:10', drink: 'Cola' }, can('12:20', 'Cola')])]
  const chips = recentDrinks(log, { date: TODAY, time: '12:00' })
  assert.deepEqual(chips.map(d => [d.drink, d.size]), [['Cola', '12oz can'], ['Cola', null]])
  assert.deepEqual(recentDrinks([], { date: TODAY, time: '12:00' }), [])
  assert.deepEqual(recentDrinks([{ date: TODAY, sodas: null }, { date: TODAY }], { date: TODAY, time: '12:00' }), [])
})

test('only the window counts: nothing older, nothing dated after the day asked about', () => {
  const log = [
    day(RECENT_DRINK_DAYS + 1, [can('12:00', 'Old Soda')]),
    day(RECENT_DRINK_DAYS, [can('12:00', 'Edge Soda')]),
    day(0, [can('08:00', 'Today Soda')]),
    day(-1, [can('12:00', 'Tomorrow Soda')])
  ]
  assert.deepEqual(recentDrinks(log, { date: TODAY, time: '12:00' }).map(d => d.drink).sort(), ['Edge Soda', 'Today Soda'])
  assert.deepEqual(recentDrinks(log, { date: TODAY, time: '12:00', days: 3 }).map(d => d.drink), ['Today Soda'])
})

test('there are four chips at most, and the title says why each is there', () => {
  const log = [day(1, ['A', 'B', 'C', 'D', 'E', 'F'].map((name, i) => can(`1${i}:00`, `Drink ${name}`)))]
  assert.equal(recentDrinks(log, { date: TODAY, time: '12:00' }).length, RECENT_DRINK_CHIPS)
  assert.equal(recentDrinks(log, { date: TODAY, time: '12:00', limit: 2 }).length, 2)
  const [tea] = recentDrinks(fortnight(), { date: TODAY, time: '06:30' })
  assert.equal(recentDrinkTitle(tea), `Log Lemon Tea · 12oz can now — 5 in the last ${RECENT_DRINK_DAYS} days, 5 around this time`)
  assert.equal(recentDrinkTitle({ ...tea, size: null, near: 0 }), `Log Lemon Tea now — 5 in the last ${RECENT_DRINK_DAYS} days`)
})

// ── meals ────────────────────────────────────────────────────────────────────

test('a slot\'s chips are its own meals of the last three weeks, most often first', () => {
  const log = [
    day(9, [], { lunch: 'chicken rice bowl', dinner: 'pasta bake' }),
    day(8, [], { lunch: 'turkey sandwich', dinner: 'chicken rice bowl' }),
    day(6, [], { lunch: 'chicken rice bowl' }),
    day(5, [], { lunch: 'turkey sandwich' }),
    day(4, [], { lunch: 'chicken rice bowl' }),
    day(3, [], { lunch: 'noodle soup' }),
    day(2, [], { lunch: 'bean burrito' }),
    day(1, [], { lunch: 'bean burrito' })
  ]
  const lunch = slotFavorites(log, 'lunch', { date: TODAY })
  assert.deepEqual(lunch.map(f => [f.text, f.count]), [['chicken rice bowl', 3], ['bean burrito', 2], ['turkey sandwich', 2]], 'a tie on count goes to the one logged last')
  assert.equal(lunch[0].key, mealKey('chicken rice bowl'))
  assert.equal(lunch[0].last, shiftDays(TODAY, -4))
  assert.deepEqual(slotFavorites(log, 'dinner', { date: TODAY }), [], `a meal logged once is not a habit (the floor is ${FAVORITE_MEAL_MIN}); lunch's bowl does not count at dinner`)
  assert.deepEqual(slotFavorites(log, 'dinner', { date: TODAY, min: 1 }).map(f => f.text), ['chicken rice bowl', 'pasta bake'])
  assert.equal(slotFavorites(log, 'lunch', { date: TODAY, limit: 1 }).length, 1)
})

test('spellings of one meal are one chip, in the spelling used most in the window', () => {
  const log = [
    day(40, [], { breakfast: 'Egg & cheese sandwich' }),
    day(39, [], { breakfast: 'Egg & cheese sandwich' }),
    day(38, [], { breakfast: 'Egg & cheese sandwich' }),
    day(5, [], { breakfast: 'egg and cheese sandwich' }),
    day(3, [], { breakfast: 'egg and cheese sandwich' }),
    day(2, [], { breakfast: 'Egg, Cheese sandwich' })
  ]
  const [chip, ...rest] = slotFavorites(log, 'breakfast', { date: TODAY })
  assert.equal(rest.length, 0)
  assert.deepEqual([chip.text, chip.count], ['egg and cheese sandwich', 3], 'the older spelling is outside the window and has no say')
  // A quantity is another meal: "2 x" of it never rides on the single's chip.
  const two = [day(3, [], { lunch: 'cheeseburger' }), day(2, [], { lunch: '2 x cheeseburger' }), day(1, [], { lunch: '2 x cheeseburger' })]
  assert.deepEqual(slotFavorites(two, 'lunch', { date: TODAY }).map(f => f.text), ['2 x cheeseburger'])
})

test('the snack slots are read together, the slot\'s own loggings first, two chips', () => {
  const log = [
    day(6, [], { snack_am: 'protein shake', snack_eve: 'apple' }),
    day(5, [], { snack_eve: 'protein shake', snack_pm: 'trail mix' }),
    day(4, [], { snack_eve: 'apple', snack: 'trail mix' }),
    day(3, [], { snack_am: 'protein shake', snack_pm: 'trail mix' }),
    day(2, [], { snack_eve: 'apple', lunch: 'apple' })
  ]
  assert.deepEqual(slotFavorites(log, 'snack_eve', { date: TODAY }).map(f => [f.text, f.count, f.slotCount]), [['apple', 3, 3], ['protein shake', 3, 1]], 'lunch\'s apple is not a snack')
  assert.deepEqual(slotFavorites(log, 'snack_am', { date: TODAY }).map(f => f.text), ['protein shake', 'apple'], 'the shake is this slot\'s own; then the family\'s most logged, the later one on a tie')
  assert.deepEqual(slotFavorites(log, 'snack_pm', { date: TODAY }).map(f => f.text), ['trail mix', 'apple'], 'two chips: the shake, logged as often as the apple but longer ago, is the third')
  const all = favoritesBySlot(log, TODAY)
  assert.deepEqual(Object.keys(all), ['breakfast', 'snack', 'snack_am', 'lunch', 'snack_pm', 'dinner', 'snack_eve'])
  assert.deepEqual(all.lunch, [])
  assert.deepEqual(all.snack_eve.map(f => f.text), ['apple', 'protein shake'])
})

test('with a time of day, only that part of the day\'s snack row carries chips', () => {
  const log = [
    day(3, [], { snack_am: 'protein shake', lunch: 'chicken rice bowl' }),
    day(2, [], { snack_eve: 'protein shake', lunch: 'chicken rice bowl' }),
    day(1, [], { snack: 'protein shake' })
  ]
  assert.deepEqual(['00:00', '11:59', '12:00', '17:59', '18:00', '23:59', ''].map(snackSlotForTime), ['snack_am', 'snack_am', 'snack_pm', 'snack_pm', 'snack_eve', 'snack_eve', 'snack_pm'])
  const withChips = time => Object.entries(favoritesBySlot(log, TODAY, time)).filter(([, list]) => list.length).map(([slot]) => slot)
  assert.deepEqual(withChips('09:00'), ['snack_am', 'lunch'])
  assert.deepEqual(withChips('15:00'), ['lunch', 'snack_pm'])
  assert.deepEqual(withChips('21:00'), ['lunch', 'snack_eve'])
  assert.deepEqual(withChips(undefined), ['snack', 'snack_am', 'lunch', 'snack_pm', 'snack_eve'], 'no clock: every row, as slotFavorites answers')
})

test('only the window counts for meals too, and blank slots are nothing', () => {
  const log = [
    day(FAVORITE_MEAL_DAYS + 1, [], { dinner: 'pasta bake' }),
    day(FAVORITE_MEAL_DAYS, [], { dinner: 'pasta bake' }),
    day(1, [], { dinner: '  ', lunch: null }),
    day(0, [], { dinner: 'pasta bake' }),
    day(-1, [], { dinner: 'pasta bake' }),
    { date: shiftDays(TODAY, -2), food: null },
    { date: shiftDays(TODAY, -3) }
  ]
  const [chip] = slotFavorites(log, 'dinner', { date: TODAY })
  assert.deepEqual([chip.text, chip.count, chip.last], ['pasta bake', 2, TODAY], 'the edge day and today; not the day before the window nor tomorrow')
  assert.deepEqual(slotFavorites(log, 'dinner', { date: TODAY, days: 7 }), [])
  assert.deepEqual(slotFavorites([], 'breakfast', { date: TODAY }), [])
})
