import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('../lib/supabase', () => {
  const rows = [
    { id: 'a', leave_type: 'annual', status: 'approved', date_from: '2999-12-12', date_to: '2999-12-18', profiles: { name: 'Karen', surname: 'Bottomley' } },
    { id: 'b', leave_type: 'study', status: 'approved', date_from: '2999-12-20', date_to: '2999-12-21', profiles: { name: 'Bo', surname: 'Venter' } },
  ]
  const b = { select: () => b, eq: () => b, gte: () => b, order: () => b, then: r => Promise.resolve({ data: rows, error: null }).then(r) }
  return { supabase: { from: () => b } }
})
vi.mock('./LeaveBlockDetail', () => ({ default: ({ request, canCancel }) => <div>DetailStub {request.id} {canCancel ? 'admin' : ''}</div> }))

import ApprovedLeaveSection from './ApprovedLeaveSection'

describe('ApprovedLeaveSection', () => {
  it('is folded until opened, follows the filters, and a row opens Leave details', async () => {
    const user = userEvent.setup()
    render(<ApprovedLeaveSection searchQuery="bott" />)
    const bar = await screen.findByRole('button', { name: /Approved · current and upcoming/ })
    expect(bar).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('Karen Bottomley')).not.toBeInTheDocument()
    await user.click(bar)
    expect(screen.getByText('Karen Bottomley')).toBeInTheDocument()
    expect(screen.queryByText('Bo Venter')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Karen Bottomley.*Open leave details/ }))
    expect(screen.getByText('DetailStub a admin')).toBeInTheDocument()
  })
})
