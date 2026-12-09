import LeaveTypeIcon from './LeaveTypeIcon'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ChevronLeft, CalendarArrowDown, CalendarArrowUp, CalendarSearch, Check, Grid2x2Check, ListFilter, X } from 'lucide-react'
import RequestRow from './RequestRow'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import Tag from './Tag'
import Toolbar from './Toolbar'
import RequestReviewDrawer from './RequestReviewDrawer'
import LeaveRequestSummary from './LeaveRequestSummary'
import CapacityAssessment from './CapacityAssessment'
import AffectedLeaveList from './AffectedLeaveList'
import LeaveRequestDecisionFooter from './LeaveRequestDecisionFooter'
import FloatingActionMenu from './FloatingActionMenu'
import ApprovedLeaveSection from './ApprovedLeaveSection'
import SectionBar from './SectionBar'
import ExpandAllButton from './ExpandAllButton'
import { allSectionsCollapsed } from '../lib/collapsibleSections'
import { getApprovalWarnings, approveLeaveRequest, rejectLeaveRequest } from '../lib/leaveApprovals'
import { LEAVE_TYPE_OPTIONS, fetchAffectedLeaveForRequest } from '../lib/leaveRequests'
import { datesInRange, formatTimestampDate } from '../lib/dateRange'
import { REVIEW_STATUS_LABELS } from '../lib/statusLabels'

const LEAVE_TYPE_LABELS = Object.fromEntries(LEAVE_TYPE_OPTIONS.map(o => [o.value, o.label]))

// The planner a request is shown on: annual leave on the Annual Leave
// planner, a weekend off on the Weekend planner, every other type on the
// Special Leave planner.
function plannerNameFor(leaveType) {
  if (leaveType === 'annual') return 'Annual Leave'
  if (leaveType === 'weekend_exception') return 'Weekend'
  return 'Special Leave'
}

const CATEGORY_LABELS = {
  MO:         'Medical Officer',
  Registrar:  'Registrar',
  COSMO:      'COSMO',
  COSMOPsych: 'COSMO (Psych)',
  Intern:     'Intern',
  Consultant: 'Consultant',
  Locum:      'Locum',
}

function hasWarnings(w) {
  return Boolean(w) && (w.supervisionBreaches.length > 0 || w.balanceWarnings.length > 0 || Boolean(w.hourCeilingWarning) || Boolean(w.capacityWarning))
}

// One row of the pending-requests list: the Staff queues' own row shape
// (RequestRow) — avatar, name over category, icon actions. Tapping the
// row opens the review drawer. The approve icon decides on the spot only
// when there is nothing to weigh; an overbooked request, or one with
// warnings, opens the drawer instead so the gate there still applies.
// Reject always goes through the drawer, where a reason is required.
function LeaveRequestRow({ request, categoryLabel, leaveTypeLabel, fullName, onOpen, onViewCalendar, onApprove, onReject, disabled }) {
  const submittedDate = request.created_at?.slice(0, 10).split('-').reverse().join('-')
  const submittedTime = request.created_at?.slice(11, 16)
  const meta = [categoryLabel, `${leaveTypeLabel} request, submitted ${submittedDate} · ${submittedTime}`].filter(Boolean).join(' · ')
  return (
    <RequestRow
      person={{ id: request.profile_id, ...request.profiles }}
      name={fullName}
      meta={(
        <>
          <LeaveTypeIcon leaveType={request.leave_type} variant="bare" size="sm" className="mr-1 inline-block align-[-2px]" />
          {meta}
          {request.over_capacity && <Tag variant="status" tone="danger" className="ml-1.5">Overbooked</Tag>}
        </>
      )}
      onClick={onOpen}
      actions={[
        { icon: <CalendarSearch className="h-4 w-4" />, title: 'View Calendar', label: 'View Calendar', onClick: onViewCalendar },
        { icon: <Check className="h-4 w-4" />, title: 'Approve', label: `Approve ${fullName}'s request`, tone: 'success', onClick: onApprove, disabled },
        { icon: <X className="h-4 w-4" />, title: 'Reject', label: `Reject ${fullName}'s request`, tone: 'danger', onClick: onReject, disabled },
      ]}
    />
  )
}

