import { createHash } from 'node:crypto'
import { BIOMARKERS } from '../../../app/data/biomarkers'
import { sanitizeReadings } from '#shared/utils/labReadings'
import { normalizeAbsDifferential } from '#shared/utils/labsUnits'
import { isIsoDate } from '#shared/utils/time'

// Builds "[YYYY-MM-DD]-[Description]-[hash8].pdf" from an arbitrary uploaded filename, stripping
// any date-like text or old hash suffix already in it first, so re-running an extraction (or
// re-uploading a file saved from the PDF proxy) never doubles either one up. The content hash
// keeps two different same-day reports with the same portal filename on two different keys —
// without it, previewing the second silently replaced the first draw's stored PDF — while a
// byte-identical re-upload still lands on the identical key.
function buildPdfFilename(originalName: string, date: string | null, contentHash: string): string {
  const base = originalName
    .replace(/\.pdf$/i, '')
    .replace(/^\d{4}-\d{2}-\d{2}[-_ ]*/, '')
    .replace(/[-_ ]*\d{4}-\d{2}-\d{2}$/, '')
    .replace(/[-_ ]*[0-9a-f]{8}$/i, '')
    .replace(/\d{4}$/, '')
    .replace(/^[-_ ]+/, '')
    .replace(/[-_ ]+$/, '')
    .trim()
    .slice(0, 80) || 'LabResult'
  return `${date ? `${date}-` : ''}${base}-${contentHash}.pdf`
}

// The bloodwork keys, one "LAB NAME → key" line each. Adding a marker is a line here and an entry
// in BIOMARKERS (app/data/biomarkers.ts): the response schema's key enum and the unit printed
// beside each key in the prompt are both read off this list, so neither can drift from it.
const BLOODWORK_KEY_LIST = `GLUCOSE → glucose
HEMOGLOBIN A1c → hba1c
INSULIN → insulin
UREA NITROGEN (BUN) → bun
CREATININE → creatinine
EGFR → egfr
CYSTATIN C → cystatin_c
SODIUM → sodium
POTASSIUM → potassium
CHLORIDE → chloride
CARBON DIOXIDE → co2
CALCIUM → calcium
PROTEIN, TOTAL → protein_total
ALBUMIN → albumin
GLOBULIN → globulin
ALBUMIN/GLOBULIN RATIO → ag_ratio
BILIRUBIN, TOTAL → bilirubin
ALKALINE PHOSPHATASE → alk_phos
AST → ast
ALT → alt
CK → ck
CREATINE KINASE → ck
VITAMIN D,25-OH,TOTAL,IA → vitamin_d
IRON, TOTAL → iron
IRON BINDING CAPACITY → tibc
% SATURATION → iron_saturation
FERRITIN → ferritin
TESTOSTERONE, TOTAL → testosterone_total
TESTOSTERONE, FREE → testosterone_free
SEX HORMONE BINDING GLOBULIN → shbg
ESTRADIOL → estradiol
ESTRADIOL, ULTRASENSITIVE → estradiol_sensitive
DIHYDROTESTOSTERONE (DHT) → dht
FSH → fsh
LH → lh
PROLACTIN → prolactin
DHEA SULFATE → dhea_sulfate
CORTISOL, TOTAL → cortisol
TSH → tsh
T4, FREE → t4_free
T3, FREE → t3_free
IGF 1 → igf1
CHOLESTEROL, TOTAL → cholesterol
HDL CHOLESTEROL → hdl
LDL-CHOLESTEROL → ldl
TRIGLYCERIDES → triglycerides
NON HDL CHOLESTEROL → non_hdl
CHOL/HDLC RATIO → chol_hdl_ratio
APOLIPOPROTEIN B → apob
LIPOPROTEIN (a) → lipoprotein_a
WHITE BLOOD CELL COUNT → wbc
RED BLOOD CELL COUNT → rbc
HEMOGLOBIN → hemoglobin
HEMATOCRIT → hematocrit
MCV → mcv
MCH → mch
MCHC → mchc
RDW → rdw
PLATELET COUNT → platelets
MPV → mpv
ABSOLUTE NEUTROPHILS → abs_neutrophils
ABSOLUTE LYMPHOCYTES → abs_lymphocytes
ABSOLUTE MONOCYTES → abs_monocytes
ABSOLUTE EOSINOPHILS → abs_eosinophils
ABSOLUTE BASOPHILS → abs_basophils
NEUTROPHILS % → neutrophils_pct
LYMPHOCYTES % → lymphocytes_pct
MONOCYTES % → monocytes_pct
EOSINOPHILS % → eosinophils_pct
BASOPHILS % → basophils_pct
HS CRP → hs_crp
HOMOCYSTEINE → homocysteine
URIC ACID → uric_acid
PHOSPHORUS → phosphorus
BUN/CREATININE RATIO → bun_creatinine_ratio
BILIRUBIN, DIRECT → bilirubin_direct
GGT → ggt
LDH → ldh
PSA → psa
VITAMIN B12 → vitamin_b12
FOLATE (FOLIC ACID) → folate`

