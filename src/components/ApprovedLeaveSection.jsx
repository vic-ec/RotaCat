import { useEffect, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { todayStr, formatShortDateRange } from '../lib/dateRange'
import { LEAVE_TYPE_LABELS } from '../lib/leaveRequests'
import LeaveTypeIcon from './LeaveTypeIcon'
import SectionBar from './SectionBar'
import Modal from './Modal'
import LeaveBlockDetail from './LeaveBlockDetail'

// Under the admin Requests queue: approved leave that is current or still
// to come, so its dates can be changed (or it can be cancelled) from the
// same page the request was approved on. A row opens Leave details, which
// carries "Change dates" and "Cancel leave". Folded until wanted; follows
// the queue's search and leave-type filter. Leave already over is in Team
// Leave → All Leave.
export default function ApprovedLeaveSection({ searchQuery = '', leaveTypeFilter = 'all' }) {
  const [rows, setRows] = useState([])
  const [collapsed, setCollapsed] = useState(true)
  const [detail, setDetail] = useState(null)

  async function load() {
    const { data } = await supabase
      .from('leave_requests')
      .select('*, profiles!leave_requests_profile_id_fkey(name, surname, category, contract_type)')
      .eq('status', 'approved')
      .gte('date_to', todayStr())
      .order('date_from', { ascending: true })
    setRows(data || [])
  }
  useEffect(() => { load() }, [])

  const q = searchQuery.trim().toLowerCase()
  const shown = rows.filter(r => (leaveTypeFilter === 'all' || r.leave_type === leaveTypeFilter)
    && (!q || `${r.profiles?.surname || ''} ${r.profiles?.name || ''}`.toLowerCase().includes(q)))
  if (rows.length === 0) return null

  return (
    <section className="mt-6" data-testid="approved-leave-section">
      <SectionBar label="Approved · current and upcoming" count={shown.length} collapsed={collapsed} onToggle={() => setCollapsed(c => !c)} />
      {!collapsed && (
        <div className="card mt-2 divide-y divide-slate-line overflow-hidden">
          {shown.length === 0 && <p className="px-4 py-3 text-sm text-ink-muted">No approved leave matches these filters.</p>}
          {shown.map(r => {
            const name = `${r.profiles?.name || ''} ${r.profiles?.surname || ''}`.trim() || 'Doctor'
            const from = r.date_from.slice(0, 10)
            const to = r.date_to.slice(0, 10)
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => setDetail(r)}
                aria-haspopup="dialog"
                aria-label={`${name}, ${LEAVE_TYPE_LABELS[r.leave_type] || 'leave'}, ${formatShortDateRange(from, to)}. Open leave details`}
                className="flex min-h-[44px] w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-canvas-sunken active:bg-canvas-sunken"
              >
                <LeaveTypeIcon leaveType={r.leave_type} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-ink">{name}</span>
                  <span className="block truncate text-xs text-ink-muted">
                    {LEAVE_TYPE_LABELS[r.leave_type] || r.leave_type} · {formatShortDateRange(from, to)} {to.slice(0, 4)}
                  </span>
                </span>
                <ChevronRight className="h-4 w-4 flex-shrink-0 text-ink-muted" aria-hidden="true" />
              </button>
            )
          })}
        </div>
      )}
      {detail && (
        <Modal title="Leave details" onClose={() => setDetail(null)}>
          <LeaveBlockDetail request={detail} canCancel onCancelled={() => { setDetail(null); load() }} />
        </Modal>
      )}
    </section>
  )
}
