import LeaveTypeIcon from './LeaveTypeIcon'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import SectionBar from './SectionBar'
import ExpandAllButton from './ExpandAllButton'
import { allSectionsCollapsed } from '../lib/collapsibleSections'
import { createPortal } from 'react-dom'
import { useSearchParams } from 'react-router-dom'
import { ArrowUpDown, CalendarRange, CalendarX2, ChartGantt, List, Shapes } from 'lucide-react'
import LegendSheet from './LegendSheet'
import RowActionIcon from './RowActionIcon'
import CancelLeaveModal from './CancelLeaveModal'
import ChangeLeaveDatesModal from './ChangeLeaveDatesModal'
import LeaveBlockDetail from './LeaveBlockDetail'
import Modal from './Modal'
import { CANCELLABLE_STATUSES } from '../lib/leaveCancellation'
import { supabase } from '../lib/supabase'
import { todayStr } from '../lib/dateRange'
import { reviewStatusLabel } from '../lib/statusLabels'
import { LEAVE_CAPACITY_COLUMNS, LEAVE_OTHER_COLUMN } from '../lib/leaveYearGrid'
import { resolveLeaveCapacityColumn, fetchInternRotationsForDoctorIds, groupRotationsByDoctorId } from '../lib/internRotations'
import { buildAuditRows, AUDIT_LEAVE_COLUMNS } from '../lib/leaveAudit'
import { buildDoctorDisplayNames, fullDoctorName, DOCTOR_NAME_COL_PX } from '../lib/doctorNames'
import { useSelectedRow } from '../lib/useSelectedRow'
import { useSwatch } from '../lib/useSwatch'
import {
  DOCTOR_SORT_OPTIONS, DOCTOR_SORT_COMPARATORS, DEFAULT_DOCTOR_SORT,
  CONTRACT_TYPE_ORDER, CONTRACT_TYPE_LABEL,
} from '../lib/doctorSort'
import { useDismissablePopover } from '../lib/useDismissablePopover'
import { computeAnchoredPosition } from '../lib/popoverPosition'
import { LEAVE_TYPE_OPTIONS, ANNUAL_LEAVE_ALLOWANCE, annualDaysSummary, naturalLeavePeriodLabel } from '../lib/leaveRequests'
import { buildMonthAuditRows } from '../lib/leaveAuditByMonth'
import { BREAK_LEAVE_TYPES, DEFAULT_LONG_BREAK_DAYS } from '../lib/myYear'
import { fetchMyYearSettings } from '../lib/myYearData'
import DateStepper from './DateStepper'
import ViewToggle from './ViewToggle'
import LeaveAuditByMonth, { ByMonthLegend } from './LeaveAuditByMonth'
import FilterPanel from './FilterPanel'
import { QuickSelectButton } from './Toolbar'
import ClearableInput from './ClearableInput'
import FloatingActionMenu from './FloatingActionMenu'
import { useFillToViewport } from '../lib/useFillToViewport'
import { useIsDesktop } from '../lib/useIsDesktop'

const LEAVE_TYPE_LABELS = Object.fromEntries(LEAVE_TYPE_OPTIONS.map(o => [o.value, o.label]))
const STATUS_BADGE = {
  pending: 'bg-flagAmber-bg text-flagAmber',
  approved: 'bg-success-bg text-success',
  rejected: 'bg-flagRed-bg text-flagRed',
  cancelled: 'bg-canvas-sunken text-ink-muted',
}
const CATEGORY_OPTIONS = [
  ...LEAVE_CAPACITY_COLUMNS.map(c => ({ value: c.key, label: c.label })),
  { value: LEAVE_OTHER_COLUMN.key, label: LEAVE_OTHER_COLUMN.label },
]
const COLUMN_LABEL_BY_KEY = Object.fromEntries(CATEGORY_OPTIONS.map(o => [o.value, o.label]))
// The table's sections, in the order the team reads them. Each takes one or
// more capacity columns (the same key a doctor's Category filter and the
// line under their name use); EC and OT interns share one section and keep
// telling themselves apart on that line.
const TABLE_SECTIONS = [
  { key: 'consultants', label: 'Consultants', columns: [LEAVE_OTHER_COLUMN.key] },
  { key: 'mos', label: 'MOs', columns: ['MO'] },
  { key: 'registrars', label: 'Registrars', columns: ['Registrar'] },
  { key: 'interns', label: 'Interns', columns: ['EC_Intern', 'OT_Intern'] },
]

