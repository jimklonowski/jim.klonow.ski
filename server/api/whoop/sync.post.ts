import { diffDays } from '#shared/utils/dates'
import { zDateRange } from '#shared/utils/schemas'
import { localToday } from '#shared/utils/time'
import { WHOOP_BACKFILL_MAX_DAYS } from '#shared/utils/whoopRecords'

export default defineEventHandler(async (event) => {
  requireOwner(event)

  // ?from=YYYY-MM-DD (and optionally &to=) re-reads that window instead of "since the last sync":
  // a backfill, for when the sync learns to keep a field Whoop has carried all along (migration
  // 0027). One window is bounded, because every date and every workout in it is a D1 statement;
  // a longer history is read a window at a time.
  const { from, to } = validatedQuery(event, zDateRange)
  let payload: { from?: string, to?: string } = {}
  if (from) {
    const until = to ?? localToday()
    if (diffDays(from, until) >= WHOOP_BACKFILL_MAX_DAYS) {
      throw createError({ statusCode: 400, message: `A backfill reads at most ${WHOOP_BACKFILL_MAX_DAYS} days at a time — give a to= within that of from=.` })
    }
    payload = { from, to: until }
  }
  else if (to) {
    throw createError({ statusCode: 400, message: 'to= needs a from=' })
  }

  // A cron-fired scheduled() invocation hands the task its own { cloudflare } context automatically;
  // calling runTask manually from a request handler must forward this event's context explicitly
  // so the task's event.context.cloudflare.env (D1 binding) is populated the same way.
  return runTask('whoop:sync', { payload, context: { cloudflare: event.context.cloudflare } })
})
