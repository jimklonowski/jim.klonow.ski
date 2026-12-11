// Undo on a delete's toast (audit #44 item 77). Every delete was already recoverable — the
// history on /tools/data holds the row as it was — but that is a page away and a list to search,
// for a slip noticed half a second after the tap. A delete endpoint now answers with `undo`, the
// ids of the history entries it wrote, and the toast that says "Deleted" carries a button that
// puts them back through the same restore the history page uses.
//
// The two pure pieces, shared by app/composables/useUndoToast.ts and the tests.

/** How long a toast with an Undo stays: twice the usual, since it is the only quick way back. */
export const UNDO_TOAST_MS = 10_000

const MAX_UNDO_IDS = 50

/**
 * The history entries a delete's answer names, in the order they must be restored; [] for
 * anything else. The answer is read defensively: an older deployment answers without `undo`, the
 * demo sandbox answers with none (its writes are not logged), and a toast must never offer an
 * Undo it cannot carry out.
 */
export function readUndoIds(result: unknown): number[] {
  if (!result || typeof result !== 'object' || !Object.hasOwn(result, 'undo')) return []
  const ids = (result as { undo: unknown }).undo
  if (!Array.isArray(ids) || !ids.length || ids.length > MAX_UNDO_IDS) return []
  return ids.every(id => typeof id === 'number' && Number.isInteger(id) && id > 0) ? [...ids] as number[] : []
}

/**
 * Restores the entries one after another, in order — a protocol item before its versions — and
 * stops at the first that fails, since what follows may hang off it. Rejects with that failure;
 * `restored` on the error says how many went back before it.
 */
export async function restoreInOrder(ids: readonly number[], restore: (id: number) => Promise<unknown>): Promise<void> {
  let restored = 0
  for (const id of ids) {
    try {
      await restore(id)
    }
    catch (err) {
      if (err && typeof err === 'object') Object.assign(err, { restored })
      throw err
    }
    restored++
  }
}