/** The bloodwork keys, read off the list above. */
const BLOODWORK_KEYS = [...BLOODWORK_KEY_LIST.matchAll(/→ (\w+)$/gm)].map(m => m[1]!)

// Each line with the unit the site stores that marker in: "FERRITIN → ferritin [ng/mL]". The
// prompt used to say "convert to the unit the site stores" and name that unit for eight markers
// of eighty (the prompt audit, PA10); the catalogue names it for all of them. A ratio has none.
const KEY_LINES_WITH_UNITS = BLOODWORK_KEY_LIST.replace(/→ (\w+)$/gm, (line, key: string) => {
  const unit = BIOMARKERS[key]?.unit
  return unit ? `${line} [${unit}]` : line
})

// The response shape is enforced by structured outputs (the *_SCHEMA constants below), so the
// prompts only say what goes in each field. They used to ask for "ONLY valid JSON" and parse the
// reply as text, which turned a stray code fence or a cut-off object into an opaque 502.
const EXTRACTION_PROMPT = `Extract every biomarker value from this lab report PDF.

Rules:
- date: specimen collection date
- fasting: true if the report indicates a fasting specimen in ANY wording — Quest prints "FASTING: YES", other labs (e.g. CHW) print "Fasting", "Fasting: Y", "Patient fasting", or a fasting note beside glucose/lipids. false if it says FASTING: NO / non-fasting, or carries no fasting information at all
- For values like "<10", use the number 10
- For values like ">X", use X
- Units: each key below is followed, in brackets, by the unit the site stores it in. When the report prints a result in another unit of the same quantity, convert the value to the stored unit: ABSOLUTE NEUTROPHILS/LYMPHOCYTES/MONOCYTES/EOSINOPHILS/BASOPHILS given in K/uL, x10E3/uL, x10^3/uL or thousand/uL are multiplied by 1000 (1.6 K/uL → 1600 cells/uL); a free testosterone in ng/dL is multiplied by 10 (15.2 ng/dL → 152 pg/mL); an hs-CRP in mg/dL is multiplied by 10. The same unit spelled another way is not a conversion (ug/dL is mcg/dL, x10E3/uL and Thousand/uL are K/uL, Million/uL is M/uL, uIU/mL is mIU/L, IU/L is mIU/mL). Convert only by a fixed factor you are sure of. Where there is none (Lp(a) in mg/dL against nmol/L is mass against particle count), give the value as printed. Either way the "unit" field below still records the unit as the report printed it, so the upload preview can show that the two differ
- Lab names vary between labs ("Neutrophils Absolute", "Neut Abs" and "ANC" are all ABSOLUTE NEUTROPHILS) — match by meaning, not exact wording, but never invent a marker the report doesn't contain
- Estradiol has two keys by assay: a result labelled ultrasensitive, sensitive, LC/MS/MS or LC-MS/MS (Quest "Estradiol, Ultrasensitive LC/MS/MS", order code 30289) is ESTRADIOL, ULTRASENSITIVE; a plain "Estradiol" by immunoassay is ESTRADIOL. Never put one under the other's key
- Only include markers actually present in the report
- markers: one entry per numeric result, key being one of the exact key names below, and beside the value what the report printed (provenance):
  - qualifier: "<" when the report printed the value as "<X" (a floor), ">" for ">X" (a ceiling), otherwise "". The value itself is the bare number either way
  - unit: the unit exactly as printed next to the value ("ng/dL", "x10E3/uL"), before any conversion, "" if none
  - ref_low / ref_high: the reference range the report prints for that result, as printed and never converted, each null when that end is not printed ("<39" is ref_high 39 and ref_low null)
  - assay: the method when the test name or a footnote names one — "LC/MS/MS", "immunoassay", "ECLIA", "ultrasensitive" — otherwise ""
- lab: the laboratory that issued the report, one word as it brands itself ("Quest", "CHW", "Labcorp"), "" if it cannot be told
- qualitative is for any test result that is NOT a plain number — genetic/mutation analyses, antibody positive/negative, presence/absence findings, or any other categorical result. Use the report's own test name for "name" and its exact reported result (e.g. "Negative", "Heterozygous", "Detected") for "result". Leave the list empty if there are no such results.

Use EXACTLY these key names (lab name → key [stored unit]):
${KEY_LINES_WITH_UNITS}`

