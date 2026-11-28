import LeaveTypeIcon from '../components/LeaveTypeIcon'
import { Fragment, useEffect, useState } from 'react'
import SectionBar from '../components/SectionBar'
import { useSearchParams, useLocation, useNavigate } from 'react-router-dom'
import { ChevronDown, ChevronLeft, RefreshCw, ArrowUpDown } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { fetchRosterSummary, hoursBand } from '../lib/rosterSummary'
import { isUnderHoursTracked, trackedFromLabel } from '../lib/contractMinimum'
import { LEAVE_TYPE_OPTIONS } from '../lib/leaveRequests'
import DateStepper from '../components/DateStepper'
import { TodayIcon } from '../components/PlannerIcons'
import Toolbar from '../components/Toolbar'
import FloatingActionMenu from '../components/FloatingActionMenu'
import ExpandAllButton from '../components/ExpandAllButton'
import { allSectionsCollapsed } from '../lib/collapsibleSections'
import Tag from '../components/Tag'
import { CATEGORY_LABELS } from '../lib/categoryLabels'
import { labelForLeaveCategory, columnForLeaveCategory, LEAVE_CAPACITY_COLUMNS } from '../lib/leaveYearGrid'
import {
  DOCTOR_SORT_OPTIONS, DOCTOR_SORT_COMPARATORS, DEFAULT_DOCTOR_SORT,
  CONTRACT_TYPE_ORDER, CONTRACT_TYPE_LABEL,
} from '../lib/doctorSort'
import { buildDoctorDisplayNames, fullDoctorName, DOCTOR_NAME_COL_PX } from '../lib/doctorNames'
import { useSelectedRow } from '../lib/useSelectedRow'
import { useSwatch } from '../lib/useSwatch'
import { useFillToViewport } from '../lib/useFillToViewport'
import { shiftColumns, shiftTimeRange } from '../lib/shiftLabels'

const LEAVE_TYPE_LABELS = Object.fromEntries(LEAVE_TYPE_OPTIONS.map(o => [o.value, o.label]))

// Category display order/labels — feeds the Filter popover's Category
// group (only categories actually present among this month's rows show up
// as options) and each row's own category label text.
// Consultant deliberately excluded — see rosterSummary.js's fetch-level note.
// One fixed width for the Doctor column, header and cells alike — see the
// header's own comment for why it can't be measured off the content.
const DOCTOR_COLUMN = ''

const CATEGORY_ORDER = ['MO', 'Registrar', 'COSMO', 'COSMOPsych', 'EC_Intern', 'OT_Intern', 'EC_COSMO_Intern', 'OT_COSMO_Intern', 'Intern', 'Locum']

const WEEKDAY_COLUMNS = shiftColumns(['WD_08', 'WD_12', 'WD_15', 'WD_22'], shiftTimeRange)
const WEEKEND_COLUMNS = shiftColumns(['WE_08', 'WE_13', 'WE_20'], shiftTimeRange)
// PH falling on a weekday uses the 4-slot PHW_* code set; PH falling on a
// weekend uses the 3-slot PH_* set — same weekday/weekend shift-count split
// as the ordinary Weekday/Weekend sections above, just for PH days.
const PH_WEEKDAY_COLUMNS = shiftColumns(['PHW_08', 'PHW_12', 'PHW_15', 'PHW_22'], shiftTimeRange)
const PH_WEEKEND_COLUMNS = shiftColumns(['PH_08', 'PH_13', 'PH_20'], shiftTimeRange)
const SHIFT_COLUMN_CODES = [...WEEKDAY_COLUMNS, ...WEEKEND_COLUMNS, ...PH_WEEKDAY_COLUMNS, ...PH_WEEKEND_COLUMNS].map(c => c.code)
// Column widths (px). Target holds "64–72" over "min 61 this month";
// a shift column its "08h-18h" heading.
const TARGET_COL_PX = 116
const COUNT_COL_PX = 64
const SHIFT_COL_PX = 68
const LIEU_COL_PX = 76
const BREAKDOWN_COL_PX = 260