// The two readings of the same leave: a year by month, or a date range by
// leave type. Kept in the URL (?by=, ?lyear=) so a link or a reload lands
// on the same one.
const VIEW_OPTIONS = [
  // "Month" / "Timeline" / "Leave type" on a wide desktop; "M", the
  // timeline icon and the shapes icon on anything narrower.
  { key: 'month', label: 'Month', ariaLabel: 'By month', title: 'By month', shortLabel: 'M' },
  { key: 'timeline', label: 'Timeline', ariaLabel: 'Timeline', title: 'Timeline', icon: ChartGantt },
  { key: 'type', label: 'Leave type', ariaLabel: 'By leave type', title: 'By leave type', icon: Shapes },
]

const STATUS_OPTIONS = [
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
]

// The column headers are abbreviated to fit fifteen even columns ("Family
// resp.", "Mat / pat", "Conf."), so each one can say its full name. `title`
// covers a desktop hover for free; the button and popover are for touch,
// where a title never fires at all — the same reasoning as DetailInfoButton,
// and the same anchored-popover mechanics as the timestamp cells below.
function ColumnHeaderButton({ short, label }) {
  const [open, setOpen] = useState(false)
  const [anchorRect, setAnchorRect] = useState(null)
  const triggerRef = useRef(null)
  const panelRef = useRef(null)
  useDismissablePopover(open, () => setOpen(false), panelRef, [triggerRef])

  function toggle() {
    if (open) { setOpen(false); return }
    setAnchorRect(triggerRef.current.getBoundingClientRect())
    setOpen(true)
  }

  const width = 170
  const positionStyle = anchorRect ? computeAnchoredPosition(anchorRect, width) : null

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={toggle}
        title={label}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="w-full text-center uppercase tracking-wide transition-colors hover:text-ink"
      >
        {short}
      </button>
      {open && positionStyle && createPortal(
        <div
          ref={panelRef}
          role="dialog"
          aria-label={label}
          style={{ ...positionStyle, width }}
          className="fixed z-50 popup-hint normal-case tracking-normal"
        >
          {label}
        </div>,
        document.body
      )}
    </>
  )
}

// Approved days, with any pending requests as a "+N" beside them. It spells
// out "pending" on the title rather than in the cell: fourteen columns of
// numbers only fit if a column is the width of its figures, and "+1 pending"
// is five times that.
function BucketCell({ bucket }) {
  return (
    <div className="whitespace-nowrap text-center">
      <span className="font-semibold text-ink">{bucket.approved}</span>
      {bucket.pending > 0 && (
        <span className="ml-0.5 text-[10px] text-ink-muted" title={`${bucket.pending} pending`}>
          +{bucket.pending}
        </span>
      )}
    </div>
  )
}