// Rejecting here requires a reason — unlike the bulk-reject action above
// the list, which stays reason-optional.
//
// The tap-to-open detail drawer for one pending request — built on
// RequestReviewDrawer (persistent right-side panel, list stays visible
// beside it; see that component for why this replaced the old centered
// Modal). Content follows the redesign's decision-focused hierarchy: 1)
// identity/status (drawer header), 2) requested period
// (LeaveRequestSummary), 3) capacity assessment (CapacityAssessment), 4)
// who else is affected (AffectedLeaveList), 5) the approve/decline decision
// (LeaveRequestDecisionFooter, sticky).
function LeaveRequestDetailPanel({
  request, fullName, categoryLabel, leaveTypeLabel, submittedDate, submittedTime, publicHolidayFrom, publicHolidayTo, totalDays, annualLeaveDays,
  warnings, warned, warningsLoading, capacityPreview, capacityLoading, capacityError, affectedEntries, affectedLoading,
  onClose, onOpenCalendar,
  rejecting, rejectNotes, onRejectNotesChange, onRejectStart, onRejectCancel, onRejectConfirm,
  approveLabel, onApprove, isActioning,
}) {
  const emptyAffectedMessage = request.leave_type === 'annual' && capacityPreview
    ? 'No overlapping leave in this pool.'
    : 'No overlapping leave in this period.'

  return (
    <RequestReviewDrawer
      title={`${leaveTypeLabel} request`}
      statusTag={(
        <>
          <Tag variant="status" tone="warning">{REVIEW_STATUS_LABELS.pending}</Tag>
          {request.over_capacity && <Tag variant="status" tone="danger" className="ml-2">Overbooked</Tag>}
        </>
      )}
      meta={`Submitted ${submittedDate} · ${submittedTime}`}
      onClose={onClose}
      footer={
        <LeaveRequestDecisionFooter
          rejecting={rejecting}
          rejectNotes={rejectNotes}
          onRejectCancel={onRejectCancel}
          onRejectConfirm={onRejectConfirm}
          approveLabel={approveLabel}
          onApprove={onApprove}
          onDeclineStart={onRejectStart}
          isActioning={isActioning}
          approveDisabled={isActioning || warningsLoading}
        />
      }
    >
      <div className="space-y-5">
        <LeaveRequestSummary
          request={request}
          fullName={fullName}
          categoryLabel={categoryLabel}
          totalDays={totalDays}
          annualLeaveDays={annualLeaveDays}
          publicHolidayFrom={publicHolidayFrom}
          publicHolidayTo={publicHolidayTo}
        />

        <CapacityAssessment
          capacityPreview={capacityPreview}
          capacityLoading={capacityLoading}
          capacityError={capacityError}
          warnings={warnings}
          warned={warned}
          warningsLoading={warningsLoading}
        />

        <AffectedLeaveList
          entries={affectedEntries || []}
          loading={affectedLoading}
          emptyMessage={emptyAffectedMessage}
        />

        {request.notes && (
          <div>
            <p className="label-text">Note from doctor</p>
            <p className="text-sm italic text-ink-light">&quot;{request.notes}&quot;</p>
          </div>
        )}

        {/* The doctor changed the request after sending it: what is shown
            here is the latest version. */}
        {request.edited_at && (
          <p className="text-xs text-ink-muted" data-testid="request-edited">Edited by the doctor on {formatTimestampDate(request.edited_at)}</p>
        )}

        {/* Ways out to the wider picture, left-aligned under the request:
            the request on its planner (opens on its first day) and the
            doctor's year — the same page and icon as My Year. Above the
            decline box, so that box stays next to Decline. */}
        <div className="flex flex-col items-start gap-3 border-t border-slate-line pt-4">
          <button
            type="button"
            onClick={onOpenCalendar}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline"
          >
            <CalendarSearch className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
            View {request.profiles?.name || request.profiles?.surname || 'their'}’s request in the {plannerNameFor(request.leave_type)} planner
          </button>
          {/* The same line as the one above the links, between them. */}
          <div className="w-full border-t border-slate-line" aria-hidden="true" />
          <Link
            to={`/my-year/${request.profile_id}`}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline"
          >
            <Grid2x2Check className="h-4 w-4 flex-shrink-0" aria-hidden="true" /> View {request.profiles?.name || request.profiles?.surname || 'their'}’s Year
          </Link>
        </div>

        {rejecting && (
          <div className="space-y-1.5">
            <label htmlFor="rejectNotes" className="label-text">Reason for declining</label>
            <textarea
              id="rejectNotes"
              value={rejectNotes}
              onChange={e => onRejectNotesChange(e.target.value)}
              placeholder="Required — visible to the doctor…"
              rows={3}
              // The box appears only once Decline is chosen, so focusing
              // it on mount lands the admin in it with the accent ring
              // (the same highlight the login fields get) — no second tap.
              autoFocus
              className="input-field w-full"
            />
          </div>
        )}
      </div>
    </RequestReviewDrawer>
  )
}

