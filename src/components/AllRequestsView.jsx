import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CalendarArrowDown, CalendarArrowUp, ChevronRight, ListFilter, Users } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { datesInRange, formatShortDateRange } from '../lib/dateRange'
import { LEAVE_TYPE_LABELS, LEAVE_TYPE_OPTIONS } from '../lib/leaveRequests'
import { labelForLeaveCategory } from '../lib/leaveYearGrid'
import { reviewStatusLabel } from '../lib/statusLabels'
import { allSectionsCollapsed } from '../lib/collapsibleSections'
import DateStepper from './DateStepper'
import Toolbar from './Toolbar'
import SectionBar from './SectionBar'
import ExpandAllButton from './ExpandAllButton'
import LeaveTypeIcon from './LeaveTypeIcon'
import Tag from './Tag'
import Modal from './Modal'
import LeaveBlockDetail from './LeaveBlockDetail'

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const STATUS_TONE = { approved: 'success', rejected: 'danger', cancelled: 'neutral', pending: 'warning' }
const STATUS_CHIPS = ['all', 'approved', 'pending', 'rejected', 'cancelled']
const CHIP_LABEL = { all: 'All', approved: 'Approved', pending: 'Pending', rejected: 'Rejected', cancelled: 'Cancelled' }

// Team Leave → All requests: every leave request of the year, of any type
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
  const [status, setStatus] = useState('all')
  const [leaveType, setLeaveType] = useState('all')
  const [category, setCategory] = useState('all')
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
  const categories = [...new Set(rows.map(categoryOf))].sort()
  const q = search.trim().toLowerCase()
  // Everything but the status chip narrows the list; the chips' own counts
  // come from this, so each reads what tapping it would show.
  const narrowed = rows.filter(r =>
    (leaveType === 'all' || r.leave_type === leaveType)
    && (category === 'all' || categoryOf(r) === category)
    && (!q || `${r.profiles?.name || ''} ${r.profiles?.surname || ''}`.toLowerCase().includes(q)))
  const counts = Object.fromEntries(STATUS_CHIPS.map(s => [s, s === 'all' ? narrowed.length : narrowed.filter(r => r.status === s).length]))
  const shown = narrowed
    .filter(r => status === 'all' || r.status === status)
    .sort((a, b) => sortDirection === 'desc' ? b.date_from.localeCompare(a.date_from) : a.date_from.localeCompare(b.date_from))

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

  const filtersActive = Boolean(q) || leaveType !== 'all' || category !== 'all'
  const clearAll = () => { setSearch(''); setLeaveType('all'); setCategory('all') }

  function openRow(r) {
    if (isAdmin && r.status === 'pending') {
      navigate(`/leave?tab=requests&request=${encodeURIComponent(r.id)}`)
      return
    }
    setDetail(r)
  }

  return (
    <div className="mx-auto md:max-w-3xl">
      <div className="mb-3">
        <DateStepper unit="year" year={year} onChange={setYear} nowrap showToday={false} />
      </div>
      <Toolbar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search by name…"
        mobileMode="inline"
        sortFacets={[{
          key: 'sort',
          icon: sortDirection === 'desc' ? <CalendarArrowUp className="h-4 w-4" /> : <CalendarArrowDown className="h-4 w-4" />,
          label: 'Sort',
          value: sortDirection, onChange: setSortDirection,
          options: [{ value: 'desc', label: 'Newest first' }, { value: 'asc', label: 'Oldest first' }],
          isActive: sortDirection !== 'desc',
        }]}
        filterFacets={[
          {
            key: 'type', icon: <ListFilter className="h-4 w-4" />, label: 'Leave type',
            value: leaveType, onChange: setLeaveType,
            options: [{ value: 'all', label: 'All leave types' }, ...LEAVE_TYPE_OPTIONS, { value: 'weekend_exception', label: 'Weekend off' }],
            isActive: leaveType !== 'all',
          },
          {
            key: 'category', icon: <Users className="h-4 w-4" />, label: 'Category',
            value: category, onChange: setCategory,
            options: [{ value: 'all', label: 'All categories' }, ...categories.map(c => ({ value: c, label: c }))],
            isActive: category !== 'all',
          },
        ]}
        active={filtersActive}
        onClearAll={clearAll}
      />

      <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Status">
        {STATUS_CHIPS.filter(s => s === 'all' || counts[s] > 0 || status === s).map(s => (
          <button
            key={s}
            type="button"
            aria-pressed={status === s}
            onClick={() => setStatus(s)}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
              status === s ? 'border-accent bg-accent text-white' : 'border-slate-line bg-canvas-raised text-ink-light hover:bg-canvas-sunken'
            }`}
          >
            {CHIP_LABEL[s]} {counts[s]}
          </button>
        ))}
      </div>

      {loading ? (
        <p className="text-sm text-ink-muted">Loading requests…</p>
      ) : error ? (
        <p className="text-sm text-flagRed">{error}</p>
      ) : months.length === 0 ? (
        <div className="card p-8 text-center text-sm text-ink-muted">
          No requests match {filtersActive || status !== 'all' ? 'these filters' : `for ${year}`}.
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
          {allSectionsCollapsed(months, collapsed) && <ExpandAllButton onExpandAll={() => setCollapsed({})} />}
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
