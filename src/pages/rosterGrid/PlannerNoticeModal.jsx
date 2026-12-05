import Modal from '../../components/Modal'

// What the planner chip opens (see the comment where RosterGridPage
// renders it): the app's standard sheet, its buttons in the footer.
export default function PlannerNoticeModal({ plannerChangedSince, setShowPlannerNotice, plannerDrift, isAdmin, navigate, setShowDriftDetails }) {
  return (
    <Modal
      title={plannerChangedSince ? 'Weekend Planner updated' : 'Draft differs from the Weekend Planner'}
      onClose={() => setShowPlannerNotice(false)}
      maxWidthClassName="md:max-w-md"
      footer={
        <>
          {isAdmin && plannerChangedSince && (
            <button type="button" onClick={() => navigate('/roster/generate')} className="btn-primary btn-sheet">
              Regenerate roster
            </button>
          )}
          <button
            type="button"
            onClick={() => { setShowPlannerNotice(false); setShowDriftDetails(true) }}
            className="btn-secondary btn-sheet"
          >
            {plannerChangedSince ? 'View changes' : 'View differences'}
          </button>
        </>
      }
    >
      <p className="text-sm text-ink-light">
        {plannerChangedSince
          ? `The Weekend Planner has been updated since this draft was generated.${isAdmin ? ' Regenerate the roster to apply the latest plan.' : ''}`
          : `${plannerDrift.length} weekend${plannerDrift.length === 1 ? '' : 's'} in this draft ${plannerDrift.length === 1 ? "doesn't" : "don't"} match the plan. The planner hasn't changed since this draft was generated.`}
      </p>
    </Modal>
  )
}