// Admin-only HR-audit view: cumulative leave per doctor over any admin-chosen
// date range (unlike the doctor-facing "My leave" tracker, which always
// resets to the current calendar year — leave_requests rows themselves are
// never deleted or reset, this just aggregates them differently). Filterable
// by category (the same MO/Registrar/EC COSMO+Intern/OT COSMO+Intern/
// Consultant grouping the Annual Leave planner uses), doctor, active/inactive
// status, and leave type — all behind one Filter button (FilterPanel, same
// multi-select grouped-facet pattern as the Staff list) rather than four
// permanently-visible selects, since most visits don't need them.
export default function LeaveAuditReport({ leading = null }) {
  // Same window-filling frame as Hours Summary and Current & Upcoming Leave.
  const [tableRef, tableFill] = useFillToViewport(32, { fit: true })
  const swatch = useSwatch()
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedView = searchParams.get('by')
  const view = requestedView === 'type' || requestedView === 'timeline' ? requestedView : 'month'
  // Month and Timeline share the rows and totals; Timeline draws the leave
  // instead of the day counts.
  const timeline = view === 'timeline'
  const byMonth = view === 'month' || timeline
  // Leave being cancelled from All Leave (the month breakdown or the
  // request list under a doctor): every date, every screen size.
  const [cancelTarget, setCancelTarget] = useState(null)
  const [changeTarget, setChangeTarget] = useState(null)
  const requestedYear = Number(searchParams.get('lyear'))
  const year = Number.isInteger(requestedYear) && requestedYear >= 2000 && requestedYear <= 2100 ? requestedYear : new Date().getFullYear()
  function setParam(key, value) {
    setSearchParams(prev => { const next = new URLSearchParams(prev); next.set(key, String(value)); return next }, { replace: true })
  }
  // Both views are one whole year, picked with the year stepper.
  const dateFrom = `${year}-01-01`
  const dateTo = `${year}-12-31`
  // By month only, read once and after the table: every approved break-type
  // request (to find a last break before the displayed year), the roster
  // months (for the breakdown's Roster link) and the "Long" threshold. The
  // table paints from the year's leave alone; "Since last break" fills in.
  const [breakRequests, setBreakRequests] = useState(null)
  const [monthIds, setMonthIds] = useState({})
  const [longBreakDays, setLongBreakDays] = useState(DEFAULT_LONG_BREAK_DAYS)
  useEffect(() => {
    if (!byMonth || breakRequests) return undefined
    let cancelled = false
    Promise.all([
      supabase.from('leave_requests').select('id, profile_id, leave_type, date_from, date_to, status').eq('status', 'approved').in('leave_type', BREAK_LEAVE_TYPES),
      supabase.from('roster_months').select('id, year, month').is('deleted_at', null),
      fetchMyYearSettings(),
    ]).then(([breaksRes, monthsRes, settings]) => {
      if (cancelled) return
      setBreakRequests(breaksRes?.data || [])
      setMonthIds(Object.fromEntries((monthsRes?.data || []).map(m => [`${m.year}-${String(m.month).padStart(2, '0')}`, m.id])))
      setLongBreakDays(settings.longBreakDays)
    }).catch(() => { if (!cancelled) setBreakRequests([]) })
    return () => { cancelled = true }
  }, [byMonth, breakRequests])
  // Each a Set of selected values — empty means "All" for that dimension
  // (see FilterPanel.jsx). Doctor is still effectively single-select in
  // practice: the drill-down below only activates when exactly one doctor
  // is selected, same as the old dedicated single-select control.
  const [sortMode, setSortMode] = useState(DEFAULT_DOCTOR_SORT)
  const [contractTypeFilter, setContractTypeFilter] = useState(new Set())
  // The row the admin last clicked stays lit while they scroll — see
  // useSelectedRow.
  const { rowProps } = useSelectedRow()
  const [categoryFilter, setCategoryFilter] = useState(new Set())
  // Folded sections, by TABLE_SECTIONS key.
  const [collapsedSections, setCollapsedSections] = useState({})
  const [doctorFilter, setDoctorFilter] = useState(new Set())
  const [statusFilter, setStatusFilter] = useState(new Set())
  const [leaveTypeFilter, setLeaveTypeFilter] = useState(new Set())
  // Substring match on the doctor's own name, same rule every other list
  // page's search uses — the Doctor filter group is an exact multi-select
  // pick, which is a different job once the list runs to a few dozen names.
  const [q, setQ] = useState('')
  const [profiles, setProfiles] = useState([])
  // CancelLeaveModal names the doctor from `profiles` on the request.
  const withDoctorName = request => {
    const p = profiles.find(x => x.id === request.profile_id)
    return { ...request, profiles: p ? { name: p.name, surname: p.surname } : request.profiles }
  }
  const [leaveRequests, setLeaveRequests] = useState([])
  const [rotationsByDoctorId, setRotationsByDoctorId] = useState(new Map())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => { load() }, [dateFrom, dateTo]) // eslint-disable-line react-hooks/exhaustive-deps -- load is redefined every render; only dateFrom/dateTo should trigger a refetch

  async function load() {
    if (!dateFrom || !dateTo || dateFrom > dateTo) return
    setLoading(true)
    setError('')
    const [profilesRes, requestsRes] = await Promise.all([
      supabase.from('profiles').select('id, name, surname, category, contract_type, psych_subcategory, color_code, is_active').eq('role', 'doctor').eq('is_approved', true),
      // The joined names are for Leave details (a bar in the Month view).
      supabase.from('leave_requests')
        .select('*, profiles!leave_requests_profile_id_fkey(name, surname, category, contract_type, color_code, avatar_url), reviewer:profiles!leave_requests_reviewed_by_fkey(name, surname), canceller:profiles!leave_requests_cancelled_by_fkey(name, surname), submitter:profiles!leave_requests_submitted_by_fkey(name, surname)')
        .lte('date_from', dateTo).gte('date_to', dateFrom),
    ])
    if (profilesRes.error) { setError(profilesRes.error.message); setLoading(false); return }
    if (requestsRes.error) { setError(requestsRes.error.message); setLoading(false); return }
    setProfiles(profilesRes.data || [])
    setLeaveRequests(requestsRes.data || [])

    try {
      const rotations = await fetchInternRotationsForDoctorIds((profilesRes.data || []).map(p => p.id))
      setRotationsByDoctorId(groupRotationsByDoctorId(rotations))
    } catch {
      setRotationsByDoctorId(new Map()) // degrades to static category bucketing below
    }

    setLoading(false)
  }

  // This is an aggregate report (one row per doctor for the WHOLE queried
  // range, not per leave_requests row), so there's no single leave-request
  // date_from to resolve an Intern's rotation off — the queried range's own
  // start (dateFrom) is used as the best available proxy instead, same
  // "resolve once, don't split day-by-day" spirit as everywhere else. A
  // doctor who rotated mid-range will show under whichever pool covered the
  // start of the range, not a blended read across both.
  const columnByProfileId = useMemo(
    () => new Map(profiles.map(p => [
      p.id,
      resolveLeaveCapacityColumn({ category: p.category, contractType: p.contract_type, profileId: p.id, date: dateFrom, rotationsByDoctorId }) ?? LEAVE_OTHER_COLUMN.key,
    ])),
    [profiles, dateFrom, rotationsByDoctorId]
  )

  const statusFilteredProfiles = useMemo(
    () => profiles.filter(p =>
      (statusFilter.size === 0 || statusFilter.has(p.is_active ? 'active' : 'inactive')) &&
      (contractTypeFilter.size === 0 || contractTypeFilter.has(p.contract_type))
    ),
    [profiles, statusFilter, contractTypeFilter]
  )

  const doctorOptions = useMemo(() => {
    const eligible = statusFilteredProfiles
      .filter(p => categoryFilter.size === 0 || categoryFilter.has(columnByProfileId.get(p.id)))
      .sort((a, b) => a.surname.localeCompare(b.surname))
    return eligible.map(p => ({ value: p.id, label: `${p.surname}, ${p.name}` }))
  }, [statusFilteredProfiles, categoryFilter, columnByProfileId])

  const typeFilteredRequests = leaveTypeFilter.size === 0
    ? leaveRequests
    : leaveRequests.filter(lr => leaveTypeFilter.has(lr.leave_type))

  // Timeline's bars: approved and pending leave, by doctor (after the leave
  // type filter). Weekend off isn't time away.
  const requestsByProfile = useMemo(() => {
    const map = new Map()
    if (!timeline) return map
    for (const r of typeFilteredRequests) {
      if (r.status !== 'approved' && r.status !== 'pending') continue
      if (r.leave_type === 'weekend_exception') continue
      if (!map.has(r.profile_id)) map.set(r.profile_id, [])
      map.get(r.profile_id).push(r)
    }
    return map
    // eslint-disable-next-line react-hooks/exhaustive-deps -- typeFilteredRequests is rebuilt every render; its inputs are listed
  }, [timeline, leaveRequests, leaveTypeFilter])

  // Leave details for a leave tapped in a month's breakdown or a Timeline bar: a card beside it on a desktop, a window
  // on a phone or when opened from a link (?lrequest=, e.g. My year's "Open
  // in Team Leave").
  const [detail, setDetail] = useState(null) // { request, rect }
  const detailRef = useRef(null)
  const isDesktopWide = useIsDesktop(768)
  useDismissablePopover(Boolean(detail?.rect) && isDesktopWide, () => setDetail(null), detailRef)
  const focusRequestId = searchParams.get('lrequest')
  useEffect(() => {
    if (!focusRequestId || loading) return
    const request = leaveRequests.find(r => r.id === focusRequestId)
    if (request) setDetail({ request, rect: null })
    setSearchParams(prev => { const next = new URLSearchParams(prev); next.delete('lrequest'); return next }, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once the year's leave has loaded
  }, [focusRequestId, loading, leaveRequests])

  const today = todayStr()
  const rows = useMemo(
    () => (byMonth
      ? buildMonthAuditRows(statusFilteredProfiles, typeFilteredRequests, year, {
          today, allowance: ANNUAL_LEAVE_ALLOWANCE, longBreakDays, breakRequests,
        })
      : buildAuditRows(statusFilteredProfiles, typeFilteredRequests, dateFrom, dateTo)),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- typeFilteredRequests is rebuilt every render; its inputs are listed
    [byMonth, statusFilteredProfiles, leaveRequests, leaveTypeFilter, dateFrom, dateTo, year, today, longBreakDays, breakRequests]
  )

  // Surname only, with a first initial for whoever shares one — the compact
  // form the roster grid and the planners already use, and what lets the
  // frozen Doctor column be as narrow as the name in it. Built off every
  // loaded doctor, not the filtered rows, so a name does not gain or lose
  // its initial as you filter.
  const displayNames = useMemo(() => buildDoctorDisplayNames(profiles), [profiles])

  const searchTerm = q.trim().toLowerCase()
  const filteredRows = rows
    .filter(r => {
      if (categoryFilter.size > 0 && !categoryFilter.has(columnByProfileId.get(r.profileId))) return false
      if (doctorFilter.size > 0 && !doctorFilter.has(r.profileId)) return false
      if (searchTerm && !`${r.surname} ${r.name}`.toLowerCase().includes(searchTerm)) return false
      return true
    })
    // buildAuditRows returns them by surname; this is the admin's own
    // choice on top, from the same four options Hours Summary offers.
    .sort(DOCTOR_SORT_COMPARATORS[sortMode])

  // Rows under their section; the sort above holds within each. A column
  // no section names (none today) falls in with Consultants, as it does in
  // the Category filter.
  const sectionOf = profileId => {
    const column = columnByProfileId.get(profileId)
    return (TABLE_SECTIONS.find(s => s.columns.includes(column)) ?? TABLE_SECTIONS[0]).key
  }
  const sections = TABLE_SECTIONS
    .map(section => ({ ...section, rows: filteredRows.filter(r => sectionOf(r.profileId) === section.key) }))
    .filter(section => section.rows.length > 0)

  // Drill-down only makes sense for exactly one doctor — a multi-doctor
  // selection just narrows the table above, same as every other dimension.
  const selectedDoctorId = doctorFilter.size === 1 ? [...doctorFilter][0] : null
  const drillDownRequests = selectedDoctorId
    ? typeFilteredRequests.filter(lr => lr.profile_id === selectedDoctorId).sort((a, b) => b.date_from.localeCompare(a.date_from))
    : []

  // A doctor selection from a previous category/status no longer
  // necessarily applies once either changes — clear it rather than
  // silently keeping a stale, now-irrelevant doctor selected.
  function handleCategoryChange(next) { setCategoryFilter(next); setDoctorFilter(new Set()) }
  function handleStatusChange(next) { setStatusFilter(next); setDoctorFilter(new Set()) }

  function clearFilters() {
    setCategoryFilter(new Set())
    setDoctorFilter(new Set())
    setStatusFilter(new Set())
    setLeaveTypeFilter(new Set())
    setContractTypeFilter(new Set())
    setQ('')
  }

  // Same shape and the same four options as Hours Summary's own Sort — see
  // src/lib/doctorSort.js, which both tables read it from.
  const sortFacet = {
    key: 'sort', icon: <ArrowUpDown className="h-4 w-4" />, label: 'Sort',
    value: sortMode, onChange: setSortMode,
    options: DOCTOR_SORT_OPTIONS,
    isActive: sortMode !== DEFAULT_DOCTOR_SORT,
  }
  // The FAB's sheet keys its facets off `key`; rendered standalone on the
  // desktop row there is nothing to key, and React warns about a `key`
  // arriving through a spread.
  const sortFacetProps = { ...sortFacet, key: undefined }

  const filterGroups = [
    { key: 'category', label: 'Category', options: CATEGORY_OPTIONS, selected: categoryFilter, onChange: handleCategoryChange },
    { key: 'doctor', label: 'Doctor', options: doctorOptions, selected: doctorFilter, onChange: setDoctorFilter, alwaysSearchable: true },
    { key: 'status', label: 'Status', options: STATUS_OPTIONS, selected: statusFilter, onChange: handleStatusChange },
    // Contract type, as Hours Summary has it — the other axis an admin
    // reading either of these tables narrows by.
    { key: 'contractType', label: 'Contract type', options: CONTRACT_TYPE_ORDER.map(c => ({ value: c, label: CONTRACT_TYPE_LABEL[c] })), selected: contractTypeFilter, onChange: setContractTypeFilter },
    { key: 'leaveType', label: 'Leave type', options: LEAVE_TYPE_OPTIONS, selected: leaveTypeFilter, onChange: setLeaveTypeFilter },
  ]

  const activeFilterCount = categoryFilter.size + doctorFilter.size + statusFilter.size + leaveTypeFilter.size + contractTypeFilter.size

  return (
    <div>
      {/* One row at every width. As it narrows: Sort, Filter and the view
          switch go to icons (below xl), then the search box narrows; on a
          phone search, Sort and Filter move to the FAB, and "+ Capture",
          the year and the view switch stay on the row. The year is what
          the report is *of*, so it never leaves the row. */}
      <div className="flex flex-nowrap items-center gap-1.5 sm:gap-2">
        {leading && <div className="flex-shrink-0">{leading}</div>}
        <div className="hidden min-w-0 flex-1 items-center gap-2 md:flex">
          <div className="min-w-[7rem] max-w-[20rem] flex-1">
            <ClearableInput
              type="text"
              value={q}
              onChange={e => setQ(e.target.value)}
              placeholder="Search by surname or first name…"
              className="input-field"
              clearLabel="Clear search"
            />
          </div>
          <QuickSelectButton {...sortFacetProps} labelFrom="xl" />
          <FilterPanel groups={filterGroups} labelFrom="xl" />
          {activeFilterCount > 0 && (
            <button type="button" onClick={clearFilters} className="hidden whitespace-nowrap text-sm font-medium text-accent hover:underline xl:inline">
              Clear filters
            </button>
          )}
        </div>
        <div className="ml-auto flex flex-shrink-0 items-center gap-1.5 sm:gap-2">
          <DateStepper unit="year" year={year} onChange={y => setParam('lyear', y)} nowrap showToday={false} />
          {/* The key behind one icon (both views), as the planners keep theirs. */}
          {/* From md; on a phone the legend is the floating button's. */}
          <span className="hidden md:inline-flex">
            <LegendSheet
              title="Legend"
              trigger={onClick => (
                <button type="button" onClick={onClick} aria-label="Legend" title="Legend" className="btn-utility h-[30px] w-[30px] flex-shrink-0 p-0"><List className="h-4 w-4" /></button>
              )}
            >
              <ByMonthLegend longBreakDays={longBreakDays} />
            </LegendSheet>
          </span>
          {/* Icons only on a phone (the three must fit beside + Capture and
              the year). */}
          <span className="sm:hidden"><ViewToggle view={view} onChange={key => setParam('by', key)} options={VIEW_OPTIONS} iconOnly /></span>
          <span className="hidden sm:inline-flex"><ViewToggle view={view} onChange={key => setParam('by', key)} options={VIEW_OPTIONS} labelFrom="xl" tight /></span>
        </div>
      </div>

      <FloatingActionMenu
        legend={{ title: 'Legend', children: <ByMonthLegend longBreakDays={longBreakDays} /> }}
        search={{ value: q, onChange: setQ, placeholder: 'Search by surname or first name…' }}
        sort={{ facets: [sortFacet], active: sortMode !== DEFAULT_DOCTOR_SORT }}
        filter={{
          groups: filterGroups,
          active: activeFilterCount > 0 || Boolean(q),
          onClearAll: clearFilters,
          sheetTitle: 'Filters',
        }}
      />

      {loading && <p className="mt-6 text-sm text-ink-muted">Loading…</p>}
      {error && <p className="mt-6 text-sm text-flagRed">{error}</p>}
      {!loading && !error && (!dateFrom || !dateTo) && <p className="mt-6 text-sm text-ink-muted">Pick a From and a To date to run the report.</p>}
      {!loading && !error && dateFrom && dateTo && dateFrom > dateTo && <p className="mt-6 text-sm text-flagRed">&ldquo;From&rdquo; must be on or before &ldquo;To&rdquo;.</p>}

      {/* Both bounds, in order. The fetch already declines to run without
          them (see load); this stops the table standing there showing the
          last range's numbers under a date field that has since been
          cleared. */}
      {!loading && !error && dateFrom && dateTo && dateFrom <= dateTo && (
        <>
          {/* Same frame as Team Leave's own table and Hours Summary's grid —
              see RosterSummaryPage.jsx for the full rationale. In short:
              max-h + overflow-auto so this div is the real scroll container
              the sticky header can stick against, and `border-separate`
              with zero spacing rather than `border-collapse`, since a
              collapsed border is shared between neighbouring cells and
              owned by the table — the sticky Doctor column paints on its
              own layer, so its half of each shared line lands a device
              pixel off from the rest of the grid. Six columns of day counts
              are the same problem as eleven: the numbers say nothing
              without the name they belong to, and on a phone this table is
              wider than the screen. */}
          {byMonth && (
            <>
              <LeaveAuditByMonth
                sections={sections}
                collapsedSections={collapsedSections}
                onToggleSection={key => setCollapsedSections(c => ({ ...c, [key]: !c[key] }))}
                displayNames={displayNames}
                columnLabelOf={profileId => COLUMN_LABEL_BY_KEY[columnByProfileId.get(profileId)]}
                year={year}
                monthIds={monthIds}
                onCancelLeave={request => setCancelTarget(withDoctorName(request))}
                tableRef={tableRef}
                tableFill={tableFill}
                onOpenRequest={(request, rect) => setDetail(d => (d?.request.id === request.id ? null : { request, rect }))}
                timeline={timeline}
                requestsByProfile={requestsByProfile}
              />
            </>
          )}
          {!byMonth && (
          <div ref={tableRef} style={tableFill} className="mt-4 overflow-auto rounded-lg border border-slate-line">
            {/* table-fixed, unlike every other grid in this app, because
                this is the one that has to hold fifteen columns at the SAME
                width. Auto layout cannot: a specified width there is a floor
                rather than a setting, so a column grows to whatever its own
                header word needs (Workshop 70, IOD 27) and whatever slack
                the table has lands on the widest column — the Doctor column
                reached 555px on a wide desktop. Fixed layout honours the
                colgroup exactly and hands the leftover to the one column
                that has no width of its own, the spacer. */}
            <table className="w-full min-w-[1230px] table-fixed border-separate border-spacing-0 text-xs">
              {/* 112 is the name column measured at its longest (a 103px
                  pill) plus a little room; a surname past that truncates,
                  with the full name on the cell's title. 74 is what the
                  longest header word ("WORKSHOP") needs at Hours Summary's
                  own 10px, which is the size these headers are held at so
                  the two tables read as one. */}
              <colgroup>
                <col style={{ width: DOCTOR_NAME_COL_PX }} />
                {AUDIT_LEAVE_COLUMNS.map(column => <col key={column.key} className="w-[74px]" />)}
                <col className="w-[74px]" />
                <col />
              </colgroup>
              <thead className="sticky top-0 z-10">
                {/* bg-canvas-sunken on every th, not on the tr: a sticky cell
                    can't reliably inherit its row's background while it is
                    being repositioned, which shows as a seam through the
                    header during a scroll. Doctor is additionally sticky
                    left-0, and z-20 keeps that corner cell above both the
                    rest of the header and the sticky column beneath it. */}
                {/* No Category column: it moved under the name, where Hours
                    Summary already keeps it. One less column on a table that
                    has to scroll on a phone, and the category reads as a
                    property of the doctor rather than a fourth number.

                    Every leave type gets its own column, all at the one
                    width set by the colgroup above, and every figure under
                    them is centred — a column of right-hand digits reads as
                    a column, where left-aligned ones read as fifteen
                    unrelated lists. */}
                <tr className="text-[10px] uppercase tracking-wide text-ink-muted">
                  <th className="sticky left-0 z-20 border-b border-r border-slate-line bg-canvas-sunken px-2 py-1.5 text-left">Doctor</th>
                  {AUDIT_LEAVE_COLUMNS.map(column => (
                    <th key={column.key} className="border-b border-slate-line bg-canvas-sunken px-1 py-1.5 align-bottom font-medium">
                      <ColumnHeaderButton short={column.short} label={column.label} />
                    </th>
                  ))}
                  <th className="border-b border-slate-line bg-canvas-sunken px-1 py-1.5 text-center align-bottom font-medium">Total days</th>
                  {/* Spacer. An auto-layout table stretched past its own
                      content hands the slack out across its columns, and with
                      only five of them the Doctor column took the biggest
                      share: 103px of name became 160px on a phone and 352px
                      on a desktop, where Hours Summary's stayed at 119 — its
                      twenty columns leave far less of the slack for any one
                      of them. A cell at width:100% takes all of it instead,
                      so every real column here sits at its content width. */}
                  <th className="border-b border-slate-line bg-canvas-sunken" />
                </tr>
              </thead>
              {/* Row lines are `slate-hairline` on the cells themselves, not a
                  border on the <tr> — a row-level border paints lighter than a
                  cell-level one at phone pixel ratios. The last row drops its
                  own so it doesn't double up against the container's frame. */}
              <tbody className="[&>tr:last-child>td]:border-b-0">
                {filteredRows.length === 0 ? (
                  <tr><td colSpan={AUDIT_LEAVE_COLUMNS.length + 3} className="px-2 py-4 text-center text-ink-muted">No doctors match these filters.</td></tr>
                ) : sections.map(section => (
                  <Fragment key={section.key}>
                    {/* Section header — folds its rows. The bar is sticky to
                        the left edge so its label stays on screen however
                        far the day counts have been scrolled. */}
                    <tr
                      onClick={() => setCollapsedSections(c => ({ ...c, [section.key]: !c[section.key] }))}
                      className="cursor-pointer transition-[filter] hover:brightness-110 active:brightness-110"
                    >
                      <td colSpan={AUDIT_LEAVE_COLUMNS.length + 3} className="border-b border-slate-hairline bg-canvas p-1">
                        <SectionBar label={section.label} count={section.rows.length} collapsed={collapsedSections[section.key]} />
                      </td>
                    </tr>
                    {!collapsedSections[section.key] && section.rows.map(row => {
                  const { isSelected, ...selection } = rowProps(row.profileId)
                  return (
                  <tr key={row.profileId} {...selection}>
                    {/* Sticky, so the name stays put while the day counts
                        scroll past it — with its own explicit background for
                        the same reason the header cells carry theirs, and an
                        OPAQUE one in every state including hover. A frozen
                        column covers whatever scrolls under it by painting
                        over it, so a translucent hover turned this cell into
                        a window: the Annual column showed through the names.
                        On a touch screen the row you last touched keeps
                        :hover, so it stayed that way after the finger left. The
                        name pill is whitespace-nowrap and this table has no
                        table-fixed, so the pill is what sets the column's
                        width: a surname and a little padding, no more. */}
                    <td
                      title={`${row.name} ${row.surname}`}
                      className={`sticky left-0 z-[1] border-b border-b-slate-hairline border-r border-r-slate-line px-2 py-1.5 align-top ${
                        isSelected ? 'bg-accent-tint' : 'bg-canvas hover:bg-canvas-cool'
                      }`}
                    >
                      <span
                        className="inline-block max-w-full truncate whitespace-nowrap rounded px-1.5 py-0.5 align-bottom text-[10px] font-medium"
                        style={swatch.fill(row.colorCode || '#4A90D9', { text: true })}
                      >
                        {fullDoctorName(row, displayNames.get(row.profileId) ?? row.surname)}
                      </span>
                      <p className="mt-0.5 truncate text-[10px] text-ink-muted">{COLUMN_LABEL_BY_KEY[columnByProfileId.get(row.profileId)]}</p>
                    </td>
                    {AUDIT_LEAVE_COLUMNS.map(column => (
                      <td key={column.key} className="border-b border-slate-hairline px-1 py-1.5">
                        <BucketCell bucket={row.byColumn[column.key]} />
                      </td>
                    ))}
                    <td className="border-b border-slate-hairline px-1 py-1.5 text-center font-semibold text-ink">{row.totalApprovedDays}</td>
                    <td className="border-b border-slate-hairline" />
                  </tr>
                  )
                })}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
          )}
          {allSectionsCollapsed(sections, collapsedSections) && (
            <ExpandAllButton onExpandAll={() => setCollapsedSections({})} />
          )}

          {selectedDoctorId && (
            <div className="mt-4 card p-4">
              <h3 className="text-sm font-semibold text-ink">Individual requests in range</h3>
              {drillDownRequests.length === 0 ? (
                <p className="mt-2 text-sm text-ink-muted">No leave requests in this range.</p>
              ) : (
                <div className="mt-2 divide-y divide-slate-line">
                  {drillDownRequests.map(lr => (
                    <div key={lr.id} className="flex items-start justify-between gap-3 py-2 text-sm">
                      <div>
                        <p className="flex items-center gap-2 text-ink"><LeaveTypeIcon leaveType={lr.leave_type} size="sm" />{LEAVE_TYPE_LABELS[lr.leave_type]} — {naturalLeavePeriodLabel(lr.date_from, lr.date_to)}</p>
                        {annualDaysSummary(lr) && <p className="text-xs text-ink-muted">{annualDaysSummary(lr)}</p>}
                      </div>
                      <span className="-my-1.5 flex flex-shrink-0 items-center gap-1">
                        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_BADGE[lr.status]}`}>
                          {reviewStatusLabel(lr.status)}
                        </span>
                        {lr.status === 'approved' && (
                          <RowActionIcon
                            icon={<CalendarRange className="h-4 w-4" />}
                            title="Change dates"
                            label={`Change dates of ${LEAVE_TYPE_LABELS[lr.leave_type] || 'leave'}, ${naturalLeavePeriodLabel(lr.date_from, lr.date_to)}`}
                            onClick={() => setChangeTarget(lr)}
                          />
                        )}
                        {CANCELLABLE_STATUSES.includes(lr.status) && (
                          <RowActionIcon
                            icon={<CalendarX2 className="h-4 w-4" />}
                            title="Cancel leave"
                            label={`Cancel ${LEAVE_TYPE_LABELS[lr.leave_type] || 'leave'}, ${naturalLeavePeriodLabel(lr.date_from, lr.date_to)}`}
                            onClick={() => setCancelTarget(withDoctorName(lr))}
                            tone="danger"
                          />
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}
      {/* Leave details for a tapped bar: beside it on a desktop; a window on
          a phone or when opened from a link. Admins can cancel it here. */}
      {detail && detail.rect && isDesktopWide && createPortal(
        <div
          ref={detailRef}
          role="dialog"
          aria-label="Leave details"
          data-testid="all-leave-detail"
          style={{ ...computeAnchoredPosition(detail.rect, 300, { maxHeight: 460 }), width: 300 }}
          className="fixed z-50 max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-xl border border-edge bg-canvas-raised p-4 shadow-raised"
        >
          <LeaveBlockDetail
            request={detail.request}
            showClose
            onClose={() => setDetail(null)}
            canCancel
            onCancelled={() => { setDetail(null); load() }}
          />
        </div>,
        document.body,
      )}
      {detail && (!detail.rect || !isDesktopWide) && (
        <Modal title="Leave details" onClose={() => setDetail(null)}>
          <div data-testid="all-leave-detail">
            <LeaveBlockDetail request={detail.request} canCancel onCancelled={() => { setDetail(null); load() }} />
          </div>
        </Modal>
      )}

      {changeTarget && (
        <ChangeLeaveDatesModal
          request={changeTarget}
          onClose={() => setChangeTarget(null)}
          onChanged={() => { setChangeTarget(null); load() }}
        />
      )}
      {cancelTarget && (
        <CancelLeaveModal
          request={cancelTarget}
          isOwn={false}
          onClose={() => setCancelTarget(null)}
          onCancelled={() => { setCancelTarget(null); load() }}
        />
      )}
    </div>
  )
}
