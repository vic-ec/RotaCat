import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import AllRequestsView from './AllRequestsView'

let mockAuth = { isAdmin: true }
vi.mock('../context/AuthContext', () => ({ useAuth: () => mockAuth }))

let mockRows = []
vi.mock('../lib/supabase', () => ({
  supabase: {
    from: () => ({
      select: () => ({ lte: () => ({ gte: () => ({ order: () => Promise.resolve({ data: mockRows, error: null }) }) }) }),
    }),
  },
}))
vi.mock('./LeaveBlockDetail', () => ({ default: ({ request, canCancel }) => <p>Detail {request.id} {canCancel ? 'cancellable' : 'read-only'}</p> }))

const row = (id, name, surname, leave_type, date_from, date_to, status, category = 'MO') => ({
  id, leave_type, date_from, date_to, status, annual_leave_days: null,
  profiles: { name, surname, category, contract_type: 'full' },
})

function Probe() {
  const location = useLocation()
  return <p data-testid="probe">{location.pathname}{location.search}</p>
}

function renderView() {
  return render(
    <MemoryRouter initialEntries={['/leave?tab=team&sub=requests']}>
      <Routes><Route path="/leave" element={<><AllRequestsView /><Probe /></>} /></Routes>
    </MemoryRouter>
  )
}

describe('AllRequestsView', () => {
  beforeEach(() => {
    mockAuth = { isAdmin: true }
    mockRows = [
      row('r1', 'Ann', 'Mokoena', 'sick', '2026-03-02', '2026-03-03', 'approved'),
      row('r2', 'Kay', 'Naidoo', 'study', '2026-03-13', '2026-03-13', 'rejected', 'Intern'),
      row('r3', 'Sam', 'Botha', 'special_leave', '2026-02-04', '2026-02-06', 'pending'),
    ]
  })

  it('lists every request, grouped by start month, newest month first, with day totals', async () => {
    renderView()
    const march = await screen.findByTestId('requests-month-2026-03')
    expect(within(march).getByRole('button', { name: /March 2026/ })).toHaveTextContent('2 requests · 3 days')
    expect(within(march).getByText('Ann Mokoena')).toBeInTheDocument()
    expect(within(march).getByText('Rejected')).toBeInTheDocument()
    const february = screen.getByTestId('requests-month-2026-02')
    expect(march.compareDocumentPosition(february) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('status chips count and narrow the list', async () => {
    const user = userEvent.setup()
    renderView()
    await screen.findByText('Ann Mokoena')
    expect(within(screen.getByRole('group', { name: 'Status' })).getByRole('button', { name: 'All 3' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(within(screen.getByRole('group', { name: 'Status' })).getByRole('button', { name: 'Rejected 1' }))
    expect(screen.queryByText('Ann Mokoena')).not.toBeInTheDocument()
    expect(screen.getByText('Kay Naidoo')).toBeInTheDocument()
  })

  it('searches by name', async () => {
    const user = userEvent.setup()
    renderView()
    await screen.findByText('Ann Mokoena')
    await user.type(screen.getAllByPlaceholderText('Search by name…')[0], 'botha')
    expect(screen.getByText('Sam Botha')).toBeInTheDocument()
    expect(screen.queryByText('Ann Mokoena')).not.toBeInTheDocument()
  })

  it('admin: a decided row opens Leave details, a pending one opens it on Requests', async () => {
    const user = userEvent.setup()
    renderView()
    await user.click(await screen.findByRole('button', { name: /Ann Mokoena.*Open/ }))
    expect(screen.getByRole('dialog', { name: 'Leave details' })).toHaveTextContent('Detail r1 cancellable')
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }))
    await user.click(screen.getByRole('button', { name: /Sam Botha.*Open/ }))
    expect(screen.getByTestId('probe')).toHaveTextContent('/leave?tab=requests&request=r3')
  })

  it('clerk: Leave details is read-only', async () => {
    mockAuth = { isAdmin: false }
    mockRows = [row('r1', 'Ann', 'Mokoena', 'sick', '2026-03-02', '2026-03-03', 'approved')]
    const user = userEvent.setup()
    renderView()
    await user.click(await screen.findByRole('button', { name: /Ann Mokoena.*Open/ }))
    expect(screen.getByRole('dialog', { name: 'Leave details' })).toHaveTextContent('Detail r1 read-only')
  })

  it('Collapse all folds every month; Expand all brings them back', async () => {
    const user = userEvent.setup()
    renderView()
    await screen.findByText('Ann Mokoena')
    await user.click(screen.getByRole('button', { name: 'Collapse all' }))
    expect(screen.queryByText('Ann Mokoena')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Collapse all' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Expand all' }))
    expect(screen.getByText('Ann Mokoena')).toBeInTheDocument()
  })

  it('a status chip ticks Status in the Filter (with its count), and Clear all filters resets both', async () => {
    const user = userEvent.setup()
    renderView()
    await screen.findByText('Ann Mokoena')
    expect(screen.queryByRole('button', { name: 'Clear all filters' })).not.toBeInTheDocument()
    await user.click(within(screen.getByRole('group', { name: 'Status' })).getByRole('button', { name: 'Approved 1' }))
    const filter = screen.getAllByRole('button', { name: 'Filter' })[0]
    expect(filter).toHaveTextContent('1')
    await user.click(screen.getByRole('button', { name: 'Clear all filters' }))
    expect(within(screen.getByRole('group', { name: 'Status' })).getByRole('button', { name: 'All 3' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('Kay Naidoo')).toBeInTheDocument()
  })

  it('filters by leave type from the Filter button', async () => {
    const user = userEvent.setup()
    renderView()
    await screen.findByText('Ann Mokoena')
    await user.click(screen.getAllByRole('button', { name: 'Filter' })[0])
    await user.click(screen.getByRole('button', { name: /^Leave type/ }))
    await user.click(screen.getByRole('checkbox', { name: /Study/ }))
    expect(screen.getByText('Kay Naidoo')).toBeInTheDocument()
    expect(screen.queryByText('Ann Mokoena')).not.toBeInTheDocument()
  })

  it('phone: the status is one dropdown on the year row', async () => {
    const user = userEvent.setup()
    renderView()
    await screen.findByText('Ann Mokoena')
    await user.click(screen.getByTitle('Show requests by status'))
    await user.click(screen.getByRole('button', { name: 'Rejected · 1' }))
    expect(screen.queryByText('Ann Mokoena')).not.toBeInTheDocument()
    expect(screen.getByTitle('Show requests by status')).toHaveTextContent('Rejected 1')
  })
})

