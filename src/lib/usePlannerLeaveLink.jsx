import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from './supabase'
import Modal from '../components/Modal'
import LeaveBlockDetail from '../components/LeaveBlockDetail'

// Planner rows that open the leave request behind them — the people listed
// in a planner's right-hand panel (Selected day, Selected weekend, the
// month's On leave list). Admin only: only an admin may open someone
// else's request.
//   - approved: the same Leave details window as Requests → Approved
//     (Change dates, Cancel leave), opened in place over the planner
//   - pending: Requests with that request's drawer open, `from=<planner>`
//     so Requests offers "‹ Special planner" back
//
// usePlannerLeaveLink() returns { canOpen, open, modal }: render `modal`
// once, inside the panel (inside a phone sheet, so a tap in the window
// counts as inside the sheet and doesn't close it).
export function usePlannerLeaveLink({ onChanged } = {}) {
  const { isAdmin } = useAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [detail, setDetail] = useState(null)

  const canOpen = entry => Boolean(isAdmin && entry?.id)

  async function open(entry) {
    if (!canOpen(entry)) return
    if (entry.status === 'pending') {
      const sub = searchParams.get('sub')
      navigate(`/leave?tab=requests&request=${encodeURIComponent(entry.id)}${sub ? `&from=${encodeURIComponent(sub)}` : ''}`)
      return
    }
    const { data } = await supabase
      .from('leave_requests')
      .select('*, profiles!leave_requests_profile_id_fkey(name, surname, category, contract_type)')
      .eq('id', entry.id)
      .maybeSingle()
    if (data) setDetail(data)
  }

  const modal = detail && (
    <Modal title="Leave details" onClose={() => setDetail(null)}>
      <LeaveBlockDetail request={detail} canCancel onCancelled={() => { setDetail(null); onChanged?.() }} />
    </Modal>
  )

  return { canOpen, open, modal }
}
