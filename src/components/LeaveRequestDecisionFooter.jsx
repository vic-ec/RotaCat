// Sticky decision footer for the leave-request review drawer. Two states:
//  - default: "Approve" + "Decline…" (outlined destructive), two equal
//    buttons like every other sheet footer; the outline keeps Decline the
//    quieter of the two.
//  - rejecting: Decline opens a reason step (RequestReviewDrawer's body
//    renders the reason textarea) rather than declining immediately;
//    Back here backs out of just that step, not the whole drawer.
// No standalone "Request changes" action — there's no such status/workflow
// in the data model (leave_requests is only ever pending/approved/rejected)
// to back a third button with, so one isn't added.
export default function LeaveRequestDecisionFooter({
  rejecting, rejectNotes, onRejectCancel, onRejectConfirm,
  approveLabel, onApprove, onDeclineStart, isActioning, approveDisabled,
}) {
  // The standard footer: two equal buttons, the action on the left and
  // the way out on the right — on both steps, so neither moves under the
  // thumb between them.
  if (rejecting) {
    return (
      <div className="flex w-full items-center gap-2">
        <button
          type="button"
          onClick={onRejectConfirm}
          disabled={isActioning || !rejectNotes.trim()}
          className="btn-danger btn-sheet"
        >
          {isActioning ? 'Declining…' : 'Decline'}
        </button>
        <button type="button" onClick={onRejectCancel} className="btn-secondary btn-sheet">Back</button>
      </div>
    )
  }

  return (
    <div className="flex w-full items-center gap-2">
      <button
        type="button"
        onClick={onApprove}
        disabled={approveDisabled}
        className="btn-success btn-sheet whitespace-normal py-1.5 text-center leading-tight"
      >
        {approveLabel}
      </button>
      <button
        type="button"
        onClick={onDeclineStart}
        disabled={isActioning}
        className="btn-danger-outline btn-sheet"
      >
        Decline…
      </button>
    </div>
  )
}
