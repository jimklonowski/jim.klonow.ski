// The DEXA rescan clock (shared/utils/rescan.ts) — audit #44 item 68: the owner's interval as a
// profile setting, and the day the next scan is due from the last one on file.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PROFILE_FIELDS, profileFieldsFor } from '../shared/utils/profile.ts'
import { RESCAN_KEY, parseRescanWeeks, rescanDue, rescanText } from '../shared/utils/rescan.ts'

const fmt = d => `<${d}>`

test('the stored interval: whole weeks inside the bounds, anything else is no clock', () => {
  assert.equal(parseRescanWeeks('13'), 13)
  assert.equal(parseRescanWeeks(12), 12)
  assert.equal(parseRescanWeeks('12.4'), 12, 'rounded to whole weeks')
  for (const bad of [null, undefined, '', '0', '1', '105', 'soon', '-13', Number.NaN]) assert.equal(parseRescanWeeks(bad), null, String(bad))
})

test('the next scan: the last one plus the interval, counted from today', () => {
  assert.deepEqual(rescanDue('2026-09-14', 13, '2026-12-03'), { last: '2026-09-14', weeks: 13, due: '2026-12-14', inDays: 11 })
  assert.equal(rescanDue('2026-09-14', 13, '2026-12-14').inDays, 0)
  assert.equal(rescanDue('2026-09-14', 13, '2026-12-20').inDays, -6)
  // No scan on file, or no interval set: no clock.
  assert.equal(rescanDue(null, 13, '2026-12-03'), null)
  assert.equal(rescanDue('2026-09-14', null, '2026-12-03'), null)
})

test('the clock in words', () => {
  assert.equal(rescanText(rescanDue('2026-09-14', 13, '2026-12-03'), fmt), 'next scan due <2026-12-14> (in 11 d) · every 13 wk')
  assert.equal(rescanText(rescanDue('2026-09-14', 13, '2026-12-14'), fmt), 'next scan due today · every 13 wk')
  assert.equal(rescanText(rescanDue('2026-09-14', 13, '2026-12-20'), fmt), 'next scan 6 d overdue (due <2026-12-14>) · every 13 wk')
})

test('the interval is a setting every role reads, a number of weeks the server holds to the bounds', () => {
  const field = PROFILE_FIELDS.find(f => f.key === RESCAN_KEY)
  assert.deepEqual([field.kind, field.min, field.max, field.setting, field.tracker], ['number', 2, 104, true, undefined])
  for (const role of ['owner', 'friend', 'demo', 'doctor', null]) assert.ok(profileFieldsFor(role).some(f => f.key === RESCAN_KEY), String(role))
})
