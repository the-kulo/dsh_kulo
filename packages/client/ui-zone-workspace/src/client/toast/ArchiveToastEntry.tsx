/**
 * Archive notice adapter: renders the shared Toast Factory and appends the
 * archived-filter action while archived rows are hidden.
 */
import type { ArchiveToastEntryProps } from '../contract/toast.ts'

/**
 * Render one archive notice with its current actions.
 * @param props - Archive notice, display mapping, and the workspace viewing store.
 * @returns The shared Toast occurrence with its current actions.
 */
export function ArchiveToastEntry(props: ArchiveToastEntryProps) {
  const { dismissToast, display, filterAction, useStore, t, renderFactorySlot, seq } = props
  const archivedVisible = useStore(state => (state.archivedFilter ?? 'default') !== 'default')
  const fields = display(props, t, dismissToast)
  return renderFactorySlot('workspace.toast.content', {
    ...fields,
    actions: [...fields.actions ?? [], ...archivedVisible ? [] : [filterAction(t, dismissToast)]],
    seq,
    onDone: dismissToast,
  })
}
