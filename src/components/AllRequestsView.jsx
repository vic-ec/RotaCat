import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CalendarArrowDown, CalendarArrowUp, ChevronRight, ChevronsDownUp, ChevronsUpDown, ListChecks } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { datesInRange, formatShortDateRange } from '../lib/dateRange'
import { LEAVE_TYPE_LABELS, LEAVE_TYPE_OPTIONS } from '../lib/leaveRequests'
import { labelForLeaveCategory, columnForLeaveCategory, LEAVE_CAPACITY_COLUMNS, LEAVE_OTHER_COLUMN } from '../lib/leaveYearGrid'
import { CONTRACT_TYPE_ORDER, CONTRACT_TYPE_LABEL } from '../lib/doctorSort'
import { reviewStatusLabel } from '../lib/statusLabels'
import { allSectionsCollapsed } from '../lib/collapsibleSections'
import DateStepper from './DateStepper'
import { QuickSelectButton } from './Toolbar'
import FilterPanel from './FilterPanel'
import ClearFiltersButton from './ClearFiltersButton'
import FloatingActionMenu from './FloatingActionMenu'
import ClearableInput from './ClearableInput'
import SectionBar from './SectionBar'
import LeaveTypeIcon from './LeaveTypeIcon'
import Tag from './Tag'
import Modal from './Modal'
import LeaveBlockDetail from './LeaveBlockDetail'

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const STATUS_TONE = { approved: 'success', rejected: 'danger', cancelled: 'neutral', pending: 'warning' }
const STATUS_CHIPS = ['all', 'approved', 'pending', 'rejected', 'cancelled']
const CHIP_LABEL = { all: 'All', approved: 'Approved', pending: 'Pending', rejected: 'Rejected', cancelled: 'Cancelled' }
// The same Category groups All Leave filters by.
const CATEGORY_OPTIONS = [
  ...LEAVE_CAPACITY_COLUMNS.map(c => ({ value: c.key, label: c.label })),
  { value: LEAVE_OTHER_COLUMN.key, label: LEAVE_OTHER_COLUMN.label },
]
const STATUS_OPTIONS = STATUS_CHIPS.filter(s => s !== 'all').map(s => ({ value: s, label: CHIP_LABEL[s] }))
const LEAVE_TYPE_FILTER_OPTIONS = [...LEAVE_TYPE_OPTIONS, { value: 'weekend_exception', label: 'Weekend off' }]
const CONTRACT_OPTIONS = CONTRACT_TYPE_ORDER.map(c => ({ value: c, label: CONTRACT_TYPE_LABEL[c] }))

