import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowLeftRight, Eye } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import PageHeader from '../components/PageHeader'
import PageTabs from '../components/PageTabs'
import SectionBar from '../components/SectionBar'
import RequestRow from '../components/RequestRow'
import SelectMenu from '../components/SelectMenu'
import NeedsReplyCard from '../components/swaps/NeedsReplyCard'
import ShiftLink from '../components/swaps/ShiftLink'
import SwapDetails from '../components/swaps/SwapDetails'
import SwapRequestSheet from '../components/swaps/SwapRequestSheet'
import SwapRuleTags from '../components/swaps/SwapRuleTags'
import SwapStatusTag from '../components/swaps/SwapStatusTag'
import { useIsDesktop } from '../lib/useIsDesktop'
import { useLiveRefresh } from '../lib/useLiveRefresh'
import { notifyBadgesChanged } from '../lib/navBadges'
import { todayStr } from '../lib/dateRange'
import { swapParticipantProblem } from '../lib/swapRules'
import {
  askedSummary, fetchSwapRequests, findingsFor, fullName, peopleOf, nameAndCategory, requestStatus, splitAdminSwaps, splitMySwaps, statusForViewer,
} from '../lib/swapRequests'

const STATUS_FILTERS = [
  ['', 'Any status'], ['pending', 'Waiting for a reply'], ['awaiting_admin', 'Waiting for admin'], ['completed', 'Swapped'],
  ['admin_rejected', 'Declined by admin'], ['expired', 'Expired'], ['cancelled', 'Cancelled'],
]

const monthOf = r => (r.requester_entry?.date || r.created_at || '').slice(0, 7)
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const monthLabel = m => `${MONTH_NAMES[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`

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
function SwapRow({ request, mode, viewerId, selected, onOpen, desktop }) {
  const cover = request.kind === 'cover'
  const status = mode === 'other' ? statusForViewer(request, viewerId) : requestStatus(request)
  const name = mode === 'mine'
    ? <ShiftLink entry={request.requester_entry} doctorId={request.requester_id} />
    : mode === 'admin' && request.winner && !cover
      ? `${nameAndCategory(request.requester)} and ${nameAndCategory(request.winner)}`
      : `${fullName(request.requester)} ${cover ? 'asks for cover' : 'asks to swap'}`
  const meta = mode === 'mine' ? askedSummary(request) : (
    <>
      <ShiftLink entry={request.requester_entry} doctorId={request.requester_id} />
      {request.target_entry && <> · <ShiftLink entry={request.target_entry} doctorId={request.target_id} /></>}
    </>
  )
  return (
    <div className={selected ? 'bg-canvas-sunken' : ''} aria-current={selected ? 'true' : undefined} data-testid="swap-row">
      <RequestRow
        avatar={false}
        name={name} meta={meta}
        detail={mode === 'mine' || request.target_id ? null : askedSummary(request)}
        trailing={desktop ? <span className="ml-2 mr-1 flex-shrink-0"><SwapStatusTag status={status} /></span> : null}
        actions={[{ icon: <Eye className="h-4 w-4" />, title: mode === 'admin' && request.status === 'awaiting_admin' ? 'Review' : 'View', label: `${mode === 'admin' && request.status === 'awaiting_admin' ? 'Review' : 'View'} the request from ${fullName(request.requester)}`, onClick: onOpen }]}
        onClick={onOpen}
      >
        {/* On a phone the status sits under the lines, so the names keep the row's width. */}
        <span className="flex flex-wrap items-center gap-1.5">
          {!desktop && <SwapStatusTag status={status} />}
          {request.status === 'awaiting_admin' && (mode === 'admin' || mode === 'mine') && (
            <SwapRuleTags findings={findingsFor(request.admin_reasons, viewerId, mode === 'admin')} kind={request.kind} context={mode === 'admin' ? 'admin' : 'waiting'} who={{ viewerId, people: peopleOf(request), admin: mode === 'admin' }} />
          )}
        </span>
      </RequestRow>
    </div>
  )
}

