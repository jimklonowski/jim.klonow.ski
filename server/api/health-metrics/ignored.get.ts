// The Health Auto Export metrics the webhook receives and does not read (audit #44 item 89), for
// /tools/import. Owner only, like the page: it names what the owner's phone sends.
export default defineEventHandler(async (event) => {
  requireOwner(event)
  return loadIgnoredMetrics(getRealDb(event))
})