const DEXA_EXTRACTION_PROMPT = `Extract the data from this DEXA/DXA body composition scan report. All masses in pounds, all percentages as plain numbers (20.2 for 20.2%).

Rules:
- date: scan measurement date
- measurements: one { field, value } entry per figure the report gives, field being one of:
  weight_lbs — the patient's measured/scale weight (not DEXA total mass)
  total.body_fat_pct, total.total_mass_lbs, total.fat_mass_lbs, total.lean_mass_lbs, total.bmc_lbs, total.fat_free_lbs — whole-body figures
  regions.arms / regions.legs / regions.trunk .fat_pct, .fat_lbs, .lean_lbs — e.g. regions.arms.fat_pct
  regions.android / regions.gynoid .fat_pct, .fat_lbs
  vat.volume_in3, vat.fat_mass_lbs — visceral adipose tissue
  ag_ratio — the android/gynoid ratio
  bone_density.total_bmd, bone_density.t_score, bone_density.z_score
  symmetry.right_arm_lean, symmetry.left_arm_lean, symmetry.right_leg_lean, symmetry.left_leg_lean
- Leave out any figure the report doesn't have — never estimate one`

const ECHO_EXTRACTION_PROMPT = `Extract data from this transthoracic echocardiogram report.

Rules:
- date: the study date
- markers: one { key, value } entry per value found. The keys and where to find each value in the "Measurements" table:
  - la_volume_index: the "Vol/bsa, S" row under the "Left atrium" section (ml/m²)
  - lv_mass_index: the "Mass/bsa" row under the "Left ventricle" section (g/m²)
  - e_e_prime_ratio: the "E/e', avg, TDI" row under the "Left ventricle" section (unitless)
  - ivs_thickness: the "IVS, ED" row under the "Ventricular septum" section specifically (cm) — do NOT use the "PW, ED" row under "Left ventricle", which is a different measurement (posterior wall, not septum)
  - ejection_fraction: the estimated ejection fraction stated in the Conclusions/Observations narrative text (not the measurements table). It is usually given as a range like "55-60%" — use the midpoint (e.g. 57.5 for "55-60%")
- Only include a marker if its value is actually present in the report
- qualitative: any notable narrative findings from the Conclusions/Observations/Summary sections that are not plain numbers — valve regurgitation/stenosis grades, wall motion abnormalities, chamber size/function descriptions, pericardial findings, overall impression, etc. Use a short descriptive "name" (e.g. "Mitral Valve", "Overall Impression") and the finding as "result" (e.g. "Mild regurgitation", "Normal LV systolic and diastolic function"). Leave the list empty if there's nothing notable.`

// --- Response schemas (structured outputs) ---------------------------------------------------
// Every property is required, and every figure is a { key, value } list entry rather than an
// optional or nullable field: the API caps a schema at 16 union-typed (nullable) parameters, and
// a DEXA report written as nested nullable fields had 33. A figure the report lacks is simply not
// in the list. Keys are enums, so the model can't invent one; sanitizeMarkers still whitelists.

