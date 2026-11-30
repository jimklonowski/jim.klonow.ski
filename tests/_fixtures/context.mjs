// Made-up hand-written context for the tests: dated events, a goal statement and reading notes
// in the shapes the app reads (shared/utils/protocolEvents.ts, shared/utils/labNotes.ts). The
// real ones are rows in the owner's database (migration 0026) and are in no file of this
// repository (audit #44 item 58), so the tests that used to read the owner's own entries read
// these instead. The prose is invented; the shapes are every shape there is:
//   - an event with a span and a chart label, one with a short relevance window and no label,
//     one with a long window;
//   - a single goal statement;
//   - a censored reading note, and a pair of provenance notes on two markers of the same draws.

export const EVENTS = [
  {
    from: '2026-09-05',
    to: '2026-09-07',
    label: 'Long-weekend travel',
    note: 'Long-weekend travel, Sat 2026-09-05 through Mon 2026-09-07. The trip, not a protocol change, disrupted dosing: two daily doses were missed and one injection went in late. Read the gap as travel, never as a stop or a taper.'
  },
  {
    from: '2026-09-09',
    relevanceDays: 3,
    note: 'Bloodwork was drawn 2026-09-09 in the morning. The morning orals were held until after the draw, so none of them were on board in the sample.'
  },
  {
    from: '2026-09-18',
    to: '2026-09-27',
    relevanceDays: 30,
    note: 'Deliberate short iron-loading protocol, 2026-09-18 through about 2026-09-27, replacing the standing iron supplement for the duration. Any iron marker measured during it or within a week after reflects an acute load, not a steady-state store.'
  }
]

export const GOALS = [
  {
    from: '2026-10-23',
    note: 'Bring estradiol down a little and see hematocrit fall; the next decision waits until hematocrit is seen falling, not merely holding. Read each new draw against these goals.'
  }
]

export const READING_NOTES = {
  testosterone_total: [
    { date: '2026-09-09', censored: true, note: 'Run by an immunoassay that reports only as high as its ceiling, and it came back at exactly that: read it as "at least", a bound and not a measurement.' }
  ],
  estradiol: [
    { date: '2026-08-15', note: 'Standard immunoassay. The same sample was also run by LC/MS/MS, which is its own series; the two are never compared.' },
    { date: '2026-10-17', note: 'Standard immunoassay again; the LC/MS/MS reading of the same sample is the series to act on.' }
  ],
  estradiol_sensitive: [
    { date: '2026-08-15', note: 'Ultrasensitive LC/MS/MS, a same-day add-on. Compare it only with other ultrasensitive readings.' },
    { date: '2026-10-17', note: 'Ultrasensitive LC/MS/MS, a same-day add-on, to be set only against the earlier ultrasensitive reading.' }
  ]
}

/** The reading notes as reading_notes rows, for a database fake to answer with. */
export const READING_NOTE_ROWS = Object.entries(READING_NOTES).flatMap(([marker, notes]) =>
  notes.map((n, i) => ({ id: `${marker}${i}`.length + i, marker, date: n.date, censored: n.censored ? 1 : 0, note: n.note, created_at: 'x' })))
