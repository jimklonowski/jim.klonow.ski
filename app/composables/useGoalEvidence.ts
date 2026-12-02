import { courseCaveatSpans } from '#shared/utils/accutane'
import type { EvidenceFor } from '#shared/utils/goalDraws'
import { transitionalWindows } from '#shared/utils/hematocrit'
import { caveatCompoundOn, caveatHorizon } from '#shared/utils/labNotes'
import { isEchoOnly } from '~/data/biomarkers'

/**
 * The marker goals and everything a verdict on one is read against, from the stores the pages
 * already fill (read without awaiting, like the labs cards read their caveats): the goals, the
 * cycles, the blood draws, and per marker the medication caveats over the protocol's spans and
 * the course's, the turnover windows after each dose change (planned cycles folded in) and the
 * phlebotomy log — the same evidence the cycle dossier and the home strip judge a goal by, so
 * the planned-draw form and the /labs "deciding draw" line agree with them to the day (audit
 * #44 item 67).
 */
export function useGoalEvidence() {
  const { data: goalsData } = useMarkerGoals()
  const { data: cyclesData } = useCycles()
  const { rules, standing } = useProtocol()
  const { data: labNotes } = useLabNotes()
  const { data: phlebData } = usePhlebotomies()
  const { data: journalData } = useJournalEntries()
  const { data: labsData } = useLabsEntries()

  const goals = computed(() => goalsData.value ?? [])
  const cycles = computed(() => cyclesData.value ?? [])
  const draws = computed(() => [...(labsData.value ?? [])].filter(e => !isEchoOnly(e)).sort((a, b) => a.date.localeCompare(b.date)))
  const evidenceFor = computed<EvidenceFor>(() => {
    const caveats = labNotes.value?.caveats ?? {}
    const spans = [...rules.value, ...standing.value, ...courseCaveatSpans(cycles.value, journalData.value ?? [])]
    const windows = transitionalWindows(effectiveRules(cycles.value, rules.value))
    const phlebotomies = phlebData.value ?? []
    return marker => ({
      confoundedBy: date => caveatCompoundOn(caveats, marker, date, spans),
      confoundedUntil: date => caveatHorizon(caveats, marker, date, spans),
      windows,
      phlebotomies
    })
  })

  return { goals, cycles, draws, evidenceFor }
}
