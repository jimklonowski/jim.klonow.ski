// The record a photo page's default steers away from, and a compound's own frames
// (shared/utils/photoRecord.ts) — audit #44 item 69. Made-up dates throughout.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { STALE_PHOTO_DAYS } from '../shared/utils/accutane.ts'
import {
  COMPOUND_PHOTO_REGIONS, compoundPhotoRegions, photoPairs, photoSetRecency, photoSetRecencyText, photoSetRecencyWarns, sidelinedPhotoSets
} from '../shared/utils/photoRecord.ts'
import { PHOTO_SETS, photoSetsOf } from '../shared/utils/photoSets.ts'

const TODAY = '2026-12-04'
let nextId = 1
const shot = (date, category) => ({ id: nextId++, date, category })
const fmt = d => `<${d}>`

test('only a set a running cycle owns sidelines anything, and what it sidelines is the standing set', () => {
  assert.deepEqual(sidelinedPhotoSets('acne'), ['physique'])
  assert.deepEqual(sidelinedPhotoSets('physique'), [], 'the default is the standing set: nothing is steered away from')
  // The rule is the sets' own data: a standing set is one no compound owns.
  assert.deepEqual(PHOTO_SETS.filter(s => s.compounds.length === 0).map(s => s.key), ['physique'])
})

test('a set shot inside the window reads plainly; past it, the line is due', () => {
  const recent = [shot('2026-12-01', 'chest'), shot('2026-12-01', 'hairline'), shot('2026-12-01', 'crown'), shot('2026-11-07', 'acne_chest')]
  const r = photoSetRecency('physique', recent, TODAY)
  assert.deepEqual([r.set, r.label, r.lastSession, r.daysSince, r.stale, r.lagging], ['physique', 'Physique', '2026-12-01', 3, false, []])
  assert.equal(photoSetRecencyWarns(r), false)
  assert.equal(photoSetRecencyText(r, fmt), 'Physique set: last shot <2026-12-01> · 3 d ago')
  // The window is the course page's own, to the day.
  const edge = d => photoSetRecency('physique', [shot(d, 'chest')], TODAY)
  assert.equal(STALE_PHOTO_DAYS, 14)
  assert.equal(edge('2026-11-20').stale, false, '14 days: still inside')
  const old = edge('2026-11-19')
  assert.equal(old.stale, true)
  assert.equal(photoSetRecencyText(old, fmt), 'Physique set: last shot <2026-11-19> · 15 d ago · due')
  assert.equal(photoSetRecencyText(edge(TODAY), fmt), `Physique set: last shot <${TODAY}> · today`)
  // Only the set's own buckets count: an acne chest close-up is another record.
  const none = photoSetRecency('physique', [shot('2026-12-03', 'acne_chest'), shot('2026-12-03', 'face_left')], TODAY)
  assert.deepEqual([none.lastSession, none.stale, photoSetRecencyWarns(none)], [null, true, true])
  assert.equal(photoSetRecencyText(none, fmt), 'Physique set: never shot')
})

test('a region the last session skipped is named once it is past the window itself; one never shot is not', () => {
  // Chest and arms three days ago; the hairline six weeks ago, the crown eight days ago, the face never.
  const photos = [shot('2026-12-01', 'chest'), shot('2026-12-01', 'left_bicep'), shot('2026-12-01', 'right_bicep'), shot('2026-10-23', 'hairline'), shot('2026-11-26', 'crown')]
  const r = photoSetRecency('physique', photos, TODAY)
  assert.equal(r.stale, false)
  assert.deepEqual(r.lagging, [{ category: 'hairline', daysAgo: 42 }])
  assert.equal(photoSetRecencyWarns(r), true)
  assert.equal(photoSetRecencyText(r, fmt), 'Physique set: last shot <2026-12-01> · 3 d ago · hairline 42 d ago')
  // The whole set stale and every region shot that day: nothing lags behind it.
  const all = photoSetRecency('physique', [shot('2026-10-01', 'chest'), shot('2026-10-01', 'hairline')], TODAY)
  assert.deepEqual([all.stale, all.lagging], [true, []])
  // Stale, and one region older still.
  const both = photoSetRecency('physique', [shot('2026-10-01', 'chest'), shot('2026-08-01', 'crown')], TODAY)
  assert.equal(photoSetRecencyText(both, fmt), 'Physique set: last shot <2026-10-01> · 64 d ago · due · crown 125 d ago')
})

test('the compounds with a photo record of their own: the hair medications, on the hair buckets', () => {
  assert.deepEqual(compoundPhotoRegions('Finasteride')?.categories, ['hairline', 'crown'])
  assert.equal(compoundPhotoRegions('Dutasteride')?.label, 'HAIRLINE · CROWN')
  assert.equal(compoundPhotoRegions('Testosterone Cypionate'), null)
  assert.equal(compoundPhotoRegions('finasteride'), null, 'the protocol\'s own spelling, like every other compound lookup')
  // Every region named is a real bucket, in one set.
  for (const r of COMPOUND_PHOTO_REGIONS) for (const c of r.categories) assert.equal(photoSetsOf(c).length, 1, c)
})

test('a compound\'s frames: the last one on or before its start beside the newest; the earliest on file when none is that old', () => {
  const photos = [
    shot('2026-02-03', 'hairline'), shot('2026-03-10', 'hairline'), shot('2026-06-01', 'hairline'), shot('2026-12-01', 'hairline'),
    shot('2026-07-27', 'crown'), shot('2026-12-01', 'crown'),
    shot('2026-12-01', 'chest')
  ]
  const [hair, crown] = photoPairs(photos, ['hairline', 'crown'], '2026-03-15')
  // A frame predates the start: the latest such one is the baseline, not the first ever taken.
  assert.deepEqual([hair.before.date, hair.latest.date, hair.count, hair.daysApart, hair.baseline], ['2026-03-10', '2026-12-01', 4, 266, true])
  // None does: the earliest stands in, and says so.
  assert.deepEqual([crown.before.date, crown.latest.date, crown.count, crown.daysApart, crown.baseline], ['2026-07-27', '2026-12-01', 2, 127, false])
  // A frame on the start day itself is a baseline.
  assert.equal(photoPairs(photos, ['hairline'], '2026-03-10')[0].before.date, '2026-03-10')
  // No start on file: the library's span.
  const [open] = photoPairs(photos, ['hairline'], null)
  assert.deepEqual([open.before.date, open.baseline], ['2026-02-03', false])
  // One frame is no pair; none is nothing.
  const [one, zero] = photoPairs([shot('2026-12-01', 'hairline')], ['hairline', 'crown'], '2026-01-01')
  assert.deepEqual([one.before, one.latest.date, one.count, one.daysApart, one.baseline], [null, '2026-12-01', 1, null, false])
  assert.deepEqual([zero.before, zero.latest, zero.count], [null, null, 0])
  // Started after every photo: the newest is both, so there is no pair to show.
  const [after] = photoPairs([shot('2026-02-03', 'hairline')], ['hairline'], '2026-12-01')
  assert.equal(after.before, null)
  // Two frames the same day: the later id is the latest.
  const [same] = photoPairs([{ id: 901, date: '2026-12-01', category: 'crown' }, { id: 900, date: '2026-12-01', category: 'crown' }], ['crown'], null)
  assert.deepEqual([same.before.id, same.latest.id, same.daysApart], [900, 901, 0])
})
