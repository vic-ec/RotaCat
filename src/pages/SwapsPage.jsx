import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowLeftRight } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import PageHeader from '../components/PageHeader'
import PageTabs from '../components/PageTabs'
import SectionBar from '../components/SectionBar'
import RequestRow from '../components/RequestRow'
import NeedsReplyCard from '../components/swaps/NeedsReplyCard'
import ShiftLink from '../components/swaps/ShiftLink'
import SwapDetails from '../components/swaps/SwapDetails'
import SwapRequestSheet from '../components/swaps/SwapRequestSheet'
import SwapRuleTags from '../components/swaps/SwapRuleTags'
import SwapStatusTag from '../components/swaps/SwapStatusTag'
import { useIsDesktop } from '../lib/useIsDesktop'
import { useLiveRefresh } from '../lib/useLiveRefresh'
import { notifyBadgesChanged } from '../lib/navBadges'
import { todayStr, MONTH_ABBR } from '../lib/dateRange'
import { swapParticipantProblem } from '../lib/swapRules'
import {
  askedSummary, fetchSwapRequests, requestStatus, splitAdminSwaps, splitMySwaps, statusForViewer, surname,
} from '../lib/swapRequests'

const STATUS_FILTERS = [
  ['', 'Any status'], ['pending', 'Waiting for a reply'], ['awaiting_admin', 'Waiting for admin'], ['completed', 'Swapped'],
  ['admin_rejected', 'Declined by admin'], ['expired', 'Expired'], ['cancelled', 'Cancelled'],
]

const monthOf = r => (r.requester_entry?.date || r.created_at || '').slice(0, 7)
const monthLabel = m => `${MONTH_ABBR[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`

function Toast({ text, onDone }) {
  useEffect(() => {
    const t = setTimeout(onDone, 5000)
    return () => clearTimeout(t)
  }, [text, onDone])
  return (
    <div role="status" className="fixed bottom-[calc(70px+var(--tabbar-safe))] left-1/2 z-[60] w-[calc(100vw-2rem)] -translate-x-1/2 rounded-lg border border-[rgb(var(--color-toast-edge)/0.55)] bg-[rgb(var(--color-toast-bg))] px-4 py-2.5 text-sm text-[rgb(var(--color-toast-ink))] shadow-lg md:bottom-4 md:w-auto md:max-w-md">
      {text}
    </div>
  )
}

// One request as a row. `mode`: 'mine' (the viewer's own request), 'other'
// (the viewer was asked or won it), 'admin' (both names, both shifts).
function SwapRow({ request, mode, viewerId, selected, desktop, onOpen }) {
  const cover = request.kind === 'cover'
  const status = mode === 'other' ? statusForViewer(request, viewerId) : requestStatus(request)
  const name = mode === 'mine'
    ? <ShiftLink entry={request.requester_entry} doctorId={request.requester_id} />
    : mode === 'admin' && request.winner && !cover
      ? `${surname(request.requester)} and ${surname(request.winner)}`
      : `${surname(request.requester)} ${cover ? 'asks for cover' : 'asks to swap'}`
  const meta = mode === 'mine' ? askedSummary(request) : (
    <>
      <ShiftLink entry={request.requester_entry} doctorId={request.requester_id} />
      {request.target_entry && <> · <ShiftLink entry={request.target_entry} doctorId={request.target_id} /></>}
    </>
  )
  return (
    <div className={selected ? 'bg-canvas-sunken' : ''} aria-current={selected ? 'true' : undefined} data-testid="swap-row">
      <RequestRow
        person={mode === 'mine' ? (request.winner || request.targets?.[0]?.person) : request.requester}
        name={name} meta={meta}
        detail={mode === 'mine' || request.target_id ? null : askedSummary(request)}
        trailing={desktop ? <SwapStatusTag status={status} /> : null}
        onClick={onOpen}
      >
        {(!desktop || (mode === 'admin' && request.status === 'awaiting_admin')) && (
          <span className="flex flex-wrap gap-1">
            {!desktop && <SwapStatusTag status={status} />}
            {mode === 'admin' && request.status === 'awaiting_admin' && <SwapRuleTags findings={request.admin_reasons} kind={request.kind} />}
          </span>
        )}
      </RequestRow>
    </div>
  )
}

function Section({ label, items, startCollapsed = false, children }) {
  const [collapsed, setCollapsed] = useState(startCollapsed)
  if (items.length === 0) return null
  return (
    <section>
      <SectionBar label={label} count={items.length} collapsed={collapsed} onToggle={() => setCollapsed(c => !c)} />
      {!collapsed && <div className="mt-2">{children}</div>}
    </section>
  )
}

