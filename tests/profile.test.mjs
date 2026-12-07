// Profile facts by role (shared/utils/profile.ts), audit #42 item 18: the doctor's curated view
// gets clinical facts only, never the owner's tracker settings.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PROFILE_FIELDS, profileFieldsFor, profileNumber } from '../shared/utils/profile.ts'

// The water and food trackers' settings, and the training phase read against the food log (item 71).
const TRACKER_KEYS = ['water_goal_oz', 'cup_oz', 'protein_target_g', 'protein_per_lb_lean', 'phase', 'target_rate_lb_wk', 'phase_since']

test('the doctor sees clinical facts only; every tracker setting is withheld', () => {
  const keys = profileFieldsFor('doctor').map(f => f.key)
  assert.ok(keys.includes('blood_type'))
  for (const k of TRACKER_KEYS) assert.ok(!keys.includes(k), `${k} withheld from the doctor`)
  assert.ok(profileFieldsFor('doctor').every(f => !f.tracker))
})

test('owner, friend and demo see every field, in the declared order', () => {
  for (const role of ['owner', 'friend', 'demo']) {
    assert.deepEqual(profileFieldsFor(role).map(f => f.key), PROFILE_FIELDS.map(f => f.key), role)
  }
})

test('the tracker settings are exactly the water, food and phase ones', () => {
  assert.deepEqual(PROFILE_FIELDS.filter(f => f.tracker).map(f => f.key), TRACKER_KEYS)
})

// Audit #44 item 65: which markers run no retest clock. Every role reads it — the doctor's
// report must list the same retests the owner's does — and it is not a fact for the card.
test('the untracked-markers setting reaches every role, and is a list of marker keys', () => {
  assert.deepEqual(PROFILE_FIELDS.filter(f => f.setting).map(f => f.key), ['retest_untracked', 'dexa_rescan_weeks'])
  for (const role of ['owner', 'friend', 'demo', 'doctor', null]) assert.ok(profileFieldsFor(role).some(f => f.key === 'retest_untracked'), String(role))
  // A list of marker keys and nothing else (the server holds a saved value to the pattern).
  const field = PROFILE_FIELDS.find(f => f.key === 'retest_untracked')
  assert.ok(!field.tracker)
  for (const ok of ['igf1', 'igf1,vitamin_d', 'estradiol,estradiol_sensitive']) assert.match(ok, field.pattern)
  for (const bad of ['IGF-1', 'igf1, vitamin_d', 'igf1,', ',igf1', 'igf1;drop']) assert.doesNotMatch(bad, field.pattern)
})

test('no role (signed out) reads like the doctor: nothing beyond clinical facts', () => {
  assert.deepEqual(profileFieldsFor(null).map(f => f.key), profileFieldsFor('doctor').map(f => f.key))
})

test('profileNumber: a stored string becomes a positive number, anything else the fallback', () => {
  assert.equal(profileNumber({ cup_oz: '12' }, 'cup_oz', 16), 12)
  assert.equal(profileNumber({ cup_oz: '' }, 'cup_oz', 16), 16)
  assert.equal(profileNumber({ cup_oz: 'abc' }, 'cup_oz', 16), 16)
  assert.equal(profileNumber({ cup_oz: '0' }, 'cup_oz', 16), 16)
  assert.equal(profileNumber(null, 'cup_oz', 16), 16)
})