type JsonSchema = Record<string, unknown>
const num: JsonSchema = { type: 'number' }
const str: JsonSchema = { type: 'string' }
const obj = (properties: Record<string, JsonSchema>): JsonSchema =>
  ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false })

const ECHO_KEYS = ['la_volume_index', 'lv_mass_index', 'e_e_prime_ratio', 'ivs_thickness', 'ejection_fraction']

const markerList = (keys: string[]): JsonSchema => ({ type: 'array', items: obj({ key: { type: 'string', enum: keys }, value: num }) })
// Bloodwork carries each value's provenance (item 72). Strings are '' and the range ends null
// when the report has none: every property is required, and the two nullable ends are the only
// union-typed parameters in the schema (the API caps those at 16).
const numOrNull: JsonSchema = { type: ['number', 'null'] }
const provenancedMarkerList = (keys: string[]): JsonSchema => ({
  type: 'array',
  items: obj({ key: { type: 'string', enum: keys }, value: num, qualifier: { type: 'string', enum: ['', '<', '>'] }, unit: str, ref_low: numOrNull, ref_high: numOrNull, assay: str })
})
const qualitativeList: JsonSchema = { type: 'array', items: obj({ name: str, result: str }) }
const date: JsonSchema = { type: 'string', format: 'date' }

const BLOODWORK_SCHEMA = obj({ date, fasting: { type: 'boolean' }, lab: str, markers: provenancedMarkerList(BLOODWORK_KEYS), qualitative: qualitativeList })
const ECHO_SCHEMA = obj({ date, markers: markerList(ECHO_KEYS), qualitative: qualitativeList })
// Every DEXA figure as a dotted path into the stored shape: DEXA_FIELDS in server/utils/labs.ts,
// which sanitizeDexa also enforces on the save.
const DEXA_SCHEMA = obj({
  date,
  measurements: { type: 'array', items: obj({ field: { type: 'string', enum: [...DEXA_FIELDS] }, value: num }) }
})

/** [{ field: 'total.body_fat_pct', value }] → { total: { body_fat_pct } }, the stored shape. */
function dexaObject(extracted: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { date: extracted.date }
  for (const m of Array.isArray(extracted.measurements) ? extracted.measurements : []) {
    const { field, value } = m as { field: string, value: number }
    const path = field.split('.')
    let node = out
    for (const part of path.slice(0, -1)) node = (node[part] ??= {}) as Record<string, unknown>
    node[path.at(-1)!] = value
  }
  return out
}

/** [{ key, value }] → { key: value }, the stored form. */
function markerObject(list: unknown): Record<string, unknown> {
  if (!Array.isArray(list)) return {}
  return Object.fromEntries(list.filter(m => m && typeof m === 'object').map(m => [(m as { key: string }).key, (m as { value: unknown }).value]))
}

/** [{ key, qualifier, unit, ref_low, ref_high, assay }] + the report's lab → { key: provenance }, raw (sanitizeReadings bounds it). */
function readingsObject(list: unknown, lab: unknown): Record<string, unknown> {
  if (!Array.isArray(list)) return {}
  return Object.fromEntries(list.filter(m => m && typeof m === 'object').map((m) => {
    const r = m as Record<string, unknown>
    return [r.key as string, { qualifier: r.qualifier, unit: r.unit, ref_low: r.ref_low, ref_high: r.ref_high, assay: r.assay, lab }]
  }))
}

