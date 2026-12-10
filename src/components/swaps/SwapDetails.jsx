import { useEffect, useState } from 'react'
import { Check, TriangleAlert } from 'lucide-react'
import RequestReviewDrawer from '../RequestReviewDrawer'
import GiveGetBlock from './GiveGetBlock'
import ShiftLink from './ShiftLink'
import SwapNotes from './SwapNotes'
import SwapRuleTags from './SwapRuleTags'
import SwapStatusTag from './SwapStatusTag'
import {
  callSwap, checkList, dateTimeLabel, findingsFor, fullName, nameAndCategory, pendingRowsFor, requestStatus, ruleAlerts, RULE_NEXT, shiftLine,
  shiftTimes, statusForViewer, targetStatus,
} from '../../lib/swapRequests'
import { shortDate } from '../../lib/reviewLog'

function Banner({ tone, strong, children }) {
  return (
    <div className={`rounded-lg px-3 py-2 text-sm ${tone === 'success' ? 'bg-success-bg text-success' : 'bg-flagAmber-bg text-flagAmber'}`} data-testid="swap-banner">
      <strong>{strong}</strong> {children}
    </div>
  )
}

function Checks({ lines }) {
  return (
    <ul className="space-y-1.5" data-testid="swap-checks">
      {lines.map(l => (
        <li key={l.text} className="flex items-start gap-2 text-sm text-ink">
          {l.ok
            ? <Check className="mt-0.5 h-4 w-4 flex-shrink-0 text-success" aria-label="Fine" />
            : <TriangleAlert className="mt-0.5 h-4 w-4 flex-shrink-0 text-flagAmber" aria-label="Warning" />}
          <span>{l.text}</span>
        </li>
      ))}
    </ul>
  )
}