// The admin approval inbox — every pending leave_requests row, of any leave
// type. onBack, when given, renders a small "return to where you opened
// this from" link above the queue — LeavePlannerPage.jsx wires this
// whenever the visitor arrived via a planner's own "View requests" link
// (not when they picked the Requests tab directly from the top nav),
// passing backLabel to name that specific planner.
export default function LeaveApprovalQueue({ onBack, backLabel = 'Planners' }) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [requests, setRequests] = useState([])
  const [loading, setLoading] = useState(true)
  const [warningsById, setWarningsById] = useState({})
  const [publicHolidayDates, setPublicHolidayDates] = useState(new Set())
  const [confirmingApproveId, setConfirmingApproveId] = useState(null)
  const [rejectingId, setRejectingId] = useState(null)
  const [rejectNotes, setRejectNotes] = useState('')
  const [actioningId, setActioningId] = useState(null)
  const [error, setError] = useState('')
  // 'asc' = oldest first (the server's own default order), 'desc' = newest first.
  const [sortDirection, setSortDirection] = useState('asc')
  const [searchQuery, setSearchQuery] = useState('')
  const [leaveTypeFilter, setLeaveTypeFilter] = useState('all')
  // The request whose review drawer is open, if any. In the address
  // (`request=<id>`) rather than plain state, so leaving for a planner or a
  // doctor's year and coming back — by BackToRequestLink, the app's own
  // back, or the phone's back gesture — reopens the same request.
  const [searchParams, setSearchParams] = useSearchParams()
  const expandedId = searchParams.get('request')
  function setExpandedId(id) {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev)
      if (id) next.set('request', id)
      else next.delete('request')
      return next
    }, { replace: true })
  }
  // Set when the address names a request that is no longer pending (it was
  // approved or declined meanwhile), so the admin isn't left wondering why
  // no drawer opened.
  const [goneNotice, setGoneNotice] = useState(false)
  // Which sections are folded, keyed by section: Pending open, Approved
  // folded until wanted. Lives here, not in each section, so the page can
  // offer Expand all once every section on screen is folded (as Staff
  // List does).
  const [collapsedSections, setCollapsedSections] = useState({ approved: true })
  const [approvedRowCount, setApprovedRowCount] = useState(0)
  const toggleSection = key => setCollapsedSections(prev => ({ ...prev, [key]: !prev[key] }))
  const sectionsOnScreen = [{ key: 'pending' }, ...(approvedRowCount > 0 ? [{ key: 'approved' }] : [])]
  const allCollapsed = allSectionsCollapsed(sectionsOnScreen, collapsedSections)
  // Per-request "who else is already away" list, fetched lazily the first
  // time its drawer opens (undefined = not fetched yet). The capacity gauge
  // needs no fetch of its own: it reads the same live capacity re-check
  // getApprovalWarnings already ran for every row (warnings.capacity).
  const [affectedByRequestId, setAffectedByRequestId] = useState({})

  useEffect(() => { loadQueue() }, [])
  useEffect(() => {
    if (loading || !expandedId) return
    if (!requests.some(r => r.id === expandedId)) {
      setGoneNotice(true)
      setExpandedId(null)
    }
  }, [loading, expandedId, requests]) // eslint-disable-line react-hooks/exhaustive-deps -- setExpandedId is redefined every render

  useEffect(() => {
    if (!expandedId) return
    const request = requests.find(r => r.id === expandedId)
    if (!request || affectedByRequestId[expandedId] !== undefined) return
    let cancelled = false
    fetchAffectedLeaveForRequest({
      dateFrom: request.date_from,
      dateTo: request.date_to,
      leaveType: request.leave_type,
      category: request.profiles?.category,
      contractType: request.profiles?.contract_type,
      profileId: request.profile_id,
    }).then(entries => { if (!cancelled) setAffectedByRequestId(prev => ({ ...prev, [expandedId]: entries })) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- requests/affectedByRequestId read via closure; re-running once they change would refetch in a loop
  }, [expandedId])

  async function loadQueue() {
    setLoading(true)
    setError('')
    const [queueRes, phRes] = await Promise.all([
      supabase
        .from('leave_requests')
        .select('*, profiles!leave_requests_profile_id_fkey(name, surname, category, contract_type, avatar_url, color_code, pattern_type)')
        .eq('status', 'pending')
        .order('created_at', { ascending: true }),
      supabase.from('public_holidays').select('date'),
    ])
    if (queueRes.error) { setError(queueRes.error.message); setLoading(false); return }
    const data = queueRes.data || []
    setRequests(data)
    setWarningsById({})
    setPublicHolidayDates(new Set((phRes.data || []).map(ph => ph.date)))
    setLoading(false)

    const warningEntries = await Promise.all(
      data.map(async r => [r.id, await getApprovalWarnings(r)])
    )
    setWarningsById(Object.fromEntries(warningEntries))
  }

  // "View Calendar" opens the planner the request belongs to, on the
  // request's FIRST day (date_from). Annual leave: the Annual planner's
  // month workspace with that date's review modal pre-opened (its data is
  // scoped to leave_type='annual'). Weekend exceptions: the Weekend
  // planner's month view for that month, whose Selected month panel lists
  // them (the Special planner excludes them). Every other type: the Special
  // planner's month workspace with the first day selected, so its Selected
  // day card lists the request (pending or approved).
  //
  // Every route also carries `fromRequest`/`fromRequestName`, which the
  // planner reads to show "‹ Back to <name>'s request" (BackToRequestLink).
  function openInCalendar(request) {
    const [year, month] = request.date_from.split('-')
    const firstName = request.profiles?.name || request.profiles?.surname || ''
    const back = `&fromRequest=${encodeURIComponent(request.id)}${firstName ? `&fromRequestName=${encodeURIComponent(firstName)}` : ''}`
    if (request.leave_type === 'annual') {
      navigate(`/leave?tab=planners&sub=annual&month=${year}-${month}&highlight=${request.date_from}${back}`)
    } else if (request.leave_type === 'weekend_exception') {
      navigate(`/leave?tab=planners&sub=weekends&wyear=${year}&wview=month&wmonth=${Number(month)}${back}`)
    } else {
      navigate(`/leave?tab=planners&sub=special&syear=${year}&sview=workspace&smonth=${Number(month)}&sday=${request.date_from}${back}`)
    }
  }

  async function approve(request) {
    setActioningId(request.id)
    try {
      await approveLeaveRequest(request, user.id)
    } catch (err) {
      setError(err.message)
      setActioningId(null)
      return
    }
    setConfirmingApproveId(null)
    setRequests(rs => rs.filter(r => r.id !== request.id))
    setActioningId(null)
  }

  async function reject(request) {
    setActioningId(request.id)
    try {
      await rejectLeaveRequest(request, user.id, rejectNotes)
    } catch (err) {
      setError(err.message)
      setActioningId(null)
      return
    }
    setRejectingId(null)
    setRejectNotes('')
    setRequests(rs => rs.filter(r => r.id !== request.id))
    setActioningId(null)
  }

  function closePanel() {
    setExpandedId(null)
    setRejectingId(null)
    setRejectNotes('')
    setConfirmingApproveId(null)
  }

  const filteredRequests = requests.filter(r => {
    if (leaveTypeFilter !== 'all' && r.leave_type !== leaveTypeFilter) return false
    if (searchQuery) {
      const q = searchQuery.trim().toLowerCase()
      const fullName = `${r.profiles?.surname || ''} ${r.profiles?.name || ''}`.toLowerCase()
      if (!fullName.includes(q)) return false
    }
    return true
  })
  const displayedRequests = sortDirection === 'asc' ? filteredRequests : [...filteredRequests].reverse()
  const filtersActive = Boolean(searchQuery) || leaveTypeFilter !== 'all'

  const backLink = (
    <>
      {onBack && (
        <button type="button" onClick={onBack} className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-ink-light hover:text-ink">
          <ChevronLeft className="h-4 w-4" /> {backLabel}
        </button>
      )}
      {goneNotice && (
        <p role="status" className="mb-4 flex items-start justify-between gap-2 rounded-lg bg-canvas-sunken px-3 py-2 text-sm text-ink-light">
          That request is no longer pending. It may already have been approved or declined.
          <button type="button" onClick={() => setGoneNotice(false)} aria-label="Dismiss" className="flex-shrink-0 text-ink-muted hover:text-ink">
            <X className="h-4 w-4" />
          </button>
        </p>
      )}
    </>
  )

  if (loading) return <>{backLink}<p className="text-sm text-ink-muted">Loading pending requests…</p></>
  if (error) return <>{backLink}<p className="text-sm text-flagRed">{error}</p></>
  if (requests.length === 0) return <>{backLink}<p className="text-sm text-ink-muted">No pending leave requests.</p></>

  const expandedRequest = requests.find(r => r.id === expandedId) || null
  const expandedWarnings = expandedRequest ? warningsById[expandedRequest.id] : undefined
  const expandedWarningsLoading = Boolean(expandedRequest) && expandedWarnings === undefined
  const expandedWarned = hasWarnings(expandedWarnings)
  // The gauge counts this request in: the reading's `taken` is the other
  // doctors on the worst day, and this request is the +1 (see SlotGauge).
  const expandedCapacityReading = expandedWarnings?.capacity ?? null
  const expandedCapacityPreview = expandedCapacityReading
    ? { ...expandedCapacityReading, taken: expandedCapacityReading.taken + 1, atCapacity: expandedCapacityReading.taken + 1 >= expandedCapacityReading.max }
    : null
  const expandedCapacityLoading = Boolean(expandedRequest) && expandedRequest.leave_type === 'annual' && expandedWarningsLoading
  const expandedCapacityError = expandedWarnings?.capacityError ?? null
  const expandedAffectedEntries = expandedRequest ? affectedByRequestId[expandedRequest.id] : undefined
  const expandedAffectedLoading = Boolean(expandedRequest) && expandedAffectedEntries === undefined
  // A full capacity gauge is as much a reason to pause as a Tier-2 warning
  // — folded into the same "needs a second click" gate so approving into
  // an at-capacity pool isn't a single accidental tap. A genuine breach
  // (the live re-check says the pool would be OVER its limit) asks for the
  // explicit "Approve as overbooked" instead; approval stays possible.
  const expandedOverbooked = Boolean(expandedWarnings?.capacityWarning)
  const expandedNeedsConfirm = expandedWarned || Boolean(expandedCapacityPreview?.atCapacity)
  const expandedConfirming = Boolean(expandedRequest) && confirmingApproveId === expandedRequest.id
  const expandedApproveLabel = expandedOverbooked
    ? (expandedConfirming ? 'Confirm overbooked approval' : 'Approve as overbooked')
    : expandedNeedsConfirm ? (expandedConfirming ? 'Confirm approval' : 'Approve anyway') : 'Approve'
  const expandedIsActioning = Boolean(expandedRequest) && actioningId === expandedRequest.id
  const expandedRejecting = Boolean(expandedRequest) && rejectingId === expandedRequest.id

  return (
    <div>
      {backLink}

      {(() => {
        const sortFacets = [{
          key: 'sort',
          icon: sortDirection === 'desc' ? <CalendarArrowUp className="h-4 w-4" /> : <CalendarArrowDown className="h-4 w-4" />,
          label: 'Sort',
          value: sortDirection, onChange: setSortDirection,
          options: [{ value: 'asc', label: 'Oldest first' }, { value: 'desc', label: 'Newest first' }],
          isActive: sortDirection !== 'asc',
        }]
        const filterFacets = [{
          key: 'filter', icon: <ListFilter className="h-4 w-4" />, label: 'Filter',
          value: leaveTypeFilter, onChange: setLeaveTypeFilter,
          options: [{ value: 'all', label: 'All leave types' }, ...LEAVE_TYPE_OPTIONS],
          isActive: leaveTypeFilter !== 'all',
        }]
        const onClearAll = () => { setSearchQuery(''); setLeaveTypeFilter('all') }
        return (
          <>
            {/* Below `md` this row is replaced by the Toolbar FAB (§15);
                `md:` and up keeps the existing inline row untouched. */}
            <div className="hidden md:block">
              <Toolbar
                className="mb-4"
                searchValue={searchQuery}
                onSearchChange={setSearchQuery}
                searchPlaceholder="Search by surname or first name…"
                sortFacets={sortFacets}
                filterFacets={filterFacets}
                mobileMode="inline"
                active={filtersActive}
                onClearAll={onClearAll}
              />
            </div>
            <FloatingActionMenu
              search={{ value: searchQuery, onChange: setSearchQuery, placeholder: 'Search by surname or first name…' }}
              sort={{ facets: sortFacets, active: sortDirection !== 'asc' }}
              filter={{
                facets: filterFacets,
                active: filtersActive,
                onClearAll,
                sheetTitle: 'Filters',
              }}
            />
          </>
        )
      })()}

      <section data-testid="pending-requests-section">
      <SectionBar label="Pending review" count={displayedRequests.length} collapsed={Boolean(collapsedSections.pending)} onToggle={() => toggleSection('pending')} className="mb-2" />
      {collapsedSections.pending ? null : displayedRequests.length === 0 ? (
        <div className="card p-10 text-center">
          <p className="mb-3 text-sm text-ink-muted">No pending requests match these filters.</p>
          {filtersActive && (
            <button onClick={() => { setSearchQuery(''); setLeaveTypeFilter('all') }} className="btn-secondary">
              Clear filters
            </button>
          )}
        </div>
      ) : (
      <div className="card overflow-hidden">
        <div className="divide-y divide-slate-line">
          {displayedRequests.map(request => {
            const fullName = `${request.profiles?.name || ''} ${request.profiles?.surname || ''}`.trim()
            const categoryLabel = request.profiles?.category ? (CATEGORY_LABELS[request.profiles.category] || request.profiles.category) : null
            return (
              <LeaveRequestRow
                key={request.id}
                request={request}
                fullName={fullName}
                categoryLabel={categoryLabel}
                leaveTypeLabel={LEAVE_TYPE_LABELS[request.leave_type]}
                onOpen={() => setExpandedId(request.id)}
                onViewCalendar={() => openInCalendar(request)}
                onApprove={() => {
                  const w = warningsById[request.id]
                  const needsReview = request.over_capacity || (w && (w.supervisionBreaches?.length || w.balanceWarnings?.length || w.hourCeilingWarning))
                  if (needsReview) setExpandedId(request.id)
                  else approve(request)
                }}
                onReject={() => { setExpandedId(request.id); setRejectingId(request.id) }}
                disabled={actioningId === request.id}
              />
            )
          })}
        </div>
      </div>
      )}
      </section>

      {/* Approved leave still to come: change its dates, or cancel it. */}
      <ApprovedLeaveSection
        searchQuery={searchQuery}
        leaveTypeFilter={leaveTypeFilter}
        collapsed={Boolean(collapsedSections.approved)}
        onToggle={() => toggleSection('approved')}
        onRowsLoaded={setApprovedRowCount}
      />

      {allCollapsed && <ExpandAllButton onExpandAll={() => setCollapsedSections({})} />}

      {expandedRequest && (() => {
        const fullName = `${expandedRequest.profiles?.name || ''} ${expandedRequest.profiles?.surname || ''}`.trim()
        const categoryLabel = expandedRequest.profiles?.category ? (CATEGORY_LABELS[expandedRequest.profiles.category] || expandedRequest.profiles.category) : null
        const publicHolidayFrom = publicHolidayDates.has(expandedRequest.date_from)
        const publicHolidayTo = publicHolidayDates.has(expandedRequest.date_to)
        const totalDays = datesInRange(expandedRequest.date_from, expandedRequest.date_to).length
        const annualLeaveDays = expandedRequest.leave_type === 'annual' ? expandedRequest.annual_leave_days : null
        // Same "DD-MM-YYYY at HH:MM" template as the pending-registration
        // review page's own "Registered X at Y" line.
        const submittedDate = expandedRequest.created_at?.slice(0, 10).split('-').reverse().join('-')
        const submittedTime = expandedRequest.created_at?.slice(11, 16)

        return (
          <LeaveRequestDetailPanel
            request={expandedRequest}
            fullName={fullName}
            categoryLabel={categoryLabel}
            leaveTypeLabel={LEAVE_TYPE_LABELS[expandedRequest.leave_type]}
            submittedDate={submittedDate}
            submittedTime={submittedTime}
            publicHolidayFrom={publicHolidayFrom}
            publicHolidayTo={publicHolidayTo}
            totalDays={totalDays}
            annualLeaveDays={annualLeaveDays}
            warnings={expandedWarnings}
            warned={expandedWarned}
            warningsLoading={expandedWarningsLoading}
            capacityPreview={expandedCapacityPreview}
            capacityLoading={expandedCapacityLoading}
            capacityError={expandedCapacityError}
            affectedEntries={expandedAffectedEntries}
            affectedLoading={expandedAffectedLoading}
            onClose={closePanel}
            onOpenCalendar={() => openInCalendar(expandedRequest)}
            rejecting={expandedRejecting}
            rejectNotes={rejectNotes}
            onRejectNotesChange={setRejectNotes}
            onRejectStart={() => setRejectingId(expandedRequest.id)}
            onRejectCancel={() => { setRejectingId(null); setRejectNotes('') }}
            onRejectConfirm={() => reject(expandedRequest)}
            approveLabel={expandedApproveLabel}
            onApprove={() => (expandedNeedsConfirm && !expandedConfirming) ? setConfirmingApproveId(expandedRequest.id) : approve(expandedRequest)}
            isActioning={expandedIsActioning}
          />
        )
      })()}
    </div>
  )
}
