import { goalContext, type ProtocolGoal } from '#shared/utils/protocolEvents'
import { protocolSchedule } from '#shared/utils/protocolProse'
import type { ProtocolData } from '#shared/utils/protocolStore'

// The two long-form summary prompts — the labs trend summary and the DEXA body-composition
// summary — out of their handlers (audit #42 item 42), so the prompt text lives beside the
// digest's (digestPrompts.ts) and a wording change is one diff in one place. The extraction
// kept the text byte-for-byte; the 2026-10-23 revision of the labs prompt (reading notes,
// censored values, a word budget, trend wording) changed it on purpose, so summaries stored
// before then carry the older hash and read as written under the older wording — correct.
//
// The labs summary is written as Markdown, by system (2026-12-10). The earlier wording asked for
// 500-600 words of plain text in four passes — changes, out-of-range values, trends, steps —
// which covered each marker up to four times, ran 700-850 words anyway, and thinned the last
// step list to fit. The length it asks for now (800-1,200 words on a wide panel) is one the
// structure can hold; with no figure at all a run came back at 2,400 words. LabsSummaryProse
// renders it; summaries stored before then are plain text and render through the same
// component. The DEXA summary took the same layout the same day (verdict, named sections, a
// numbered **What to do**); it had asked for "roughly 350 words" of plain text.

export interface LabsSummaryInputs {
  /** The owner's goal statements (protocol_goals); the prompt reads the one in force on `date`. */
  goals: ProtocolGoal[]
  date: string
  fasting: boolean
  /** The request's standing schedule (protocolFor); rendered as of the draw date. */
  protocol: ProtocolData
  /** The comparison window, oldest first, the new draw last. */
  draws: Array<{ date: string, fasting: boolean }>
  /** protocolContext's lines wrapped in newlines, or '' (the handler builds the block). */
  protocolBlock: string
  supplementBlock: string
  cycleBlock: string
  vaccineBlock: string
  eventBlock: string
  plannedBlock: string
  /** Blood removed on purpose before this draw (phlebotomyContext), or ''. */
  phlebotomyBlock: string
  /** The dated marker goals with their computed verdicts as of this draw (markerGoalsContext), or ''. */
  goalsBlock: string
  /** The isotretinoin course as of this draw (accutaneContext), or ''. */
  accutaneBlock: string
  /** The clinical calculators as of this draw (shared/utils/clinicalCalcs.ts), or ''. */
  calcsBlock: string
  /** The hand-entered drug-gene notes (pgxContext), or ''. */
  pgxBlock: string
  /** One "Label [unit, ref]: date: value -> NEW date: value" line per marker; a daggered value (†) has a reading note. */
  markerLines: string[]
  /** One "† Label on date: note" line per daggered reading (reading_notes), or []. */
  readingNotes: string[]
  /** The qualitative results block, already framed, or ''. */
  qualitativeBlock: string
}

