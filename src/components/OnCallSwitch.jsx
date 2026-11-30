import { useState } from 'react'
import Modal from './Modal'
import { useAuth } from '../context/AuthContext'
import { fetchHandoverCandidates, handOverCall, holderName, isConsultant, useOnCall } from '../lib/onCall'

// The consultant-on-call switch. Consultants only: orange "On call" while
// the viewer holds the call, grey "Off call" while they don't. The label
// sits inside the track, on the side the knob isn't.
//
// It is never simply switched off, because someone always holds the call:
//   on  → off  asks who to hand over to (consultants not on leave)
//   off → on   takes the call from whoever holds it, after a confirmation
// Being an admin grants nothing here; the database refuses anyone who is
// not a consultant.
export default function OnCallSwitch({ className = '' }) {
  const { profile } = useAuth()
  const consultant = isConsultant(profile)
  const { loaded, holder } = useOnCall({ enabled: consultant })
  const [dialog, setDialog] = useState(null) // 'handover' | 'takeover'
  const [candidates, setCandidates] = useState(null)
  const [toId, setToId] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  if (!consultant || !loaded) return null
  const onCall = holder?.id === profile.id

  function close() {
    setDialog(null); setCandidates(null); setToId(''); setError(''); setSaving(false)
  }

  async function open() {
    setError('')
    if (!onCall) { setDialog('takeover'); return }
    setDialog('handover')
    try {
      const list = await fetchHandoverCandidates(profile.id)
      setCandidates(list)
      setToId(list[0]?.id || '')
    } catch (err) {
      setCandidates([])
      setError(err.message)
    }
  }

  async function confirm(targetId) {
    setSaving(true)
    setError('')
    try {
      await handOverCall(targetId)
      close()
    } catch (err) {
      setError(err.message)
      setSaving(false)
    }
  }

  return (
    <>
      <button
        type="button"
        role="switch"
        aria-checked={onCall}
        aria-label="On call"
        onClick={open}
        className={`inline-flex h-7 flex-shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full p-0.5 text-xs font-semibold text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.18)] transition-colors ${
          onCall ? 'flex-row bg-onCall pl-2.5' : 'flex-row-reverse bg-onCall-off pr-2.5'
        } ${className}`}
      >
        <span>{onCall ? 'On call' : 'Off call'}</span>
        <span className="h-6 w-6 rounded-full bg-white shadow" aria-hidden="true" />
      </button>

      {dialog === 'handover' && (
        <Modal
          centered
          title="You are going off duty"
          onClose={close}
          footer={(
            <>
              <button type="button" className="btn-primary" disabled={saving || !toId} onClick={() => confirm(toId)}>
                {saving ? 'Handing over…' : 'Hand over'}
              </button>
              <button type="button" className="btn-secondary" onClick={close}>Cancel</button>
            </>
          )}
        >
          <label htmlFor="on-call-handover-to" className="label-text">Who do you want to hand over to?</label>
          {candidates === null ? (
            <p className="mt-2 text-sm text-ink-muted">Loading…</p>
          ) : candidates.length === 0 ? (
            <p className="mt-2 text-sm text-ink-light">No other consultant is available to take the call today, so you stay on call.</p>
          ) : (
            <select id="on-call-handover-to" className="input-field mt-1 w-full" value={toId} onChange={e => setToId(e.target.value)}>
              {candidates.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          )}
          <p className="mt-3 text-xs text-ink-muted">Consultants on leave today are not listed. They are shown as the consultant on call as soon as you hand over.</p>
          {error && <p role="alert" className="mt-3 text-sm font-medium text-danger">{error}</p>}
        </Modal>
      )}

      {dialog === 'takeover' && (
        <Modal
          centered
          title="Take the call?"
          onClose={close}
          footer={(
            <>
              <button type="button" className="btn-primary" disabled={saving} onClick={() => confirm(profile.id)}>
                {saving ? 'Taking over…' : 'Take the call'}
              </button>
              <button type="button" className="btn-secondary" onClick={close}>Cancel</button>
            </>
          )}
        >
          <p className="text-sm text-ink-light">
            {holder
              ? <><span className="font-semibold text-ink">{holderName(holder)}</span> is on call now. Taking the call makes you the consultant on call from this moment, and takes them off.</>
              : 'Nobody is on call right now. Taking the call makes you the consultant on call from this moment.'}
          </p>
          {error && <p role="alert" className="mt-3 text-sm font-medium text-danger">{error}</p>}
        </Modal>
      )}
    </>
  )
}