function Person({ person, line }) {
  return (
    <div className="min-w-0">
      <p className="truncate text-sm font-semibold text-ink">{nameAndCategory(person)}</p>
      <p className="truncate text-xs text-ink-muted">{line}</p>
    </div>
  )
}
// For an administrator the rules are written out, not behind a tap: they
// have to be read to decide.
function RuleCards({ alerts }) {
  if (alerts.length === 0) return null
  return (
    <div className="space-y-2" data-testid="rule-cards">
      <p className="text-sm font-semibold text-ink">Why this needs your approval · {alerts.length} {alerts.length === 1 ? 'rule' : 'rules'}</p>
      {alerts.map(a => (
        <div key={a.code} className="space-y-1.5 rounded-lg border border-slate-line p-3">
          <p className="text-sm font-semibold text-ink">{a.title}</p>
          <p className="text-sm text-ink-light"><span className="font-semibold text-ink">Rule:</span> {a.rule}</p>
          {a.effects.map(e => <p key={e} className="text-sm text-ink-light"><span className="font-semibold text-ink">This swap:</span> {e}</p>)}
        </div>
      ))}
      <p className="text-xs text-ink-muted">{RULE_NEXT.admin}</p>
    </div>
  )
}
// One request, opened from the Swaps page: a panel on the right on a
// desktop, a bottom sheet on a phone. What it shows depends on who is
// looking:
//   reply     the request is waiting on the viewer: accept or decline
//   approve   an administrator, and the request is waiting for admin
//   details   anything else: where the request stands, and for the person
//             who made it while it is open, Change people and Cancel
export default function SwapDetails({ request, viewer, isAdmin, onClose, onChanged, onChangePeople }) {
  const myRows = pendingRowsFor(request, viewer.id)
  const mode = myRows.length > 0 ? 'reply' : isAdmin && request.status === 'awaiting_admin' ? 'approve' : 'details'
  const [rowId, setRowId] = useState(myRows[0]?.id ?? null)
  const row = myRows.find(t => t.id === rowId) || myRows[0] || null
  const [review, setReview] = useState(null)
  const [note, setNote] = useState('')
  const [confirm, setConfirm] = useState(null) // 'cancel' | 'reject'
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (mode === 'details') return undefined
    let live = true
    setReview(null)
    callSwap('review', { request_id: request.id, target_row_id: row?.id }).then(res => { if (live) setReview(res.ok ? res : { findings: [], hours: {}, failed: res.error }) })
    return () => { live = false }
  }, [mode, request.id, row?.id])

  async function act(action, payload, message) {
    setBusy(true)
    setError(null)
    const res = await callSwap(action, { request_id: request.id, ...payload })
    setBusy(false)
    if (!res.ok) { setError(res.error); onChanged(null); return }
    onChanged(typeof message === 'function' ? message(res) : message)
  }

  const cover = request.kind === 'cover'
  const requester = request.requester
  const people = { [request.requester_id]: requester, ...(request.winner ? { [request.target_id]: request.winner } : {}) }
  const blocked = review?.tier === 'blocked'
  const needsAdmin = cover || review?.tier === 'admin'
  const lines = review && !review.failed ? checkList({ request, review, viewerId: viewer.id, people, admin: mode === 'approve' }) : null
  const noteField = (label, placeholder) => (
    <div>
      <label htmlFor="swap-note" className="label-text">{label}</label>
      <textarea id="swap-note" rows={2} value={note} onChange={e => setNote(e.target.value)} maxLength={500} placeholder={placeholder} className="input-field mt-1" />
    </div>
  )
  const errorLine = error && <p role="alert" className="text-sm text-flagRed">{error}</p>
  const pair = (yes, no) => <div className="flex w-full items-center gap-2">{yes}{no}</div>

  // ── Reply ──────────────────────────────────────────────────────────────
  if (mode === 'reply') {
    return (
      <RequestReviewDrawer
        title="Swap request received"
        meta={`${nameAndCategory(requester)} · sent ${dateTimeLabel(request.created_at)}${request.expires_at ? ` · reply by ${dateTimeLabel(request.expires_at)}` : ''}`}
        onClose={onClose}
        footer={pair(
          <button type="button" disabled={busy || blocked || !review} className="btn-success btn-sheet" onClick={() => act('accept', { target_row_id: row.id, note }, res => (
            res.status === 'completed'
              ? `Swapped. You now work ${shortDate(request.requester_entry?.date)} ${shiftTimes(request.requester_entry)}.`
              : 'Accepted. Waiting for admin.'
          ))}>
            {busy ? 'Working…' : cover ? 'Accept cover' : 'Accept swap'}
          </button>,
          <button type="button" disabled={busy} className="btn-danger-outline btn-sheet" onClick={() => act('decline', { target_row_id: myRows.length > 1 ? undefined : row.id, note }, 'Declined.')}>Decline</button>,
        )}
      >
        <div className="space-y-4">
          {myRows.length > 1 && (
            <fieldset>
              <legend className="label-text mb-1">{fullName(requester)} would take any one of these. Which do you give?</legend>
              {myRows.map(t => (
                <label key={t.id} className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-ink md:min-h-[36px]">
                  <input type="radio" name="swap-row" checked={row.id === t.id} onChange={() => setRowId(t.id)} className="accent-[rgb(var(--color-accent))]" />
                  {shiftLine(t.entry)}
                </label>
              ))}
            </fieldset>
          )}
          <GiveGetBlock
            give={cover ? { label: `${fullName(requester)} gives`, entry: request.requester_entry, doctorId: request.requester_id } : { label: 'You give', entry: row.entry, doctorId: viewer.id }}
            get={cover ? null : { label: 'You get', entry: request.requester_entry, doctorId: request.requester_id }}
          />
          <SwapNotes request={request} full={needsAdmin} />
          {!review && <p className="text-sm text-ink-muted">Checking the roster…</p>}
          {review?.failed && <p role="alert" className="text-sm text-flagRed">{review.failed}</p>}
          {lines && <Checks lines={lines} />}
          {review && !review.failed && (blocked
            ? <Banner tone="warning" strong="This swap is no longer possible.">{review.findings.find(f => f.tier === 'blocked')?.message}</Banner>
            : needsAdmin
              ? (
                <>
                  <Banner tone="warning" strong="Admin approval needed.">If you accept, admin decides. The roster does not change until then. Tap an alert to see why.</Banner>
                  <SwapRuleTags findings={review.findings} kind={request.kind} context="reply" />
                </>
              )
              : <Banner tone="success" strong="No admin approval needed.">The roster updates as soon as you accept. Admin is informed.</Banner>)}
          {noteField(`Your reply (optional, seen by ${fullName(requester)} and admin)`)}
          {errorLine}
        </div>
      </RequestReviewDrawer>
    )
  }

  // ── Admin approval ─────────────────────────────────────────────────────
  if (mode === 'approve') {
    const findings = (review && !review.failed ? review.findings : request.admin_reasons) || []
    return (
      <RequestReviewDrawer
        title="Swap requiring admin approval"
        statusTag={<SwapStatusTag status={requestStatus(request)} />}
        onClose={onClose}
        footer={confirm === 'reject' ? pair(
          <button type="button" disabled={busy} className="btn-danger btn-sheet" onClick={() => act('reject', { note }, 'Swap rejected. Both doctors are told.')}>{busy ? 'Rejecting…' : 'Yes, reject'}</button>,
          <button type="button" disabled={busy} className="btn-secondary btn-sheet" onClick={() => setConfirm(null)}>Back</button>,
        ) : pair(
          blocked ? null : <button type="button" disabled={busy || !review} className="btn-success btn-sheet" onClick={() => act('approve', { note }, 'Approved. The roster is updated.')}>{busy ? 'Approving…' : 'Approve'}</button>,
          <button type="button" disabled={busy} className="btn-danger-outline btn-sheet" onClick={() => setConfirm('reject')}>Reject…</button>,
        )}
      >
        <div className="space-y-4">
          <div className="space-y-2">
            <Person person={requester} line={`Requested ${dateTimeLabel(request.created_at)}`} />
            <Person person={request.winner} line={`Accepted ${dateTimeLabel(request.accepted_at)}`} />
          </div>
          <GiveGetBlock
            give={{ label: `${fullName(requester)} gives`, entry: request.requester_entry, doctorId: request.requester_id }}
            get={cover ? null : { label: `${fullName(request.winner)} gives`, entry: request.target_entry, doctorId: request.target_id }}
          />
          <SwapNotes request={request} full />
          {blocked
            ? <Banner tone="warning" strong="This swap is no longer possible.">{findings.filter(f => f.tier === 'blocked').map(f => f.message).filter(Boolean).join(' ')}</Banner>
            : <RuleCards alerts={ruleAlerts(findings, request.kind)} />}
          {lines && <div><p className="label-text mb-1">Checked</p><Checks lines={lines} /></div>}
          {noteField('Suggestion to both doctors (optional)', 'For example: try Tue 22 Dec instead')}
          {confirm === 'reject' && <p className="text-sm text-ink">Reject this swap? The roster stays as it is and both doctors are told{note.trim() ? ', with your suggestion' : ''}.</p>}
          {errorLine}
        </div>
      </RequestReviewDrawer>
    )
  }

  // ── Details ────────────────────────────────────────────────────────────
  const mine = request.requester_id === viewer.id
  const status = isAdmin || mine ? requestStatus(request) : statusForViewer(request, viewer.id)
  const rows = (request.targets || []).filter(t => t.status !== 'withdrawn' && (mine || isAdmin || t.target_id === viewer.id))
  const canEdit = mine && request.status === 'pending'
  return (
    <RequestReviewDrawer
      title={mine ? (cover ? 'Cover for my shift' : 'Swap my shift') : `${fullName(requester)}'s ${cover ? 'cover request' : 'swap request'}`}
      statusTag={<SwapStatusTag status={status} />}
      meta={`Sent ${dateTimeLabel(request.created_at)}`}
      onClose={onClose}
      footer={!canEdit ? null : confirm === 'cancel' ? pair(
        <button type="button" disabled={busy} className="btn-danger btn-sheet" onClick={() => act('cancel', {}, 'Request cancelled.')}>{busy ? 'Cancelling…' : 'Yes, cancel it'}</button>,
        <button type="button" disabled={busy} className="btn-secondary btn-sheet" onClick={() => setConfirm(null)}>Keep it</button>,
      ) : pair(
        <button type="button" className="btn-secondary btn-sheet" onClick={() => onChangePeople(request)}>Change people</button>,
        <button type="button" className="btn-danger-outline btn-sheet" onClick={() => setConfirm('cancel')}>Cancel request</button>,
      )}
    >
      <div className="space-y-4">
        <div>
          <p className="label-text">{mine ? 'My shift' : `${fullName(requester)}'s shift`}</p>
          <p className="text-sm"><ShiftLink entry={request.requester_entry} doctorId={request.requester_id} form="long" /></p>
          {request.requester_entry?.date && <p className="text-xs text-ink-muted">{shiftTimes(request.requester_entry)}</p>}
        </div>
        {rows.length > 0 && (
          <div>
            <p className="label-text mb-1">{request.target_id ? 'Asked' : 'Asked · first to accept gets it'}</p>
            <ul className="divide-y divide-slate-line rounded-lg border border-slate-line">
              {rows.map(t => (
                <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <span className="min-w-0 text-sm">
                    <span className="font-semibold text-ink">{nameAndCategory(t.person)}</span>
                    {!cover && <> · <ShiftLink entry={t.entry} doctorId={t.target_id} /></>}
                  </span>
                  <SwapStatusTag status={targetStatus(t)} />
                </li>
              ))}
            </ul>
          </div>
        )}
        {request.status === 'awaiting_admin' && <SwapRuleTags findings={findingsFor(request.admin_reasons, viewer.id, isAdmin)} kind={request.kind} context="waiting" />}
        <SwapNotes request={request} />
        {request.status === 'pending' && request.expires_at && (
          <p className="text-xs text-ink-muted">Expires {dateTimeLabel(request.expires_at)}, 48 hours before the shift. After that, ask admin.</p>
        )}
        {confirm === 'cancel' && <p className="text-sm text-ink">Cancel this request? Everyone you asked is told.</p>}
        {errorLine}
      </div>
    </RequestReviewDrawer>
  )
}