// Why this month's minimum differs from the contract — the hover text on
// "min N this month".
function minimumNote(row) {
  const m = row.minimumDetail
  if (!m) return ''
  const parts = [`Contract ${m.contracted}h, less the engine's variance (210 of every 220)`]
  if (m.leaveShifts > 0) parts.push(`${m.leaveShifts} of ${m.expectedShifts} shifts on leave${m.weekendLeaveShifts ? ` (incl. ${m.weekendLeaveShifts} weekend)` : ''}`)
  if (m.notInEcDays > 0) parts.push(`${m.notInEcDays} day${m.notInEcDays === 1 ? '' : 's'} not in the EC`)
  return parts.join(' · ')
}


const HOURS_FILTER_OPTIONS = [
  { value: 'over', label: 'Over contracted hours' },
  { value: 'under', label: 'Under contracted hours' },
  { value: 'within', label: 'Within range' },
]
function hoursFilterFromParam(param) {
  // ?hours=flagged (the Rosters list's Flags link): over and under together.
  if (param === 'flagged') return new Set(['over', 'under'])
  return new Set(HOURS_FILTER_OPTIONS.map(o => o.value).filter(v => v === param))
}

export default function RosterSummaryPage() {
  // The table runs to the bottom of the window with many rows, and to its
  // last row with few — see the hook.
  const [tableRef, tableFill] = useFillToViewport(32, { fit: true })
  const { profile } = useAuth()
  const swatch = useSwatch()
  const [searchParams, setSearchParams] = useSearchParams()
  const year = Number(searchParams.get('year')) || new Date().getFullYear()
  const month = Number(searchParams.get('month')) || new Date().getMonth() + 1

  // Set only when reached via a specific roster's own "Hours Summary"
  // button (see RosterGridPage.jsx) — not when landing here via the
  // Rosters/Hours Summary tab directly, a reload, or a bookmarked link,
  // none of which have "the previous page" this is meant to return to.
  // Initialized from location.state on first mount, then kept in sync by
  // the effect below whenever a *fresh* fromRosterId arrives — this page
  // now stays mounted across tab switches (see RosterDashboardPage.jsx),
  // so a second "Hours Summary" click from a different roster later in the
  // same session needs to update it, not just the very first mount. The
  // effect deliberately never clears backTo when location.state is empty:
  // setYearMonth's own setSearchParams call below replaces the current
  // location on every month/year change, which drops location.state along
  // with it — that's a step within this same page, not a new "previous
  // page" to forget the old one for.
  const navigate = useNavigate()
  const location = useLocation()
  const [backTo, setBackTo] = useState(() => (
    location.state?.fromRosterId
      ? { id: location.state.fromRosterId, label: location.state.fromRosterLabel }
      : null
  ))
  useEffect(() => {
    if (location.state?.fromRosterId) {
      setBackTo({ id: location.state.fromRosterId, label: location.state.fromRosterLabel })
    }
  }, [location.state])

  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selectedCategories, setSelectedCategories] = useState(new Set())
  const [selectedContractTypes, setSelectedContractTypes] = useState(new Set())
  // Over / under / within the contracted range — the same bands the Worked
  // cell is coloured by. A link can preselect it (?hours=over), which is
  // how the admin dashboard's hours rows land on exactly the doctors they
  // counted instead of leaving the admin to hunt for a red cell.
  const [selectedHours, setSelectedHours] = useState(() => hoursFilterFromParam(searchParams.get('hours')))
  const hoursParam = searchParams.get('hours')
  useEffect(() => {
    // This page stays mounted across tab switches, so a later link in with
    // a different ?hours= has to re-apply, not just the first mount.
    if (hoursParam) setSelectedHours(hoursFilterFromParam(hoursParam))
  }, [hoursParam])
  const [searchQuery, setSearchQuery] = useState('')
  // 'category-asc' (MO → Registrar → Intern) is the default/neutral order.
  const [sortMode, setSortMode] = useState(DEFAULT_DOCTOR_SORT)
  const [leaveOpen, setLeaveOpen] = useState(false)
  // Category sections (MO, Registrar, EC Intern, OT Intern) fold from
  // their header, like the Staff list's.
  const [collapsedGroups, setCollapsedGroups] = useState({})
  // A clicked row stays lit while the twenty columns scroll past it — see
  // useSelectedRow.
  const { rowProps } = useSelectedRow()

  useEffect(() => { load() }, [year, month]) // eslint-disable-line react-hooks/exhaustive-deps -- load is redefined every render; including it would refetch in a loop

  async function load() {
    setLoading(true)
    setError('')
    try {
      const data = await fetchRosterSummary({ month, year })
      setRows(data)
    } catch (err) {
      setError(err.message)
    }
    setLoading(false)
  }

  function setYearMonth(newYear, newMonth) {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev)
      next.set('year', String(newYear))
      next.set('month', String(newMonth))
      return next
    }, { replace: true })
  }
  function goToday() {
    const now = new Date()
    setYearMonth(now.getFullYear(), now.getMonth() + 1)
  }
  const now = new Date()
  const isCurrentMonth = year === now.getFullYear() && month === now.getMonth() + 1

  // Surname only, with a first initial added for whoever actually shares one
  // — the same compact form the roster grid and both planners use. The pill
  // used to spell out "Alexis Van Schalkwyk", which set the width of a
  // frozen column that is on screen for the whole of a sideways scroll; the
  // surname is what anyone reads anyway, and the full name is still a hover
  // away on the cell's title.
  const displayNames = buildDoctorDisplayNames(
    rows.map(r => ({ id: r.profileId, name: r.name, surname: r.surname }))
  )
  // The Doctor column is All Leave's (DOCTOR_NAME_COL_PX), so the tables
  // read alike; a longer name truncates in its pill (full name on hover/tap).
  const doctorColWidth = DOCTOR_NAME_COL_PX
  const tableMinWidth = doctorColWidth + TARGET_COL_PX + 2 * COUNT_COL_PX + SHIFT_COLUMN_CODES.length * SHIFT_COL_PX
    + 2 * LIEU_COL_PX + (leaveOpen ? LIEU_COL_PX + BREAKDOWN_COL_PX : 0)

  const availableCategories = CATEGORY_ORDER.filter(c => rows.some(r => r.category === c))
  const filtersActive = selectedCategories.size > 0 || selectedContractTypes.size > 0 || selectedHours.size > 0
  const sortFacets = [{
    key: 'sort', icon: <ArrowUpDown className="h-4 w-4" />, label: 'Sort',
    value: sortMode, onChange: setSortMode,
    options: DOCTOR_SORT_OPTIONS,
    isActive: sortMode !== DEFAULT_DOCTOR_SORT,
  }]
  const filterGroups = [
    {
      key: 'category', label: 'Category',
      options: availableCategories.map(c => ({ value: c, label: CATEGORY_LABELS[c] || c })),
      selected: selectedCategories, onChange: setSelectedCategories,
    },
    {
      key: 'contractType', label: 'Contract type',
      options: CONTRACT_TYPE_ORDER.map(c => ({ value: c, label: CONTRACT_TYPE_LABEL[c] })),
      selected: selectedContractTypes, onChange: setSelectedContractTypes,
    },
    {
      key: 'hours', label: 'Hours',
      options: HOURS_FILTER_OPTIONS,
      selected: selectedHours, onChange: setSelectedHours,
    },
  ]
  const clearAllFilters = () => { setSelectedCategories(new Set()); setSelectedContractTypes(new Set()); setSelectedHours(new Set()) }
  const query = searchQuery.trim().toLowerCase()
  const filteredRows = rows
    .filter(r =>
      (!query || `${r.name} ${r.surname}`.toLowerCase().includes(query)) &&
      (selectedCategories.size === 0 || selectedCategories.has(r.category)) &&
      (selectedContractTypes.size === 0 || selectedContractTypes.has(r.contractType)) &&
      (selectedHours.size === 0 || selectedHours.has(hoursBand(r) ?? 'within'))
    )
    .sort(DOCTOR_SORT_COMPARATORS[sortMode])
    // Own row always leads, whatever sort/filter is active — a second
    // stable pass on top of the sort above (Array#sort is stable, so this
    // only ever moves "me", never reorders anyone else relative to each
    // other). Falls out naturally to a no-op if the viewer has no row here
    // (locum, or filtered/searched themselves out).
    .sort((a, b) => {
      if (a.profileId === profile?.id) return -1
      if (b.profileId === profile?.id) return 1
      return 0
    })

  // Rows grouped under their category, in the leave planners' column order
  // (MO, Registrar, EC Intern, OT Intern), anything else last. The sort and
  // "my row first" passes above run before grouping, so they hold within
  // each section.
  const groupKeyOf = r => columnForLeaveCategory(r.category, r.contractType) ?? 'Other'
  const groups = [...LEAVE_CAPACITY_COLUMNS.map(c => ({ key: c.key, label: c.label })), { key: 'Other', label: 'Other' }]
    .map(g => ({ ...g, rows: filteredRows.filter(r => groupKeyOf(r) === g.key) }))
    .filter(g => g.rows.length > 0)
  // With every section shut the table is nothing but headers, and opening
  // five of them one by one to get back is a chore — see ExpandAllButton.
  const allCollapsed = allSectionsCollapsed(groups, collapsedGroups)
  const columnCount = 1 + 3 + WEEKDAY_COLUMNS.length + WEEKEND_COLUMNS.length + PH_WEEKDAY_COLUMNS.length + PH_WEEKEND_COLUMNS.length + 2 + (leaveOpen ? 2 : 0)

  return (
    <div className="mx-auto max-w-full">
      {/* Back to the specific roster this was opened from — same format/
          position as RosterGridPage's own "← Rosters" back link. */}
      {backTo && (
        <button
          type="button"
          onClick={() => navigate(`/roster/${backTo.id}`)}
          className="mb-2 flex items-center gap-1.5 rounded bg-canvas px-2 py-1.5 -ml-2 text-sm text-ink-muted hover:text-ink"
        >
          <ChevronLeft className="h-4 w-4" /> {backTo.label || 'Roster'}
        </button>
      )}

      {/* One row: month/year stepper, Refresh immediately to its right,
          then Today (DateStepper's own built-in Today is turned off so
          Today can sit after Refresh instead of before it), then the
          search/sort/filter Toolbar. The date controls and the Toolbar
          used to be two stacked rows, which put a half-empty line above a
          table that already has to fight for vertical space — they narrow
          the same set of numbers, so they read better as one row. Below md
          the Toolbar half drops out and lives behind the FAB (§15) instead
          — see FloatingActionMenu below — leaving just the date controls.
          No page title here — which tab is active (the highlighted "Hours
          Summary" tab above) already says what this is. */}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <DateStepper unit="month" year={year} month={month} onChange={setYearMonth} showToday={false} />

        {/* No live subscription to roster_entries — see RosterSummaryPage's
            own note on this. This is the manual escape hatch: re-pull this
            month's numbers without navigating away and back. */}
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="btn-secondary flex h-[30px] flex-shrink-0 items-center gap-1.5 px-2 text-xs disabled:opacity-60"
          aria-label="Refresh"
          title="Refresh"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span className="hidden md:inline">Refresh</span>
        </button>

        {!isCurrentMonth && (
          <button type="button" onClick={goToday} aria-label="Today" title="Today" className="btn-utility h-[30px] w-[30px] flex-shrink-0 p-0">
            <TodayIcon className="h-4 w-4" />
          </button>
        )}

        {/* Category and Contract type as independent multi-select facets
            (replacing the old always-visible category chip row); name
            search covers what would otherwise be a "name" facet here.
            The search keeps its standard 320px (layout-spec §5) and Sort
            keeps its word — the row has width to spare on the desktop this
            block is for, and shrinking the controls to buy space nobody
            needed would cost more than the second row did. */}
        <div className="hidden min-w-0 flex-1 md:block">
          <Toolbar
            className=""
            searchValue={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder="Search by name…"
            sortFacets={sortFacets}
            filterGroups={filterGroups}
            mobileMode="inline"
            active={filtersActive}
            onClearAll={clearAllFilters}
          />
        </div>
      </div>

      {/* Mobile-only expandable FAB — collapses Search/Sort/Filter into one
          bottom-right trigger instead of the stacked inline row above (see
          FloatingActionMenu.jsx / docs/design/layout-spec.md §15). */}
      <FloatingActionMenu
        search={{ value: searchQuery, onChange: setSearchQuery, placeholder: 'Search by name…' }}
        sort={{ facets: sortFacets, active: sortMode !== 'category-asc' }}
        filter={{
          groups: filterGroups,
          active: filtersActive,
          onClearAll: clearAllFilters,
          sheetTitle: 'Filters',
        }}
      />

      <button
        type="button"
        onClick={() => setLeaveOpen(o => !o)}
        aria-expanded={leaveOpen}
        className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-ink-light hover:text-ink"
      >
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${leaveOpen ? '' : 'rotate-180'}`} />
        {leaveOpen ? 'Hide leave breakdown' : 'Show leave breakdown'}
      </button>

      {!isUnderHoursTracked(year, month) && (
        <p className="mt-3 text-xs text-ink-muted" data-testid="under-not-tracked">
          Absences before {trackedFromLabel()} weren&apos;t recorded in the app, so under-hours isn&apos;t checked for this month. Over-hours still is.
        </p>
      )}

      {loading && <p className="mt-6 text-sm text-ink-muted">Loading…</p>}
      {error && <p className="mt-6 text-sm text-flagRed">{error}</p>}

      {/* max-h + overflow-auto (not just overflow-x-auto) so this div is the
          table's actual vertical scroll container too — the thead's sticky
          positioning below needs a real scrolling ancestor to stick
          against, and a container that only scrolls horizontally (with
          unconstrained height) never provides one; the page would just
          scroll past it instead. */}
      {!loading && !error && (
        <div ref={tableRef} style={tableFill} className="mt-4 overflow-auto rounded-lg border border-slate-line">
          {/* `border-separate` + zero spacing, not `border-collapse`: with
              collapsed borders a cell's edge is *shared* with its
              neighbour and owned by the table, and the sticky Doctor
              column paints on its own compositing layer — so its half of
              each shared line can land a device pixel off from the rest of
              the grid, which is what made the doctor rows' lines look
              thinner than the grid's and step where the two meet.
              Separated borders give every cell its own line: each edge is
              drawn exactly once, by one cell, with nothing shared across
              the sticky boundary. Verified pixel-identical to the
              collapsed rendering at 2x, 2.625x, 2.75x and 3x. */}
          {/* Fixed column widths (table-fixed + colgroup), as All Leave's
              tables: with auto widths, the longest name pill and the
              "min N this month" line set their columns, so folding the
              section that held them shifted every column and left the
              header out of step with the body. */}
          <table className="w-full table-fixed border-separate border-spacing-0 text-xs" style={{ minWidth: tableMinWidth }}>
            <colgroup>
              <col style={{ width: doctorColWidth }} />
              <col style={{ width: TARGET_COL_PX }} />
              <col style={{ width: COUNT_COL_PX }} />
              <col style={{ width: COUNT_COL_PX }} />
              {SHIFT_COLUMN_CODES.map(code => <col key={code} style={{ width: SHIFT_COL_PX }} />)}
              <col style={{ width: LIEU_COL_PX }} />
              <col style={{ width: LIEU_COL_PX }} />
              {leaveOpen && (
                <>
                  <col style={{ width: LIEU_COL_PX }} />
                  <col style={{ width: BREAKDOWN_COL_PX }} />
                </>
              )}
            </colgroup>
            <thead className="sticky top-0 z-10">
              {/* bg-canvas-sunken on every th (not just the tr) — border-
                  collapse plus sticky positioning otherwise leaves a thin
                  seam between the two header rows where the body's own
                  background shows through while scrolling, since a sticky
                  cell can't reliably inherit its row's background during
                  repositioning. Doctor is additionally sticky left-0 so it
                  stays put during horizontal scroll too (see the matching
                  td below) — z-20 keeps this one corner cell above both
                  the rest of the sticky header row and the sticky body
                  column it sits atop. */}
              <tr className="text-[10px] uppercase tracking-wide text-ink-muted">
                {/* A fixed width, not one measured off the pills: with an
                    auto-width column, collapsing a section removes the rows
                    that happened to be setting it and every column to the
                    right jumps sideways. 11rem fits the longest surname the
                    roster holds at this size, and a longer one truncates in
                    its pill rather than moving the grid. */}
                <th style={{ width: doctorColWidth, minWidth: doctorColWidth }} className={`sticky left-0 z-20 border-b border-r border-slate-line bg-canvas-sunken px-2 py-1.5 text-left ${DOCTOR_COLUMN}`} rowSpan={2}>Doctor</th>
                <th className="border-b border-r border-slate-line bg-canvas-sunken px-2 py-1.5 text-center" colSpan={3}>Totals</th>
                <th className="border-b border-r border-slate-line bg-canvas-sunken px-2 py-1.5 text-center" colSpan={WEEKDAY_COLUMNS.length}>Weekday</th>
                <th className="border-b border-r border-slate-line bg-canvas-sunken px-2 py-1.5 text-center" colSpan={WEEKEND_COLUMNS.length}>Weekend</th>
                <th className="border-b border-r border-slate-line bg-canvas-sunken px-2 py-1.5 text-center" colSpan={PH_WEEKDAY_COLUMNS.length}>PH (Weekday)</th>
                <th className="border-b border-r border-slate-line bg-canvas-sunken px-2 py-1.5 text-center" colSpan={PH_WEEKEND_COLUMNS.length}>PH (Weekend)</th>
                <th className={`border-b bg-canvas-sunken px-2 py-1.5 text-center ${leaveOpen ? 'border-r border-slate-line' : ''}`} colSpan={2}>PH Lieu</th>
                {leaveOpen && (
                  <th className="border-b border-slate-line bg-canvas-sunken px-2 py-1.5 text-center" colSpan={1 + Object.keys(LEAVE_TYPE_LABELS).length}>Leave</th>
                )}
              </tr>
              <tr className="text-[10px] text-ink-muted">
                <th className="border-b border-slate-line bg-canvas-sunken px-2 py-1 font-medium">Target</th>
                <th className="border-b border-slate-line bg-canvas-sunken px-2 py-1 font-medium">Worked</th>
                <th className="border-b border-slate-line bg-canvas-sunken px-2 py-1 font-medium">Locum</th>
                {WEEKDAY_COLUMNS.map(c => <th key={c.code} className="border-b border-slate-line bg-canvas-sunken px-2 py-1 font-medium">{c.label}</th>)}
                {WEEKEND_COLUMNS.map(c => <th key={c.code} className="border-b border-slate-line bg-canvas-sunken px-2 py-1 font-medium">{c.label}</th>)}
                {PH_WEEKDAY_COLUMNS.map(c => <th key={c.code} className="border-b border-slate-line bg-canvas-sunken px-2 py-1 font-medium">{c.label}</th>)}
                {PH_WEEKEND_COLUMNS.map(c => <th key={c.code} className="border-b border-slate-line bg-canvas-sunken px-2 py-1 font-medium">{c.label}</th>)}
                <th className="border-b border-slate-line bg-canvas-sunken px-2 py-1 font-medium">Lieu Owed</th>
                <th className="border-b border-slate-line bg-canvas-sunken px-2 py-1 font-medium">Lieu Taken</th>
                {leaveOpen && (
                  <>
                    <th className="border-b border-slate-line bg-canvas-sunken px-2 py-1 font-medium" title="Calendar days away this month">Days away</th>
                    <th className="border-b border-slate-line bg-canvas-sunken px-2 py-1 text-left font-medium">Breakdown</th>
                  </>
                )}
              </tr>
            </thead>
            {/* Internal grid lines are `slate-hairline`, declared on the
                cells themselves (both directions) rather than the column
                lines on the cell and the row separator on the <tr>: a
                row-level border paints lighter than a cell-level one at
                phone pixel ratios, which is what made the columns read as
                noticeably thicker than the rows. The last row drops its
                bottom line so it doesn't double up against the container's
                own rounded frame. */}
            <tbody className="[&>tr:last-child>td]:border-b-0">
              {groups.map(group => (
                <Fragment key={group.key}>
                  <tr
                    onClick={() => setCollapsedGroups(c => ({ ...c, [group.key]: !c[group.key] }))}
                    className="cursor-pointer transition-[filter] hover:brightness-110 active:brightness-110"
                  >
                    {/* Full width of the table, like every other group
                        header in the app (LeaveMatrix, the rotations
                        matrix) — it used to be a fixed 18rem, which left
                        the bar stopping short of the table's right edge
                        with the remaining columns bare beside it. Still
                        sticky, so the label and chevron stay on screen
                        however far the twenty columns have been scrolled. */}
                    <td colSpan={columnCount} className="border-b border-slate-hairline bg-canvas p-1">
                      <SectionBar label={group.label} count={group.rows.length} collapsed={collapsedGroups[group.key]} />
                    </td>
                  </tr>
                  {!collapsedGroups[group.key] && group.rows.map(row => {
                const band = hoursBand(row)
                // The signed-in doctor's own row: a soft `canvas-cool`
                // fill plus a teal accent bar down its leading edge. The
                // fill alone used to be `canvas-sunken` — the header's exact
                // colour — so the highlighted row read as a second header;
                // the marker now carries the "this one is you" signal, which
                // frees the fill to stay light enough that the row never
                // competes with the header.
                const isMe = row.profileId === profile?.id
                const { isSelected, ...selection } = rowProps(row.profileId, {
                  // "This one is you" is a permanent property of the row;
                  // selection is something the admin just did. The selected
                  // fill wins while it is on, and the accent bar down the
                  // leading edge still says which row is theirs.
                  restClassName: isMe ? 'bg-canvas-cool' : '',
                })
                return (
                  <tr key={row.profileId} {...selection}>
                    {/* Sticky left-0 so Doctor stays visible during horizontal
                        scroll (see the matching th above) — needs its own
                        explicit background (matching the row's own, plain or
                        highlighted) rather than the tr's, same reasoning as
                        the header seam fix above: a sticky cell can't rely on
                        inheriting a background through the row during
                        repositioning. whitespace-nowrap on the name pill
                        keeps it on one line, which combined with this table's
                        auto layout (no table-fixed) is what actually shrinks
                        the column to fit its longest line instead of an
                        arbitrary fixed width — so what goes in the pill is
                        what sets the column's width. */}
                    <td
                      title={`${row.name} ${row.surname}`}
                      style={{ width: doctorColWidth, minWidth: doctorColWidth }}
                      className={`sticky left-0 z-[1] border-b border-b-slate-hairline border-r border-r-slate-line px-2 py-1.5 align-top ${DOCTOR_COLUMN} ${
                        isSelected ? 'bg-accent-tint' : 'hover:bg-canvas-cool'
                      } ${isMe ? `shadow-[inset_3px_0_0_theme(colors.accent.DEFAULT)] ${isSelected ? '' : 'bg-canvas-cool'}` : (isSelected ? '' : 'bg-canvas')}`}
                    >
                      <div className="flex items-center gap-1.5">
                        <span
                          className="min-w-0 truncate whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-medium"
                          style={swatch.fill(row.colorCode || '#4A90D9', { text: true })}
                        >
                          {fullDoctorName(row, displayNames.get(row.profileId) ?? row.surname)}
                        </span>
                      </div>
                      {/* EC Intern / OT Intern, not a bare "Intern" — which
                          is what the raw category says for both, and what
                          All Leave already resolves. `contract_type` is what
                          separates them (see columnForLeaveCategory), and it
                          is already on the row. */}
                      <p className="mt-0.5 text-[10px] text-ink-muted">{labelForLeaveCategory(row.category, row.contractType)}</p>
                    </td>
                    <td className="border-b border-slate-hairline px-2 py-1.5 text-center text-ink-light">
                      {row.minHours}–{row.maxHours}
                      {row.underTracked !== false && Boolean(row.minHours) && row.adjustedMinHours != null && row.adjustedMinHours !== row.minHours && (
                        <span className="block text-[10px] text-ink-muted" title={minimumNote(row)}>min {row.adjustedMinHours} this month</span>
                      )}
                    </td>
                    <td className={`border-b border-slate-hairline px-2 py-1.5 text-center font-semibold ${
                      band === 'over' ? 'bg-flagRed-bg text-flagRed' : band === 'under' ? 'bg-flagAmber-bg text-flagAmber' : 'text-ink'
                    }`}>
                      {row.totalHours}
                    </td>
                    <td className="border-b border-slate-hairline px-2 py-1.5 text-center text-ink-muted">
                      {row.locumHours > 0 ? row.locumHours : '—'}
                    </td>
                    {WEEKDAY_COLUMNS.map(c => (
                      <td key={c.code} className="border-b border-slate-hairline px-2 py-1.5 text-center text-ink-light">{row.shiftsByCode[c.code] || 0}</td>
                    ))}
                    {WEEKEND_COLUMNS.map(c => (
                      <td key={c.code} className="border-b border-slate-hairline px-2 py-1.5 text-center text-ink-light">{row.shiftsByCode[c.code] || 0}</td>
                    ))}
                    {PH_WEEKDAY_COLUMNS.map(c => (
                      <td key={c.code} className="border-b border-slate-hairline px-2 py-1.5 text-center text-ink-light">{row.shiftsByCode[c.code] || 0}</td>
                    ))}
                    {PH_WEEKEND_COLUMNS.map(c => (
                      <td key={c.code} className="border-b border-slate-hairline px-2 py-1.5 text-center text-ink-light">{row.shiftsByCode[c.code] || 0}</td>
                    ))}
                    <td className="border-b border-slate-hairline px-2 py-1.5 text-center text-ink-light">{row.phLieuOwed || '—'}</td>
                    <td className="border-b border-slate-hairline px-2 py-1.5 text-center text-ink-light">{row.phLieuTaken || '—'}</td>
                    {leaveOpen && (
                      <>
                        <td className="border-b border-slate-hairline px-2 py-1.5 text-center text-ink-light">{row.leaveDays || '—'}</td>
                        <td className="border-b border-slate-hairline px-2 py-1.5">
                          <div className="flex flex-wrap gap-1">
                            {Object.entries(row.leaveByType).map(([type, days]) => (
                              <Tag key={type} className="inline-flex items-center gap-1 text-[10px]"><LeaveTypeIcon leaveType={type} variant="bare" size="sm" />{LEAVE_TYPE_LABELS[type] || type}: {days}</Tag>
                            ))}
                            {/* Booked for this month, then cancelled — struck
                                through so it reads as a record, not as leave. */}
                            {Object.entries(row.cancelledLeaveByType).map(([type, days]) => (
                              <Tag key={`cancelled-${type}`} className="text-[10px] opacity-70" >
                                <span className="line-through">{LEAVE_TYPE_LABELS[type] || type}: {days}</span> cancelled
                              </Tag>
                            ))}
                            {Object.keys(row.leaveByType).length === 0 && Object.keys(row.cancelledLeaveByType).length === 0 && <span className="text-ink-muted">—</span>}
                          </div>
                        </td>
                      </>
                    )}
                  </tr>
                )
              })}
                </Fragment>
              ))}
              {filteredRows.length === 0 && (
                <tr>
                  <td colSpan={99} className="p-6 text-center text-sm text-ink-muted">No doctors match this filter.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {!loading && allCollapsed && <ExpandAllButton onExpandAll={() => setCollapsedGroups({})} />}
    </div>
  )
}