// A collapsible section under the app's standard bar. With `empty`, the
// section shows even with nothing in it, as a card that says so.
function Section({ label, items, count = items.length, startCollapsed = false, empty = null, children }) {
  const [collapsed, setCollapsed] = useState(startCollapsed)
  if (items.length === 0 && !empty) return null
  return (
    <section>
      <SectionBar label={label} count={count} collapsed={collapsed} onToggle={() => setCollapsed(c => !c)} className="mb-2" />
      {!collapsed && (items.length === 0 ? <div className="card p-10 text-center text-sm text-ink-muted">{empty}</div> : children)}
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
  const selected = (requests || []).find(r => r.id === selectedId) || null

  function changed(message) {
    load()
    notifyBadgesChanged()
    if (message) { setToast(message); open(null) }
  }

  const row = (r, mode) => <SwapRow key={r.id} request={r} mode={mode} viewerId={profile.id} selected={r.id === selectedId} onOpen={() => open(r.id)} desktop={desktop} />
  const listOf = (items, mode) => <div className="card divide-y divide-slate-line overflow-hidden">{items.map(r => row(r, typeof mode === 'function' ? mode(r) : mode))}</div>
  const requestButton = (
    <button type="button" className="btn-primary mt-3 inline-flex items-center gap-2" onClick={() => setSheet({})}>
      <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />Request swap
    </button>
  )

  // The one column width the app's request lists use (Leave's Requests
  // tab); the review drawer opens over the space to its right.
  const column = 'mx-auto md:max-w-2xl'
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

  const allFiltered = admin.all.filter(r => !statusFilter || r.status === statusFilter)
  const allMonths = [...new Set(allFiltered.map(monthOf).filter(Boolean))].sort().reverse()
  const empty = text => <div className="card p-10 text-center text-sm text-ink-muted">{text}</div>
  const swapsWord = n => `${n} ${n === 1 ? 'swap' : 'swaps'}`

  return (
    <div className="mx-auto w-full max-w-7xl">
      <PageHeader title="Swaps" action={canSwap ? { label: 'Request swap', showLabel: true, icon: <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />, onClick: () => setSheet({}) } : undefined} />
      {loadError && <p role="alert" className="mb-4 text-sm text-flagRed">Swap requests could not be loaded. {loadError}</p>}
      {requests === null && !loadError && <p className="text-sm text-ink-muted">Loading…</p>}

      {requests !== null && !isAdmin && <div className={column}>{canSwap || myCount > 0 ? mySections : empty('Swaps are for rostered doctors.')}</div>}

      {requests !== null && isAdmin && (
        <>
          <PageTabs
            ariaLabel="Swaps"
            active={tab}
            onChange={setTab}
            tabs={[
              { key: 'approval', label: 'For approval', badge: admin.approval.length, badgeColor: 'red' },
              { key: 'progress', label: 'In progress', badge: admin.progress.length },
              { key: 'all', label: 'All swaps' },
              ...(canSwap || myCount > 0 ? [{ key: 'mine', label: 'My swaps', badge: mine.needsReply.length }] : []),
            ]}
          />
          <div className={`mt-4 ${column}`}>
            {tab === 'approval' && (
              <>
                <Section label="Waiting for your decision" items={admin.approval} empty="Nothing is waiting for approval.">{listOf(admin.approval, 'admin')}</Section>
                <p className="mt-3 text-xs text-ink-muted">Swaps that break no rule are applied automatically. You are told, and they appear under All swaps.</p>
              </>
            )}
            {tab === 'progress' && (
              <Section label="Waiting for a colleague" items={admin.progress} empty="No request is waiting for a colleague to reply.">{listOf(admin.progress, 'admin')}</Section>
            )}
            {tab === 'all' && (
              <>
                <div className="mb-4 w-56 max-w-full">
                  <SelectMenu value={statusFilter} onChange={setStatusFilter} options={STATUS_FILTERS.map(([value, label]) => ({ value, label }))} />
                </div>
                {allFiltered.length === 0 && empty(statusFilter ? 'No swaps with that status.' : 'No swap requests yet')}
                <div className="space-y-3">
                  {allMonths.map(m => {
                    const rows = allFiltered.filter(r => monthOf(r) === m)
                    return <Section key={m} label={monthLabel(m)} items={rows} count={swapsWord(rows.length)}>{listOf(rows, 'admin')}</Section>
                  })}
                </div>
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
