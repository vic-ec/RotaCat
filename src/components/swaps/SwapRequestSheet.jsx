import { useEffect, useMemo, useState } from 'react'
import Modal from '../Modal'
import SheetFooter from '../SheetFooter'
import Tag from '../Tag'
import DayStrip from '../DayStrip'
import { Info, ThumbsUp } from 'lucide-react'
import { SwapRuleIcon } from './SwapRuleTags'
import {
  callSwap, fetchMyUpcomingShifts, fetchPeople, fullName, longDate, nameAndCategory, reasonRequired, shiftHours, shiftKindLabel,
  shiftTimes,
} from '../../lib/swapRequests'
import { shortDate } from '../../lib/reviewLog'

const keyOf = c => `${c.target_id}:${c.target_entry_id ?? ''}`
const plural = n => `${n} ${n === 1 ? 'person' : 'people'}`

const SORTS = [['date', 'Date'], ['name', 'Name'], ['time', 'Start time']]

// "Request a swap": pick the shift (when it isn't already known), tick who
// to ask, give a reason when one is needed, send. Cover-only requests are
// no longer offered: those are arranged with an administrator.
// With `request`, the same sheet changes who an open request is sent to.
//
// The list of who could take the shift comes from the server, already
// checked against the rules, and never says why someone is missing from it.
export default function SwapRequestSheet({ profile, today, entry: givenEntry = null, request = null, initialKind = 'swap', initialTicked = null, onClose, onSent }) {
  const changing = Boolean(request)
  const [entry, setEntry] = useState(givenEntry || request?.requester_entry || null)
  const [myShifts, setMyShifts] = useState(null)
  const kind = request?.kind || initialKind
  const [sort, setSort] = useState('date')
  const [day, setDay] = useState(null) // null: all days
  const [list, setList] = useState(null)
  const [people, setPeople] = useState({})
  const [ticked, setTicked] = useState(() => new Set())
  const [reason, setReason] = useState(request?.requester_notes || '')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (entry) return
    let live = true
    fetchMyUpcomingShifts(profile.id, today).then(r => { if (live) setMyShifts(r.shifts) })
    return () => { live = false }
  }, [entry, profile.id, today])

  const entryId = entry?.id
  useEffect(() => {
    if (!entryId) return undefined
    let live = true
    setList(null)
    setError(null)
    setDay(null)
    if (!changing) setTicked(new Set())
    callSwap('candidates', { entry_id: entryId, kind, request_id: request?.id }).then(async res => {
      if (!live) return
      if (!res.ok) { setError(res.error); setList({ candidates: [], unavailable: 0 }); return }
      const names = await fetchPeople(res.candidates.map(c => c.target_id))
      if (!live) return
      setPeople(names)
      setList(res)
      // From the roster's swap mode: the shifts already chosen there.
      if (!changing && kind === 'swap' && initialTicked?.length) {
        const wanted = new Set(initialTicked)
        setTicked(new Set(res.candidates.filter(c => wanted.has(c.target_entry_id)).map(keyOf)))
      }
      if (changing) {
        const current = new Set((request.targets || []).filter(t => t.status === 'pending').map(keyOf))
        setTicked(new Set(res.candidates.map(keyOf).filter(k => current.has(k))))
      }
    })
    return () => { live = false }
    // The request's own rows are read once, when the list arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entryId, kind])

  const candidates = useMemo(() => list?.candidates || [], [list])
  const selected = candidates.filter(c => ticked.has(keyOf(c)))
  const days = useMemo(() => [...new Set(candidates.map(c => c.date).filter(Boolean))].sort(), [candidates])
  const sortNow = day && sort === 'date' ? 'time' : sort
  const shown = useMemo(() => {
    const nameOf = c => fullName(people[c.target_id])
    const rows = candidates.filter(c => !day || c.date === day)
    if (sortNow === 'name') return [...rows].sort((a, b) => nameOf(a).localeCompare(nameOf(b)) || (a.date || '').localeCompare(b.date || ''))
    if (sortNow === 'time') return [...rows].sort((a, b) => (a.start || '').localeCompare(b.start || '') || (a.date || '').localeCompare(b.date || ''))
    return rows
  }, [candidates, day, sortNow, people])
  const askedPeople = new Set(selected.map(c => c.target_id)).size
  const needReason = reasonRequired({ kind, selected })
  const canSend = selected.length > 0 && (!needReason || reason.trim().length > 0) && !sending
  const groupWord = (list?.group || profile.swap_group) === 'junior' ? 'juniors' : 'seniors'
  const GroupWord = groupWord[0].toUpperCase() + groupWord.slice(1)

  function toggle(c) {
    setTicked(prev => {
      const next = new Set(prev)
      if (next.has(keyOf(c))) next.delete(keyOf(c)); else next.add(keyOf(c))
      return next
    })
  }

  async function send() {
    setSending(true)
    setError(null)
    const targets = selected.map(c => ({ target_id: c.target_id, target_entry_id: c.target_entry_id }))
    let res
    if (changing) {
      const pending = (request.targets || []).filter(t => t.status === 'pending')
      const offered = new Set(candidates.map(keyOf))
      const had = new Set(pending.map(keyOf))
      res = await callSwap('update_targets', {
        request_id: request.id,
        add: selected.filter(c => !had.has(keyOf(c))).map(c => ({ target_id: c.target_id, target_entry_id: c.target_entry_id })),
        withdraw: pending.filter(t => offered.has(keyOf(t)) && !ticked.has(keyOf(t))).map(t => t.id),
        reason: reason.trim(),
      })
    } else {
      res = await callSwap('create', { entry_id: entry.id, kind, targets, reason: reason.trim() })
    }
    setSending(false)
    if (!res.ok) { setError(res.error); return }
    onSent(changing ? `Request now sent to ${plural(askedPeople)}` : `Request sent to ${plural(askedPeople)}`, res.request_id)
  }

  // Step one, from the Swaps page: which of my shifts?
  if (!entry) {
    return (
      <Modal title="Request a swap" onClose={onClose} maxWidthClassName="md:max-w-[560px]" footer={<div className="-mx-3 -my-1 w-[calc(100%+1.5rem)] [&>div]:border-t-0 [&>div]:pt-0"><SheetFooter backLabel="Cancel" onBack={onClose} /></div>}>
        <p className="label-text mb-2">Which shift?</p>
        {myShifts === null && <p className="text-sm text-ink-muted">Loading your shifts…</p>}
        {myShifts?.length === 0 && <p className="text-sm text-ink-muted">You have no upcoming shifts on a published roster.</p>}
        <ul className="divide-y divide-slate-line overflow-hidden rounded-lg border border-slate-line">
          {(myShifts || []).map(s => (
            <li key={s.id}>
              <button type="button" onClick={() => setEntry(s)} className="flex min-h-[44px] w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-canvas-sunken">
                <span className="font-medium text-ink">{longDate(s.date)}</span>
                <span className="flex-shrink-0 text-xs text-ink-muted">{shiftTimes(s)} · {shiftKindLabel(s)}</span>
              </button>
            </li>
          ))}
        </ul>
      </Modal>
    )
  }

  const hours = shiftHours(entry)
  return (
    <Modal
      title={changing ? 'Change people' : 'Request a swap'}
      onClose={onClose}
      maxWidthClassName="md:max-w-[560px]"
      footer={(
        <div className="-mx-3 -my-1 w-[calc(100%+1.5rem)] [&>div]:border-t-0 [&>div]:pt-0"><SheetFooter
          actionLabel={sending ? 'Sending…' : `Send to ${plural(askedPeople)}`}
          onAction={send}
          actionDisabled={!canSend}
          backLabel="Back"
          onBack={givenEntry || changing ? onClose : () => { setEntry(null); setList(null) }}
        /></div>
      )}
    >
      <div className="space-y-4">
        <div>
          <p className="label-text">Your shift</p>
          <p className="text-sm font-semibold text-ink">{longDate(entry.date)}</p>
          <p className="text-xs text-ink-muted">{shiftTimes(entry)} · {shiftKindLabel(entry)}{hours ? ` · ${hours}h` : ''}</p>
        </div>

        {kind === 'swap' && candidates.length > 1 && (
          <div className="space-y-3">
            <div>
              <p className="label-text mb-1">Sort by</p>
              <div className="seg-track h-[36px] w-full" role="group" aria-label="Sort by">
                {SORTS.filter(([k]) => !(day && k === 'date')).map(([k, label]) => (
                  <button
                    key={k} type="button" onClick={() => setSort(k)} aria-pressed={sortNow === k}
                    className={`flex-1 rounded text-sm font-semibold transition-colors ${sortNow === k ? 'seg-on' : 'text-ink-light hover:bg-canvas-sunken'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {days.length > 1 && (
              <div>
                <p className="label-text mb-1">Day</p>
                <div className="flex items-start gap-1.5">
                  <button
                    type="button" onClick={() => setDay(null)} aria-pressed={day === null}
                    className={`flex w-12 flex-shrink-0 flex-col items-center rounded-lg border py-1 text-[10px] ${day === null ? 'border-accent bg-accent text-on-fill' : 'border-slate-line bg-canvas-raised text-ink-muted'}`}
                  >
                    Days
                    <span className={`text-sm font-semibold ${day === null ? 'text-on-fill' : 'text-ink'}`}>All</span>
                  </button>
                  <div className="min-w-0 flex-1"><DayStrip days={days} value={day} onChange={setDay} /></div>
                </div>
              </div>
            )}
          </div>
        )}

        <div>
          <p className="label-text mb-1.5">
            {kind === 'cover' ? `${GroupWord} who could cover · tick one or more` : `Shifts you could take${day ? ` on ${shortDate(day)}` : ''} · tick one or more`}
          </p>
          {list === null && <p className="text-sm text-ink-muted">Checking the roster…</p>}
          {list !== null && candidates.length === 0 && !error && (
            <p className="text-sm text-ink-muted">{kind === 'cover' ? 'Nobody is free to cover this shift.' : 'There is no shift you could swap this one for.'}</p>
          )}
          {shown.length > 0 && (
            <ul className="max-h-[38vh] divide-y divide-slate-line overflow-y-auto overscroll-contain rounded-lg border border-slate-line">
              {shown.map(c => {
                const person = people[c.target_id]
                const on = ticked.has(keyOf(c))
                return (
                  <li key={keyOf(c)} className="flex items-center hover:bg-canvas-sunken">
                    <label className="flex min-h-[44px] min-w-0 flex-1 cursor-pointer items-center gap-3 py-2 pl-3">
                      <input type="checkbox" checked={on} onChange={() => toggle(c)} className="h-4 w-4 flex-shrink-0 accent-[rgb(var(--color-accent))]" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-ink">
                          {kind === 'cover' ? nameAndCategory(person) : `${shortDate(c.date)} · ${shiftTimes(c)}`}
                        </span>
                        <span className="block truncate text-xs text-ink-muted">
                          {kind === 'cover'
                            ? `Off on ${shortDate(entry.date)} · ${c.hours_before} hours this month`
                            : `${nameAndCategory(person)} · ${c.hours}h`}
                        </span>
                      </span>
                    </label>
                    {kind === 'cover'
                      ? <span className="px-3"><Tag variant="status" tone="neutral">+{c.hours_after - c.hours_before}h</Tag></span>
                      : c.tier === 'admin'
                        ? <SwapRuleIcon findings={c.findings} context="ask" who={{ viewerId: profile.id, people }} label={`Needs admin approval: see why (${fullName(person)}, ${shortDate(c.date)})`} />
                        : (
                          <span role="img" aria-label="Swaps at once, no approval needed" title="Swaps at once" className="flex h-11 w-11 flex-shrink-0 items-center justify-center md:h-9 md:w-9">
                            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-success-bg text-success"><ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" /></span>
                          </span>
                        )}
                  </li>
                )
              })}
            </ul>
          )}
          {kind === 'swap' && candidates.length > 0 && (
            <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted" data-testid="swap-key">
              <span className="inline-flex items-center gap-1"><ThumbsUp className="h-3.5 w-3.5 text-success" aria-label="Thumbs up" />swaps as soon as they accept</span>
              <span className="inline-flex items-center gap-1"><Info className="h-3.5 w-3.5 text-flagAmber" aria-label="Info" />needs admin approval, tap to see why</span>
            </p>
          )}
          {list?.unavailable > 0 && (
            <p className="mt-1.5 text-xs text-ink-muted">
              {list.unavailable} other {list.unavailable === 1 ? groupWord.slice(0, -1) : groupWord} {list.unavailable === 1 ? 'is' : 'are'} not available for this shift.
            </p>
          )}
        </div>

        <div>
          <label htmlFor="swap-reason" className="label-text">
            Reason (seen by the colleagues you ask and by admin)
            {needReason && <span className="ml-1 font-normal text-ink-muted">· required, admin will need to approve</span>}
          </label>
          <textarea id="swap-reason" rows={2} value={reason} onChange={e => setReason(e.target.value)} required={needReason} maxLength={500} className="input-field mt-1" />
        </div>

        <p className="rounded-lg bg-accent-tint px-3 py-2 text-xs text-accent-dark">The first to accept gets the request. The others are told it is filled.</p>
        {error && <p role="alert" className="text-sm text-flagRed">{error}</p>}
      </div>
    </Modal>
  )
}