export default defineEventHandler(async (event) => {
  requireOwner(event)
  await requireUploadPin(event)

  const formData = await readMultipartFormData(event)
  if (!formData?.length) {
    throw createError({ statusCode: 400, message: 'No file uploaded' })
  }

  const pdf = formData.find(p => p.type === 'application/pdf' || p.filename?.toLowerCase().endsWith('.pdf'))
  if (!pdf) {
    throw createError({ statusCode: 400, message: 'No PDF file found in request' })
  }

  const reportTypePart = formData.find(p => p.name === 'type')
  const reportType = reportTypePart?.data?.toString() ?? 'bloodwork'

  const [prompt, schema] = reportType === 'dexa'
    ? [DEXA_EXTRACTION_PROMPT, DEXA_SCHEMA]
    : reportType === 'echo'
      ? [ECHO_EXTRACTION_PROMPT, ECHO_SCHEMA]
      : [EXTRACTION_PROMPT, BLOODWORK_SCHEMA]

  const base64Data = Buffer.from(pdf.data).toString('base64')

  const startedAt = Date.now()
  let response
  try {
    response = await createAnthropic({ timeout: 120_000 }).messages.create({
      model: AI_MODELS.extract,
      // A wide panel's JSON runs long; 2048 could truncate it mid-object, which then surfaced
      // only as an opaque "could not parse" with the cause invisible. This model also thinks
      // adaptively and max_tokens caps thinking + output together, hence the headroom. Medium
      // effort: a misread value lands in the lab history, so this is worth some reasoning.
      max_tokens: 16_000,
      output_config: { effort: 'medium', format: { type: 'json_schema', schema } },
      messages: [{
        role: 'user',
        content: [
          {
            type: 'document',
            source: { type: 'base64', media_type: 'application/pdf', data: base64Data }
          },
          { type: 'text', text: prompt }
        ]
      }]
    })
  }
  catch (err) {
    throw aiError(err, 'extract')
  }
  logAiUsage('extract', AI_MODELS.extract, response.usage, response.stop_reason, startedAt)
  assertCompleted(response.stop_reason, 'extract')

  // Structured outputs guarantee the shape; the parse only fails on an empty or refused reply.
  let extracted: Record<string, unknown>
  try {
    extracted = JSON.parse(textOf(response.content)) as Record<string, unknown>
  }
  catch {
    throw createError({ statusCode: 502, message: 'The extraction came back empty — try re-running it.' })
  }
  const rawReadings = reportType === 'bloodwork' ? readingsObject(extracted.markers, extracted.lab) : {}
  delete extracted.lab
  if (reportType === 'dexa') extracted = dexaObject(extracted)
  else extracted.markers = markerObject(extracted.markers)

  // The report is third-party content sharing a turn with the extraction instructions, so what
  // comes back is untrusted: keep only marker keys this site can store, as finite numbers, and
  // bounded {name, result} qualitative pairs. Anything else is dropped and reported in the
  // preview rather than silently carried into the save.
  let dropped: string[] = []
  if (reportType !== 'dexa') {
    const clean = sanitizeMarkers(extracted.markers)
    dropped = clean.dropped
    // Belt and braces on the prompt's unit rule: CHW prints the WBC differential in K/uL and the
    // site stores cells/uL. Normalizing here means the preview shows exactly what gets saved.
    extracted.markers = reportType === 'bloodwork'
      ? normalizeAbsDifferential(clean.markers)
      : clean.markers
    extracted.qualitative = sanitizeQualitative(extracted.qualitative)
  }

  // Store the PDF in R2 — sources hold bare object keys; list endpoints turn them into proxy URLs.
  // The key is "[YYYY-MM-DD]-[Description]-[hash8].pdf": the date from the extraction (the
  // authoritative one, not the upload's filename) and 8 hex chars of the file's SHA-256, so two
  // reports can never collide on a key however they're named — this `put` runs at preview time,
  // before anything is saved, and used to be able to replace another draw's stored PDF.
  const extractedDate = isIsoDate(extracted.date) ? extracted.date : null
  const contentHash = createHash('sha256').update(pdf.data).digest('hex').slice(0, 8)
  const pdfFilename = buildPdfFilename(pdf.filename ?? 'LabResult.pdf', extractedDate, contentHash)
  const bucket = getLabsBucket(event)
  await bucket.put(pdfFilename, pdf.data, {
    httpMetadata: { contentType: 'application/pdf' }
  })

  // `sources` is built here and only here. It used to start from whatever the model returned,
  // which meant a crafted PDF could name any object in the labs bucket and have the saved row
  // link to it through the authenticated PDF proxy. Each reading's provenance names this PDF.
  const readings = reportType === 'bloodwork'
    ? sanitizeReadings(rawReadings, new Set(Object.keys(extracted.markers as Record<string, unknown>)), [pdfFilename], pdfFilename)
    : undefined
  return { ...extracted, sources: [pdfFilename], ...(readings ? { readings } : {}), ...(dropped.length ? { ignoredMarkers: dropped } : {}) }
})
