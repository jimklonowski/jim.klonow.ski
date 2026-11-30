import { EMPTY_CONTEXT_NOTES, type ContextNotes } from '#shared/utils/contextNotes'

/**
 * The owner's hand-written context for /tools/context (migration 0026): dated events, goal
 * statements and reading notes, as rows with ids. Owner only — no other page reads the prose.
 */
export function useContextNotes() {
  const resource = useListResource<ContextNotes>('/tools/context', '/api/context/list', { label: 'context notes' })
  const notes = computed(() => resource.data.value ?? EMPTY_CONTEXT_NOTES)
  return Object.assign(resource, { notes })
}
