import DetailInfoButton from './DetailInfoButton'
import { useState } from 'react'

// Sticky decision footer for the pending-registration review drawer/page.
// Three states, never a nested modal — all inline swaps of this one footer:
//  - default: "Approve account" (wide, primary) + "Reject…" (narrower,
//    outlined) — not an equal-width pair, so they don't compete for
//    attention. Approve is disabled with a stated reason when the
//    role/category assignment isn't complete yet.
//  - rejecting: a reason step before the actual rejection — Cancel backs
//    out of just this step, not the whole page/drawer.
//  - confirmingAdmin: only shown when Approve is clicked while NEWLY
//    granting admin access (routine approvals skip straight to onApprove,
//    no unnecessary friction) — states who's getting admin access and what
//    it entails before actually approving.
export default function AccountActionFooter({
  onApprove, onReject, isActioning,
  approveDisabledReason, needsAdminConfirmation, registrantName, roleCategoryLabel,
}) {
  const [mode, setMode] = useState('default') // 'default' | 'rejecting' | 'confirmingAdmin'
  const [rejectReason, setRejectReason] = useState('')

  function startApprove() {
    if (needsAdminConfirmation) setMode('confirmingAdmin')
    else onApprove()
  }

  if (mode === 'rejecting') {
    return (
      <div className="space-y-3">
        <div>
          <div className="mb-1.5 flex items-center gap-1.5">
            <label htmlFor="reject-reason" className="label-text mb-0">Reason (optional)</label>
            <DetailInfoButton label="About the reason" text="Included in the applicant's notification." />
          </div>
          <textarea
            id="reject-reason"
            value={rejectReason}
            onChange={e => setRejectReason(e.target.value)}
            rows={2}
            placeholder="Let them know why…"
            className="input-field w-full"
          />
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => onReject(rejectReason)} disabled={isActioning} className="btn-danger btn-sheet">
            {isActioning ? 'Rejecting…' : 'Reject'}
          </button>
          <button type="button" onClick={() => { setMode('default'); setRejectReason('') }} disabled={isActioning} className="btn-secondary btn-sheet">
            Back
          </button>
        </div>
      </div>
    )
  }

  if (mode === 'confirmingAdmin') {
    return (
      <div className="space-y-3 rounded-lg border border-flagBlue/30 bg-flagBlue-bg p-3">
        <p className="text-sm text-flagBlue">
          Approve {registrantName}&apos;s account with administrator access?
          {' '}They&apos;ll be approved as {roleCategoryLabel}, with permission to manage staff, leave requests, planners and settings.
        </p>
        <div className="flex items-center gap-2">
          <button type="button" onClick={onApprove} disabled={isActioning} className="btn-success btn-sheet">
            {isActioning ? 'Approving…' : 'Approve'}
          </button>
          <button type="button" onClick={() => setMode('default')} disabled={isActioning} className="btn-secondary btn-sheet">
            Back
          </button>
        </div>
      </div>
    )
  }

  return (
    <div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={startApprove}
          disabled={isActioning || Boolean(approveDisabledReason)}
          className="btn-success btn-sheet"
        >
          {isActioning ? 'Approving…' : 'Approve'}
        </button>
        <button type="button" onClick={() => setMode('rejecting')} disabled={isActioning} className="btn-danger-outline btn-sheet">
          Reject…
        </button>
      </div>
      {approveDisabledReason && <p className="mt-2 text-xs text-ink-muted">{approveDisabledReason}</p>}
    </div>
  )
}
