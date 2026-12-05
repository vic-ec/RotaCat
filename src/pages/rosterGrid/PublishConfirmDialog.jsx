import Modal from '../../components/Modal'

// Publish confirmation: the app's standard sheet (bottom sheet on a phone),
// the action on the left and the way out on the right.
export default function PublishConfirmDialog({ monthLabel = '', setShowPublishConfirm, handlePublish }) {
  const close = () => setShowPublishConfirm(false)
  return (
    <Modal
      title="Publish roster"
      onClose={close}
      maxWidthClassName="md:max-w-[420px]"
      footer={
        <>
          <button type="button" onClick={handlePublish} className="btn-primary btn-sheet">Yes, publish</button>
          <button type="button" onClick={close} className="btn-secondary btn-sheet">Back</button>
        </>
      }
    >
      <p className="text-sm text-ink">Publish the {monthLabel ? <strong>{monthLabel}</strong> : 'this'} roster?</p>
      <p className="mt-1 text-xs text-ink-muted">Published rosters are immediately visible to staff.</p>
    </Modal>
  )
}
