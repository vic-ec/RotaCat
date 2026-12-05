import Modal from '../Modal'

// Shared destructive-bulk-delete confirmation, used by both "Clear weekend"
// and "Clear month" on the shared sheet with the standard footer. No undo, so this always requires an
// explicit confirm click; entryCount is the caller's own pre-computed count
// (how many weekend_planner_entries rows this specific action would delete).
export default function WeekendClearConfirmModal({ title, entryCount, saving, onConfirm, onClose }) {
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={(
        <>
          <button
            type="button"
            onClick={onConfirm}
            disabled={saving || entryCount === 0}
            className="btn-danger btn-sheet"
          >
            {saving ? 'Clearing…' : 'Clear'}
          </button>
          <button type="button" onClick={onClose} className="btn-secondary btn-sheet">Back</button>
        </>
      )}
    >
      <p className="text-sm text-ink">
        Removes {entryCount} assignment{entryCount === 1 ? '' : 's'}. This can&rsquo;t be undone.
      </p>
    </Modal>
  )
}
