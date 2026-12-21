import { isReadHealthMetric, type IgnoredMetric, type IgnoredMetricRow } from '#shared/utils/healthExport'

// The Health Auto Export metrics nothing reads (audit #44 item 89, migration 0028): each delivery
// upserts the names shared/utils/healthExport.ts left in `ignored`, and /tools/import lists them.

/** Names per statement: six binds each, under D1's hundred per statement. */
const NAMES_PER_STATEMENT = 15

const UPSERT_HEAD = 'INSERT INTO ignored_health_metrics (name, units, first_seen, last_seen, points, latest_date) VALUES '
const UPSERT_TAIL = ` ON CONFLICT(name) DO UPDATE SET
  units = COALESCE(excluded.units, ignored_health_metrics.units),
  last_seen = excluded.last_seen,
  deliveries = ignored_health_metrics.deliveries + 1,
  points = ignored_health_metrics.points + excluded.points,
  latest_date = MAX(COALESCE(ignored_health_metrics.latest_date, ''), excluded.latest_date)`

/** One delivery's ignored metrics as upserts, a few names a statement; none when it had none. */
export function ignoredMetricStatements(db: D1Database, ignored: Record<string, IgnoredMetric>, now: string): D1PreparedStatement[] {
  const rows = Object.entries(ignored)
  const out: D1PreparedStatement[] = []
  for (let i = 0; i < rows.length; i += NAMES_PER_STATEMENT) {
    const chunk = rows.slice(i, i + NAMES_PER_STATEMENT)
    const values = chunk.map((_, j) => `(${[1, 2, 3, 4, 5, 6].map(k => `?${j * 6 + k}`).join(', ')})`).join(', ')
    out.push(db.prepare(UPSERT_HEAD + values + UPSERT_TAIL).bind(...chunk.flatMap(([name, m]) => [name, m.units, now, now, m.points, m.latest])))
  }
  return out
}

/** Every name on file that the parser still does not read, the most recently sent first. */
export async function loadIgnoredMetrics(db: D1Database): Promise<IgnoredMetricRow[]> {
  const { results } = await db.prepare('SELECT name, units, first_seen, last_seen, deliveries, points, latest_date FROM ignored_health_metrics ORDER BY last_seen DESC, name ASC').all<IgnoredMetricRow>()
  return (results ?? []).filter(r => !isReadHealthMetric(r.name))
}
