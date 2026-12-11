import { UNDO_TOAST_MS, restoreInOrder } from '#shared/utils/undo'

// The toast a delete shows, with its way back (audit #44 item 77, shared/utils/undo.ts). Given
// the history entries the server wrote for the delete, the toast carries an Undo that restores
// them through POST /api/audit/restore — the same call /tools/data makes — then reloads whatever
// the page shows. With no entries (the demo sandbox logs nothing) it is the plain toast.
//
// useSaveAction's `undo` option is the usual way in; a handler with its own try/catch calls
// `deleted` directly.

interface DeletedToast {
  title: string
  description?: string
  icon?: string
}

export function useUndoToast() {
  const toast = useToast()

  /**
   * `ids`: the delete's `undo` (readUndoIds). `after` reloads the lists once the rows are back —
   * and runs after a failed undo too, since a partial one (an item back, a version not) still
   * changed what is on the server.
   */
  function deleted(shown: DeletedToast, ids: readonly number[], after: () => unknown) {
    if (!ids.length) {
      toast.add({ icon: 'i-lucide-check', ...shown, color: 'success' })
      return
    }
    // One undo per delete: a second press while the first is out would ask the server to
    // restore entries it has already restored.
    let used = false
    toast.add({
      icon: 'i-lucide-check',
      ...shown,
      color: 'success',
      duration: UNDO_TOAST_MS,
      actions: [{
        label: 'Undo',
        // The accent outline: the neutral one is a ring a shade off the toast's own ground, and
        // the button read as a loose word. `tap` gives it a finger's reach on a phone (it is
        // drawn 24 px high).
        color: 'primary',
        variant: 'outline',
        class: 'tap',
        onClick: async () => {
          if (used) return
          used = true
          try {
            await restoreInOrder(ids, id => $fetch('/api/audit/restore', { method: 'POST', body: { id } }))
            await after()
            toast.add({ title: 'Put back', icon: 'i-lucide-undo-2', color: 'success' })
          }
          catch (err) {
            const restored = (err as { restored?: number } | null)?.restored ?? 0
            toast.add({
              title: restored ? 'Only partly put back' : 'Could not undo',
              description: `${extractErrorMessage(err, 'Unknown error')} — the entry is in the history on Tools → Data.`,
              color: 'error'
            })
            await Promise.resolve(after()).catch(() => {})
          }
        }
      }]
    })
  }

  return { deleted }
}