export default function SwapsPage() {
  const { profile, isAdmin } = useAuth()
  const desktop = useIsDesktop(768)
  const [params, setParams] = useSearchParams()
  const [requests, setRequests] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [tab, setTab] = useState(isAdmin ? 'approval' : 'mine')
  const [statusFilter, setStatusFilter] = useState('')
  const [monthFilter, setMonthFilter] = useState('')
  const [sheet, setSheet] = useState(null) // { request? } while the request sheet is open
  const [toast, setToast] = useState(null)
  const canSwap = swapParticipantProblem(profile) === null
  const selectedId = params.get('request')

  const load = useCallback(async () => {
    const { requests: rows, error } = await fetchSwapRequests()
    setLoadError(error)
    if (!error) setRequests(rows)
  }, [])
  useEffect(() => { load() }, [load])
  useLiveRefresh(load)

  const open = useCallback(id => {
    setParams(prev => {
      const next = new URLSearchParams(prev)
      if (id) next.set('request', id); else next.delete('request')
      return next
    }, { replace: true })
  }, [setParams])
  const clearToast = useCallback(() => setToast(null), [])

  const mine = useMemo(() => splitMySwaps(requests, profile.id), [requests, profile.id])
  const admin = useMemo(() => splitAdminSwaps(requests), [requests])
  const months = useMemo(() => [...new Set((requests || []).map(monthOf).filter(Boolean))].sort().reverse(), [requests])
  const selected = (requests || []).find(r => r.id === selectedId) || null

  function changed(message) {
    load()
    notifyBadgesChanged()
    if (message) { setToast(message); open(null) }
  }

  const row = (r, mode) => <SwapRow key={r.id} request={r} mode={mode} viewerId={profile.id} selected={r.id === selectedId} desktop={desktop && !selectedId} onOpen={() => open(r.id)} />
  const listOf = (items, mode) => <div className="card divide-y divide-slate-line overflow-hidden p-0">{items.map(r => row(r, typeof mode === 'function' ? mode(r) : mode))}</div>
  const requestButton = (
    <button type="button" className="btn-primary mt-3 inline-flex items-center gap-2" onClick={() => setSheet({})}>
      <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />Request a swap
    </button>
  )

  const myCount = mine.needsReply.length + mine.mine.length + mine.history.length
  const mySections = (
    <div className="space-y-5">
      {myCount === 0 && (
        <div className="py-8 text-center">
          <p className="text-sm text-ink-muted">No swap requests yet</p>
          {canSwap && requestButton}
        </div>
      )}
      <Section label="Needs your reply" items={mine.needsReply}>
        <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(100%,320px),1fr))]">
          {mine.needsReply.map(r => <NeedsReplyCard key={r.id} request={r} viewerId={profile.id} onOpen={() => open(r.id)} />)}
        </div>
      </Section>
      <Section label="My requests" items={mine.mine}>{listOf(mine.mine, 'mine')}</Section>
      <Section label="History" items={mine.history} startCollapsed={!desktop}>
        {listOf(mine.history, r => (r.requester_id === profile.id ? 'mine' : 'other'))}
      </Section>
    </div>
  )

  const allFiltered = admin.all.filter(r => (!statusFilter || r.status === statusFilter) && (!monthFilter || monthOf(r) === monthFilter))
  const empty = text => <p className="py-8 text-center text-sm text-ink-muted">{text}</p>

  return (
    <div className={selected && !sheet ? 'w-full max-w-4xl xl:pr-[536px] 2xl:mx-auto 2xl:max-w-none 2xl:pl-0' : 'mx-auto w-full max-w-4xl'}>
      <PageHeader title="Swaps" action={canSwap ? { label: 'Request a swap', icon: <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />, onClick: () => setSheet({}) } : undefined} />
      {loadError && <p role="alert" className="mb-4 text-sm text-flagRed">Swap requests could not be loaded. {loadError}</p>}
      {requests === null && !loadError && <p className="text-sm text-ink-muted">Loading…</p>}

      {requests !== null && !isAdmin && (canSwap || myCount > 0 ? mySections : empty('Swaps are for rostered doctors.'))}

      {requests !== null && isAdmin && (
        <>
          <PageTabs
            ariaLabel="Swaps"
            active={tab}
            onChange={setTab}
            tabs={[
              { key: 'approval', label: `For approval · ${admin.approval.length}`, badge: admin.approval.length, badgeColor: 'red' },
              { key: 'progress', label: `In progress · ${admin.progress.length}` },
              { key: 'all', label: 'All swaps' },
              ...(canSwap || myCount > 0 ? [{ key: 'mine', label: 'My swaps', badge: mine.needsReply.length }] : []),
            ]}
          />
          <div className="mt-4">
            {tab === 'approval' && (
              <>
                {admin.approval.length === 0 ? empty('Nothing is waiting for approval.') : listOf(admin.approval, 'admin')}
                <p className="mt-3 text-xs text-ink-muted">Swaps that break no rule are applied automatically. You are told, and they appear under All swaps.</p>
              </>
            )}
            {tab === 'progress' && (admin.progress.length === 0 ? empty('No request is waiting for a colleague to reply.') : listOf(admin.progress, 'admin'))}
            {tab === 'all' && (
              <>
                <div className="mb-3 flex flex-wrap gap-2">
                  <select aria-label="Status" value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className="input-field w-auto">
                    {STATUS_FILTERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                  <select aria-label="Month" value={monthFilter} onChange={e => setMonthFilter(e.target.value)} className="input-field w-auto">
                    <option value="">Any month</option>
                    {months.map(m => <option key={m} value={m}>{monthLabel(m)}</option>)}
                  </select>
                </div>
                {allFiltered.length === 0 ? empty('No swap requests yet') : listOf(allFiltered, 'admin')}
              </>
            )}
            {tab === 'mine' && mySections}
          </div>
        </>
      )}

      {selected && !sheet && (
        <SwapDetails
          key={selected.id}
          request={selected} viewer={profile} isAdmin={isAdmin}
          onClose={() => open(null)} onChanged={changed}
          onChangePeople={r => setSheet({ request: r })}
        />
      )}
      {sheet && (
        <SwapRequestSheet
          profile={profile} today={todayStr()} request={sheet.request || null}
          onClose={() => setSheet(null)}
          onSent={message => { setSheet(null); open(null); changed(null); setToast(message) }}
        />
      )}
      {toast && <Toast text={toast} onDone={clearToast} />}
    </div>
  )
}