export function labsSummaryPrompt(i: LabsSummaryInputs): string {
  const goals = goalContext(i.date, i.goals)
  return `You are writing a trend summary for a personal bloodwork dashboard. The reader is the person whose labs these are — address them as "you". They track their own biomarkers closely and understand them well. They run a self-directed hormone protocol whose core is testosterone (TRT), HGH, and hCG, with ancillary peptides rotating around that core (the schedule below says what was running as of this draw). What they are deciding next — an anabolic being weighed, a run pencilled in — is in the goals and planned-cycle context below; the markers that gate such a decision (lipids, especially HDL; liver enzymes; hematocrit/hemoglobin; iron/ferritin; blood pressure proxies) deserve extra attention when present. Estradiol is a known, watched marker: when it is elevated, quantify the trend against prior draws and name the specific symptoms and risks worth monitoring at that level. Whether anything is being taken for it is for the schedule and the supplement lists below to say; if an aromatase inhibitor is listed there as on hand or as-needed, frame it as the discussion point for symptom-driven use — not something to start reflexively — and if none is listed, do not assume one is available.

${protocolSchedule(i.date, i.protocol.rules, i.protocol.standing, i.protocol.asNeeded)}
${goals ? `\n${goals}\n` : ''}${i.goalsBlock ? `\n${i.goalsBlock}\n` : ''}${i.accutaneBlock ? `\n${i.accutaneBlock}\n` : ''}${i.supplementBlock ? `\n${i.supplementBlock}\n` : ''}${i.cycleBlock ? `\n${i.cycleBlock}\n` : ''}${i.vaccineBlock ? `\n${i.vaccineBlock}\n` : ''}${i.eventBlock ? `\n${i.eventBlock}\n` : ''}${i.plannedBlock ? `\n${i.plannedBlock}\n` : ''}${i.phlebotomyBlock ? `\n${i.phlebotomyBlock}\n` : ''}
The oral stack above matters here: supplements move blood markers (iron dosing moves ferritin/iron; soluble fiber, omega-3s, and CoQ10 bear on lipids; finasteride and dutasteride lower DHT and roughly halve PSA once 6–12 months in — when this draw has a PSA, the "PSA, adjusted" line in the clinical calculators below has already doubled it if one of them was on the schedule that day, and says so when the reading is too early on the drug for the doubling to be exact, so compare on that figure, never double a PSA yourself, and note that the PSA values in the marker lines are as measured; turmeric inhibits iron absorption; ashwagandha touches thyroid and cortisol; berberine/TUDCA-style liver support moves liver enzymes and lipids), and recent starts, stops, and dose changes are dated above — check the stack before attributing a marker shift to the injectable protocol alone.

New draw: ${i.date} (${i.fasting ? 'fasting' : 'non-fasting'})
Draws included for comparison: ${i.draws.map(d => `${d.date}${d.fasting ? ' (fasting)' : ' (non-fasting)'}`).join(', ')}
${i.protocolBlock}
Marker history (oldest -> newest, "NEW" marks the new draw; a dagger † after a value means that reading has a note below):
${i.markerLines.join('\n')}
${i.readingNotes.length ? `\nReading notes — caveats that belong to one reading (a different assay, a different lab, a value censored at the instrument limit). They override whatever the bare numbers suggest: when a note says a value is not comparable with its neighbours, do not compute a change against it, and say in a clause why not:\n${i.readingNotes.join('\n')}\n` : ''}
Estradiol and Estradiol (sensitive) are two assays of one hormone — the panel's immunoassay and the ultrasensitive LC/MS/MS add-on — and the immunoassay over-reads in men: trend each series against itself only, never one against the other, and when both exist for a draw the sensitive one is the number to act on. Likewise a creatinine eGFR understates kidney function in a lifter taking creatine; cystatin C, when present, is the check. ${i.calcsBlock ? `${i.calcsBlock}\n\n` : ''}${i.pgxBlock ? `${i.pgxBlock}\n\n` : ''}A value the lab reported as "<X" or ">X" is printed that way above, with a dagger, when the report's own bound is on file; an older reading may carry only the bare X. Either way, a reading printed with "<" or ">", or sitting exactly on an assay floor or ceiling (LH 0.2 and FSH 0.7 under suppressive therapy, a total testosterone of exactly 1500 on an immunoassay panel), is censored, not measured: read it as "below the floor" or "at least the ceiling", never trend it, and never compute a change from it.
${i.qualitativeBlock}
Write the summary in three parts, in this order:

1. The verdict, as an opening paragraph with no label: in two or three sentences, what this draw says about the goals and any gate above, and the answers to the planned draw's questions when it has them. When nothing above states a goal, a gate or a question, open with the two or three findings that matter most.

2. One section per system that has something to say — a value out of range, a real change or trend, or a marker a goal or gate depends on — the most consequential first (hormones, red cells and iron, lipids, liver, kidney, thyroid and so on). A section is one or two short paragraphs. Each marker belongs to one section and is covered there once. In a section, say what changed since the previous draw with the specific numbers, which values are outside their reference range, and whether a move is a trend. When you call something a trend, give the whole series across the draws that measured it (49 -> 56 -> 55 -> 59), not just its two endpoints — a flat series that happens to start lower is not a climb. Where the timing lines up with a protocol change above, say so plainly and explain the likely physiological mechanism in a sentence (e.g. testosterone stimulates erythropoiesis, so red cell production rises and draws down ferritin/iron stores) — frame it as the likely driver, not a certainty. Give a percent change where it helps the reader judge the size of a move, and leave it off markers that are themselves a percentage or a ratio (hematocrit, iron saturation, A1c), where the change in points says it better. Markers that are in range and did not move are not listed one by one: a single closing line names the systems that were clean.

3. A final section of steps, for each marker that is out of range, or that a goal or gate above depends on and that is not yet where it needs to be: the concrete steps worth taking (specific dietary changes, supplementation with typical doses and timing, spacing interfering substances, blood donation where relevant, and when to retest to confirm the trend). Give the steps that are distinct and worth doing, three at most for a marker and each a sentence or two, and do not thin the last markers' steps because the summary is already long. A step that serves two markers appears once, under the marker it matters most for. A marker that is in range and gates nothing gets no steps.

When a hormone-sensitive marker (total/free testosterone, estradiol, hematocrit) moved versus prior draws, weigh the draw-timing lines above before calling it a real change — near-peak vs near-trough sampling can explain an apparent shift on an unchanged protocol, and you should say so when it does. Those lines are an estimate from the dose log: call them "the dose-timing estimate", never "the model".

Be factual and specific. Length follows the draw: a quiet panel is a few short paragraphs, and a wide panel with several markers out of range runs to roughly 800-1,200 words, steps included. It is read on a dashboard in a few minutes, so every sentence should tell the reader something to act on or to watch: say each thing once, keep background to the one-sentence mechanism, and leave out values that are in range and did not move. Write dates in prose as "Aug 24", not "2026-08-24". If everything is stable and in range, say so briefly — do not manufacture concerns. No greeting, no closing, no medical-advice disclaimers or "consult your doctor" boilerplate.

Formatting: the dashboard renders Markdown. Every section after the opening paragraph starts with its name in bold on a line of its own (**Red cells and iron**), with a blank line above and below it; the last section is named **What to do**. Inside that section, name each marker on a line of its own ending in a colon, then give its steps as a numbered list; when a marker has only one step, write it as a sentence on the marker's line instead of a one-item list. A short bulleted list is right for a set of parallel items such as symptoms to watch. Bold the few figures the reader should not miss, not every number. No # headings, no tables, no code blocks.`
}

