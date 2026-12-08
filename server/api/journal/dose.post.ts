import { zDoseTap } from '#shared/utils/schemas'
import { localTimeNow, localToday } from '#shared/utils/time'

// One tap on the dose log (audit #44 item 72): the home page's DUE chips. With no compound it
// logs everything the schedule has due now; with one, a single dose of it. What that means, the
// amounts and the guard against a doubled tap are in shared/utils/dueDoses.ts and
// server/utils/doseLog.ts — the same routine `POST /api/quick/dose` runs by token. Appends to
// the day's `peptides` and touches nothing else on the row, like the soda and water taps.
export default defineEventHandler(async (event) => {
  requireWriteAccess(event)
  const body = await readValidatedJson(event, zDoseTap)
  // The page sends both; the fallbacks are in the home timezone (a Worker's clock is UTC).
  const result = await logDoseTap(event, {
    date: body.date ?? localToday(),
    time: body.time ?? localTimeNow(),
    compound: body.compound,
    source: 'one tap'
  })
  return { ok: true, ...result }
})
