import type { MarkerCaveat } from '#shared/utils/labNotes'

// Medications that change how a lab marker reads (shared/utils/labNotes.ts has the shape and the
// pure helpers). A flagged marker gets an asterisk and an "on <compound>" badge on its card, and
// each affected reading in the detail modal is starred — but only for draws taken while the
// compound was on the protocol, which the protocol's rows already date, so readings from before
// or after stay unflagged and comparable.
//
// This is general pharmacology, not anyone's record: which drug moves which marker, and how to
// read a value taken on it. Whether a compound is on the protocol at all is the database's to
// say. What IS personal — a note on one reading of one draw, a dated event, a goal — lives in
// the database (reading_notes, protocol_events, protocol_goals; migration 0026), entered on
// /tools/context, and never in this repository, which is public (audit #44 item 58).
//
// The client receives this table through /api/labs/notes (signed-in roles; not the demo).

// Isotretinoin moves the lipid panel and the liver enzymes, so each of those cards says when a
// reading was taken on it. One note per marker; the compound list is shared.
const ISOTRETINOIN = ['Isotretinoin']
const ISOTRETINOIN_LIPID_NOTE = 'Starred readings were taken while on isotretinoin, which raises triglycerides (in roughly a quarter to half of patients) and LDL and lowers HDL, mostly inside the first 4–8 weeks of a course and reversibly after it ends. Read an on-treatment lipid against the pre-course baseline as a drug effect first, not as diet or as the anabolic question — and do not treat it as the baseline that gates an oral anabolic.'
const ISOTRETINOIN_LIVER_NOTE = 'Starred readings were taken while on isotretinoin, which raises ALT and AST mildly in a minority of patients, dose-dependently and reversibly. A rise during the course is expected drug effect to monitor rather than new liver injury to investigate, unless it climbs past about three times the upper limit; and it is not a clean liver baseline for an oral anabolic.'

export const MARKER_CAVEATS: Record<string, MarkerCaveat> = {
  psa: {
    compounds: ['Finasteride', 'Dutasteride'],
    note: 'Starred readings were taken while on a 5-alpha-reductase inhibitor. Finasteride and dutasteride roughly halve PSA once 6–12 months in (less during the first months), so double an on-treatment value before comparing it with the untreated range or with earlier readings — and treat any rise from the on-treatment low as meaningful even while the number stays small.'
  },
  // DHT is what a 5-ARI is for (item 65): a low reading on it is the drug, not a deficiency.
  dht: {
    compounds: ['Finasteride', 'Dutasteride'],
    note: 'Starred readings were taken while on a 5-alpha-reductase inhibitor. Finasteride lowers DHT by about two thirds and dutasteride by over 90 %, so a reading under the range on either is the intended effect — compare it with other on-treatment readings, and read a rise toward the pre-treatment level as the drug wearing off or a missed stretch, not as recovery.'
  },
  // Growth hormone speeds the T4 → T3 conversion (item 65): on HGH free T3 drifts up and free T4
  // down with TSH unchanged — an expected pattern, not a thyroid problem.
  t4_free: { compounds: ['HGH', 'Somatropin'], note: 'Starred readings were taken while on growth hormone, which speeds the conversion of T4 to T3 in the tissues: free T4 drifts down and free T3 up while TSH stays put. That pattern on HGH is the drug, not a failing thyroid — compare on-treatment readings with each other, and only read a low free T4 as thyroid trouble if TSH is rising with it.' },
  t3_free: { compounds: ['HGH', 'Somatropin'], note: 'Starred readings were taken while on growth hormone, which speeds the conversion of T4 to T3: free T3 sits high-normal or above while TSH stays put. That is the expected pattern on HGH rather than hyperthyroidism — read it with free T4 and TSH, and compare on-treatment readings with each other.' },
  triglycerides: { compounds: ISOTRETINOIN, note: ISOTRETINOIN_LIPID_NOTE },
  ldl: { compounds: ISOTRETINOIN, note: ISOTRETINOIN_LIPID_NOTE },
  hdl: { compounds: ISOTRETINOIN, note: ISOTRETINOIN_LIPID_NOTE },
  cholesterol: { compounds: ISOTRETINOIN, note: ISOTRETINOIN_LIPID_NOTE },
  non_hdl: { compounds: ISOTRETINOIN, note: ISOTRETINOIN_LIPID_NOTE },
  // The two derived lipid figures are built from those same readings (Trig/HDL from triglycerides
  // and HDL, remnant from total, HDL and LDL), so a goal on one is as confounded as its inputs
  // (audit #44 item 22: a goal on a derived marker is now judged in the prompts too).
  trig_hdl_ratio: { compounds: ISOTRETINOIN, note: ISOTRETINOIN_LIPID_NOTE },
  remnant_cholesterol: { compounds: ISOTRETINOIN, note: ISOTRETINOIN_LIPID_NOTE },
  alt: { compounds: ISOTRETINOIN, note: ISOTRETINOIN_LIVER_NOTE },
  ast: { compounds: ISOTRETINOIN, note: ISOTRETINOIN_LIVER_NOTE }
}
