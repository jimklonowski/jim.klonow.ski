import { zQuickStatusQuery } from '#shared/utils/schemas'
import { localTimeNow, localToday } from '#shared/utils/time'

// The day in one line (audit #44 item 73): `GET /api/quick/status` with the quick-log token, for
// an iOS time-of-day automation — "Get Contents of URL", then show `message` as a notification:
// "Due: T 75 mg, HGH 2.5 IU · water 36/100 oz · protein 60/150 g · draw in 3 days". It stands in
// for web push: the phone asks when it wants to, and nothing has to be delivered to it. `due` is
// what is due now (empty = nothing to remind about), so a Shortcut can stay quiet when it is.
// Reads only (server/utils/quickStatus.ts); never cached — it is the day as it stands.
export default defineEventHandler(async (event) => {
  await requireQuickToken(event)
  const query = validatedQuery(event, zQuickStatusQuery)
  setHeader(event, 'cache-control', 'no-store')
  return { ok: true, ...(await loadQuickStatus(event, { date: query.date ?? localToday(), time: query.time ?? localTimeNow() })) }
})