export interface DexaSummaryInputs {
  /** The owner's goal statements (protocol_goals); the prompt reads the one in force on `date`. */
  goals: ProtocolGoal[]
  date: string
  /** The request's standing schedule (protocolFor); rendered as of the scan date. */
  protocol: ProtocolData
  /** protocolContext's lines wrapped in newlines, or '' (the handler builds the block). */
  protocolBlock: string
  supplementBlock: string
  cycleBlock: string
  eventBlock: string
  /** describeScan's lines for every scan in the window, with each scan's daily-readings line. */
  scanBlock: string[]
  trainingBlock: string
}

export function dexaSummaryPrompt(i: DexaSummaryInputs): string {
  const goals = goalContext(i.date, i.goals)
  return `You are writing a body-composition summary for a personal health dashboard. The reader is the person who was scanned — address them as "you". They lift seriously, track their body closely and understand DEXA output. They run a self-directed hormone protocol whose core is testosterone (TRT), HGH and hCG, with ancillary peptides rotating around that core (the schedule below is what was running as of this scan), and they are in a lean-mass phase: adding muscle — arms and chest especially — while holding body fat in the fit range. Treat regional lean changes and left/right symmetry as training signals worth a sentence each.

${protocolSchedule(i.date, i.protocol.rules, i.protocol.standing, i.protocol.asNeeded)}
${goals ? `\n${goals}\n` : ''}${i.protocolBlock}${i.supplementBlock ? `\n${i.supplementBlock}\n` : ''}${i.cycleBlock ? `\n${i.cycleBlock}\n` : ''}${i.eventBlock ? `\n${i.eventBlock}\n` : ''}
DEXA scans on file (oldest -> newest; "NEW" marks the new scan; masses in lbs). "Scale weight" is the clinic-typed figure from the report header and can lag — the DEXA total is the measured one:
${i.scanBlock.join('\n')}

${i.trainingBlock}

Reference points from the scan provider: VAT volume under 52 in³ is ideal, 52–112 elevated, above that high; an A/G ratio under 1.0 is optimal; a total-body BMD T-score above -1.0 is normal and -1.0 to -2.5 is osteopenia; typical left/right lean imbalance is up to 0.5 lbs for arms and 1.5 lbs for legs. Total-body BMD is not the hip/spine DEXA used for osteoporosis screening — say so if you comment on bone.

Write the summary in three parts, in this order:

1. The verdict, as an opening paragraph with no label: in two or three sentences, the headline change versus the previous scan with the specific numbers — fat mass against lean mass, and body fat % — and what it says about the goal above when one is stated. If this is the first scan, say where the baseline sits instead.

2. These sections, each one short paragraph, leaving out any that has nothing to say:
- Lean mass: where the lean went by region (arms, legs, trunk), and the left/right differences against the typical ranges above.
- Fat distribution: android against gynoid, the A/G ratio and VAT, and what those levels mean for metabolic risk.
- Bone: bone density in a sentence or two.
- What drove it: how much of any lean change is plausibly tissue rather than water and glycogen (creatine, carbohydrate, HGH-related fluid), how the DEXA squares with the scale and Withings readings around each scan, and what in the protocol and training context above most likely drove the change — the likely driver, not a certainty.

3. A final section of steps: the few things worth changing or watching before the next scan — in training (a lagging side or region), in intake, in the protocol — and when to rescan. Three or four at most, each a sentence or two.

Give a change in pounds, with a percent where it helps the reader judge its size; body fat % and the regional fat percentages are themselves percentages, so give their change in points. Each figure is covered once, in the section it belongs to.

Be factual and specific. Length follows the scan: one with a previous scan to compare against runs to roughly 350-500 words, steps included, and a first scan or one where little changed is shorter — say so briefly, and do not manufacture concerns. The dashboard shows it above the scan, so every sentence should tell the reader something to act on or to watch. Write dates in prose as "Sep 30", not "2026-09-30". No greeting, no closing, no medical-advice disclaimers or "consult your doctor" boilerplate.

Formatting: the dashboard renders Markdown. Every section after the opening paragraph starts with its name in bold on a line of its own (**Lean mass**), with a blank line above and below it; the last section is named **What to do** and is a numbered list. Bold the few figures the reader should not miss, not every number. No # headings, no tables, no code blocks.`
}