// Team Leave → All Requests: every leave request of the year, of any type
// and any status, in one list — the record the other pages each show only
// part of (Requests: pending and upcoming approved; All Leave: day counts;
// My Year: one doctor). Grouped by the month the leave starts in, newest
// first by default. What a viewer gets is whatever leave_select RLS
// returns for them: everything for an admin, approved leave for a clerk.
//
// A row opens Leave details in place (an admin may cancel from there), or,
// for an admin and a pending request, Requests with that request open so
// it can be decided.
//
// Export is planned but not scoped yet.
export default function AllRequestsView() {
  const { isAdmin } = useAuth()
  const navigate = useNavigate()
  const [year, setYear] = useState(() => new Date().getFullYear())
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  // The Filter button's groups, as on All Leave: each a Set, empty = all.
  // The status chips are a shortcut onto the Status group.
  const [statusFilter, setStatusFilter] = useState(new Set())
  const [leaveTypeFilter, setLeaveTypeFilter] = useState(new Set())
  const [categoryFilter, setCategoryFilter] = useState(new Set())
  const [doctorFilter, setDoctorFilter] = useState(new Set())
  const [contractFilter, setContractFilter] = useState(new Set())
  const [sortDirection, setSortDirection] = useState('desc')
  const [collapsed, setCollapsed] = useState({})
  const [detail, setDetail] = useState(null)

  async function load() {
    setLoading(true)
    setError('')
    const { data, error: err } = await supabase
      .from('leave_requests')
      .select('*, profiles!leave_requests_profile_id_fkey(name, surname, category, contract_type)')
      .lte('date_from', `${year}-12-31`)
      .gte('date_to', `${year}-01-01`)
      .order('date_from', { ascending: false })
    if (err) setError(err.message)
    setRows(data || [])
    setLoading(false)
  }
  useEffect(() => { load() }, [year]) // eslint-disable-line react-hooks/exhaustive-deps -- load is redefined every render

  const categoryOf = r => labelForLeaveCategory(r.profiles?.category, r.profiles?.contract_type) || 'Other'
  const columnOf = r => columnForLeaveCategory(r.profiles?.category, r.profiles?.contract_type) ?? LEAVE_OTHER_COLUMN.key
  const nameOf = r => `${r.profiles?.name || ''} ${r.profiles?.surname || ''}`.trim()
  const doctorOptions = [...new Map(rows.map(r => [r.profile_id, r])).values()]
    .sort((a, b) => (a.profiles?.surname || '').localeCompare(b.profiles?.surname || ''))
    .map(r => ({ value: r.profile_id, label: `${r.profiles?.surname || ''}, ${r.profiles?.name || ''}` }))
  const q = search.trim().toLowerCase()
  // Everything but status narrows the list; the chips' own counts come from
  // this, so each reads what tapping it would show.
  const narrowed = rows.filter(r =>
    (leaveTypeFilter.size === 0 || leaveTypeFilter.has(r.leave_type))
    && (categoryFilter.size === 0 || categoryFilter.has(columnOf(r)))
    && (doctorFilter.size === 0 || doctorFilter.has(r.profile_id))
    && (contractFilter.size === 0 || contractFilter.has(r.profiles?.contract_type))
    && (!q || nameOf(r).toLowerCase().includes(q)))
  const counts = Object.fromEntries(STATUS_CHIPS.map(s => [s, s === 'all' ? narrowed.length : narrowed.filter(r => r.status === s).length]))
  const shown = narrowed
    .filter(r => statusFilter.size === 0 || statusFilter.has(r.status))
    .sort((a, b) => sortDirection === 'desc' ? b.date_from.localeCompare(a.date_from) : a.date_from.localeCompare(b.date_from))
  // A chip is "on" when the Status group holds exactly its status (All:
  // nothing ticked).
  const chipOn = s => (s === 'all' ? statusFilter.size === 0 : statusFilter.size === 1 && statusFilter.has(s))
  const pickChip = s => setStatusFilter(s === 'all' ? new Set() : new Set([s]))
  // The one status the chips show as on, or null when the Filter holds
  // several.
  const currentChip = STATUS_CHIPS.find(chipOn) ?? null

  // Months in list order, each holding its requests. A request sits under
  // the month it starts in, so one that began last December and runs into
  // this January heads this year's list under December of last year.
  const months = []
  for (const r of shown) {
    const key = r.date_from.slice(0, 7)
    let month = months[months.length - 1]
    if (!month || month.key !== key) { month = { key, rows: [] }; months.push(month) }
    month.rows.push(r)
  }
  const daysOf = r => (r.leave_type === 'annual' && r.annual_leave_days != null ? r.annual_leave_days : datesInRange(r.date_from.slice(0, 10), r.date_to.slice(0, 10)).length)

  const filterGroups = [
    { key: 'category', label: 'Category', options: CATEGORY_OPTIONS, selected: categoryFilter, onChange: next => { setCategoryFilter(next); setDoctorFilter(new Set()) } },
    { key: 'doctor', label: 'Doctor', options: doctorOptions, selected: doctorFilter, onChange: setDoctorFilter, alwaysSearchable: true },
    { key: 'status', label: 'Status', options: STATUS_OPTIONS, selected: statusFilter, onChange: setStatusFilter },
    { key: 'contractType', label: 'Contract type', options: CONTRACT_OPTIONS, selected: contractFilter, onChange: setContractFilter },
    { key: 'leaveType', label: 'Leave type', options: LEAVE_TYPE_FILTER_OPTIONS, selected: leaveTypeFilter, onChange: setLeaveTypeFilter },
  ]
  const activeFilterCount = filterGroups.reduce((n, g) => n + g.selected.size, 0)
  const filtersActive = Boolean(q) || activeFilterCount > 0
  const clearAll = () => {
    setSearch('')
    for (const g of filterGroups) g.onChange(new Set())
  }
  const sortFacet = {
    key: 'sort',
    icon: sortDirection === 'desc' ? <CalendarArrowUp className="h-4 w-4" /> : <CalendarArrowDown className="h-4 w-4" />,
    label: 'Sort',
    value: sortDirection, onChange: setSortDirection,
    options: [{ value: 'desc', label: 'Newest first' }, { value: 'asc', label: 'Oldest first' }],
    isActive: sortDirection !== 'desc',
  }
  // Without `key`: React warns about a key arriving through a spread.
  const sortFacetProps = { ...sortFacet, key: undefined }
  const allCollapsed = allSectionsCollapsed(months, collapsed)

  function openRow(r) {
    if (isAdmin && r.status === 'pending') {
      navigate(`/leave?tab=requests&request=${encodeURIComponent(r.id)}`)
      return
    }
    setDetail(r)
  }

  return (
    <div className="mx-auto md:max-w-3xl">
      {/* One row, as on All Leave: search, Sort, Filter and Clear on the
          left, the year at the right edge. On a phone only the year stays
          on the row; search, Sort and Filter move to the floating menu. */}
      <div className="mb-3 flex flex-nowrap items-center gap-2">
        <div className="hidden min-w-0 flex-1 items-center gap-2 md:flex">
          <div className="min-w-[7rem] max-w-[20rem] flex-1">
            <ClearableInput
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search by name…"
              className="input-field"
              clearLabel="Clear search"
            />
          </div>
          <QuickSelectButton {...sortFacetProps} labelFrom="xl" hint="Sort by start date" />
          <FilterPanel groups={filterGroups} labelFrom="xl" hint="Filter by category, doctor, status, contract or leave type" />
          {filtersActive && <ClearFiltersButton onClick={clearAll} />}
        </div>
        {/* Phone: the status bar would not fit across, so it is one
            dropdown here, on the year's row. */}
        <div className="md:hidden">
          <QuickSelectButton
            icon={<ListChecks className="h-4 w-4" />}
            label={`${CHIP_LABEL[currentChip] || 'Some statuses'} ${currentChip ? counts[currentChip] : shown.length}`}
            value={currentChip}
            onChange={pickChip}
            options={STATUS_CHIPS.filter(s => s === 'all' || counts[s] > 0 || chipOn(s)).map(s => ({ value: s, label: `${CHIP_LABEL[s]} · ${counts[s]}` }))}
            isActive={currentChip !== 'all'}
            labelFrom="always"
            hint="Show requests by status"
          />
        </div>
        <div className="ml-auto flex flex-shrink-0 items-center gap-2">
          {months.length > 1 && (
            <button
              type="button"
              onClick={() => setCollapsed(allCollapsed ? {} : Object.fromEntries(months.map(m => [m.key, true])))}
              aria-label={allCollapsed ? 'Expand all' : 'Collapse all'}
              title={allCollapsed ? 'Expand all months' : 'Collapse all months'}
              className="btn-utility h-[30px] w-[30px] flex-shrink-0 p-0"
            >
              {allCollapsed ? <ChevronsUpDown className="h-4 w-4" /> : <ChevronsDownUp className="h-4 w-4" />}
            </button>
          )}
          <DateStepper unit="year" year={year} onChange={setYear} nowrap showToday={false} />
        </div>
      </div>

      <FloatingActionMenu
        search={{ value: search, onChange: setSearch, placeholder: 'Search by name…' }}
        sort={{ facets: [sortFacet], active: sortFacet.isActive }}
        filter={{ groups: filterGroups, active: filtersActive, onClearAll: clearAll, sheetTitle: 'Filters' }}
      />

      {/* Status: one segmented control, the app's switch for "which of
          these" (as the roster's view switch), each with its count. A phone
          gets a dropdown on the year's row instead (above). */}
      <div className="mb-3 hidden md:block">
        <div className="seg-track h-[30px]" role="group" aria-label="Status">
          {STATUS_CHIPS.filter(s => s === 'all' || counts[s] > 0 || chipOn(s)).map(s => (
            <button
              key={s}
              type="button"
              aria-pressed={chipOn(s)}
              aria-label={`${CHIP_LABEL[s]} ${counts[s]}`}
              onClick={() => pickChip(s)}
              className={`flex items-center gap-1.5 whitespace-nowrap rounded px-3 text-xs font-medium transition-colors ${
                chipOn(s) ? 'seg-on' : 'text-ink-light hover:bg-canvas-sunken active:bg-canvas-sunken'
              }`}
            >
              {CHIP_LABEL[s]}
              <span className={chipOn(s) ? 'opacity-80' : 'text-ink-muted'}>{counts[s]}</span>
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <p className="text-sm text-ink-muted">Loading requests…</p>
      ) : error ? (
        <p className="text-sm text-flagRed">{error}</p>
      ) : months.length === 0 ? (
        <div className="card p-8 text-center text-sm text-ink-muted">
          No requests match {filtersActive ? 'these filters' : `for ${year}`}.
        </div>
      ) : (
        <>
          {months.map(month => {
            const [y, m] = month.key.split('-').map(Number)
            const days = month.rows.reduce((sum, r) => sum + daysOf(r), 0)
            return (
              <section key={month.key} className="mb-3" data-testid={`requests-month-${month.key}`}>
                <SectionBar
                  label={`${MONTH_NAMES[m - 1]} ${y}`}
                  count={`${month.rows.length} ${month.rows.length === 1 ? 'request' : 'requests'} · ${days} ${days === 1 ? 'day' : 'days'}`}
                  collapsed={Boolean(collapsed[month.key])}
                  onToggle={() => setCollapsed(c => ({ ...c, [month.key]: !c[month.key] }))}
                  className="mb-2"
                />
                {!collapsed[month.key] && (
                  <div className="card divide-y divide-slate-line overflow-hidden">
                    {month.rows.map(r => {
                      const name = `${r.profiles?.name || ''} ${r.profiles?.surname || ''}`.trim() || 'Doctor'
                      const from = r.date_from.slice(0, 10)
                      const to = r.date_to.slice(0, 10)
                      const d = daysOf(r)
                      const typeLabel = LEAVE_TYPE_LABELS[r.leave_type] || (r.leave_type === 'weekend_exception' ? 'Weekend off' : r.leave_type)
                      return (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => openRow(r)}
                          aria-label={`${name}, ${typeLabel}, ${formatShortDateRange(from, to)}, ${reviewStatusLabel(r.status)}. Open`}
                          className="flex min-h-[44px] w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-canvas-sunken active:bg-canvas-sunken"
                        >
                          <LeaveTypeIcon leaveType={r.leave_type} size="sm" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-ink">{name}</span>
                            <span className="block truncate text-xs text-ink-muted">
                              <span className="hidden sm:inline">{categoryOf(r)} · </span>{typeLabel} · {formatShortDateRange(from, to)}
                            </span>
                          </span>
                          <span className="hidden w-14 flex-shrink-0 text-right text-xs text-ink-muted sm:block">
                            {r.leave_type === 'weekend_exception' ? '—' : `${d} ${d === 1 ? 'day' : 'days'}`}
                          </span>
                          <Tag variant="status" tone={STATUS_TONE[r.status] || 'neutral'}>{reviewStatusLabel(r.status)}</Tag>
                          <ChevronRight className="h-4 w-4 flex-shrink-0 text-ink-muted" aria-hidden="true" />
                        </button>
                      )
                    })}
                  </div>
                )}
              </section>
            )
          })}
          <p className="mt-2 text-xs text-ink-muted">
            {shown.length} {shown.length === 1 ? 'request' : 'requests'} touching {year}{isAdmin ? '' : ' · approved leave only'}
          </p>
        </>
      )}

      {detail && (
        <Modal title="Leave details" onClose={() => setDetail(null)}>
          <LeaveBlockDetail
            request={detail}
            canCancel={isAdmin}
            onCancelled={() => { setDetail(null); load() }}
          />
        </Modal>
      )}
    </div>
  )
}
