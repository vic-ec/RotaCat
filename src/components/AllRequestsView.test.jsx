import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import AllRequestsView from './AllRequestsView'

let mockAuth = { isAdmin: true }
vi.mock('../context/AuthContext', () => ({ useAuth: () => mockAuth }))

let mockRows = []
const mockOr = []
vi.mock('../lib/supabase', () => ({
  supabase: {
    from: () => ({
      select: () => ({ or: filter => { mockOr.push(filter); return { order: () => Promise.resolve({ data: mockRows, error: null }) } } }),
    }),
  },
}))
let mockWide = false
vi.mock('../lib/useIsDesktop', () => ({ useIsDesktop: () => mockWide }))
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
    vi.setSystemTime(new Date(2026, 11, 7, 12, 0))
    mockOr.length = 0
    mockAuth = { isAdmin: true }
    mockWide = false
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
    expect(within(march).getAllByText('Ann Mokoena').length).toBeGreaterThan(0)
    expect(within(march).getAllByText('Rejected').length).toBeGreaterThan(0)
    const february = screen.getByTestId('requests-month-2026-02')
    expect(march.compareDocumentPosition(february) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('status chips count and narrow the list', async () => {
    const user = userEvent.setup()
    renderView()
    await screen.findAllByText('Ann Mokoena')
    expect(within(screen.getByRole('group', { name: 'Status' })).getByRole('button', { name: 'All 3' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(within(screen.getByRole('group', { name: 'Status' })).getByRole('button', { name: 'Rejected 1' }))
    expect(screen.queryAllByText('Ann Mokoena')).toHaveLength(0)
    expect(screen.getAllByText('Kay Naidoo').length).toBeGreaterThan(0)
  })

  it('searches by name', async () => {
    const user = userEvent.setup()
    renderView()
    await screen.findAllByText('Ann Mokoena')
    await user.type(screen.getAllByPlaceholderText('Search by name…')[0], 'botha')
    expect(screen.getAllByText('Sam Botha').length).toBeGreaterThan(0)
    expect(screen.queryAllByText('Ann Mokoena')).toHaveLength(0)
  })

  it('admin: a row opens Leave details; a pending one offers Cancel leave and Review in Requests', async () => {
    const user = userEvent.setup()
    renderView()
    await user.click(await screen.findByRole('button', { name: /Ann Mokoena.*Open/ }))
    expect(screen.getByRole('dialog', { name: 'Leave details' })).toHaveTextContent('Detail r1 cancellable')
    expect(screen.queryByRole('button', { name: /Review in Requests/ })).not.toBeInTheDocument()
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }))
    await user.click(screen.getByRole('button', { name: /Sam Botha.*Open/ }))
    // A pending request can be cancelled here too, as well as reviewed.
    expect(screen.getByRole('dialog', { name: 'Leave details' })).toHaveTextContent('Detail r3 cancellable')
    await user.click(screen.getByRole('button', { name: /Review in Requests/ }))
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
    await screen.findAllByText('Ann Mokoena')
    await user.click(screen.getByRole('button', { name: 'Collapse all' }))
    expect(screen.queryAllByText('Ann Mokoena')).toHaveLength(0)
    expect(screen.queryByRole('button', { name: 'Collapse all' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Expand all' }))
    expect(screen.getAllByText('Ann Mokoena').length).toBeGreaterThan(0)
  })

  it('a status chip ticks Status in the Filter (with its count), and Clear all filters resets both', async () => {
    const user = userEvent.setup()
    renderView()
    await screen.findAllByText('Ann Mokoena')
    expect(screen.queryByRole('button', { name: 'Clear all filters' })).not.toBeInTheDocument()
    await user.click(within(screen.getByRole('group', { name: 'Status' })).getByRole('button', { name: 'Approved 1' }))
    const filter = screen.getAllByRole('button', { name: 'Filter' })[0]
    expect(filter).toHaveTextContent('1')
    await user.click(screen.getByRole('button', { name: 'Clear all filters' }))
    expect(within(screen.getByRole('group', { name: 'Status' })).getByRole('button', { name: 'All 3' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getAllByText('Kay Naidoo').length).toBeGreaterThan(0)
  })

  it('filters by leave type from the Filter button', async () => {
    const user = userEvent.setup()
    renderView()
    await screen.findAllByText('Ann Mokoena')
    await user.click(screen.getAllByRole('button', { name: 'Filter' })[0])
    await user.click(screen.getByRole('button', { name: /^Leave type/ }))
    await user.click(screen.getByRole('checkbox', { name: /Study/ }))
    expect(screen.getAllByText('Kay Naidoo').length).toBeGreaterThan(0)
    expect(screen.queryAllByText('Ann Mokoena')).toHaveLength(0)
  })

  it('phone: the status is one dropdown on the year row', async () => {
    const user = userEvent.setup()
    renderView()
    await screen.findAllByText('Ann Mokoena')
    await user.click(screen.getByTitle('Show requests by status'))
    await user.click(screen.getByRole('button', { name: 'Rejected · 1' }))
    expect(screen.queryAllByText('Ann Mokoena')).toHaveLength(0)
    expect(screen.getByTitle('Show requests by status')).toHaveTextContent('Rejected 1')
  })

  it('wide screen: a row shows in the side panel, and clicking it again closes it', async () => {
    mockWide = true
    const user = userEvent.setup()
    renderView()
    const panel = await screen.findByTestId('requests-panel')
    expect(panel).toHaveTextContent('Select a request to see its details.')
    await user.click(await screen.findByRole('button', { name: /Ann Mokoena.*Open/ }))
    expect(panel).toHaveTextContent('Detail r1 cancellable')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Ann Mokoena.*Open/ }))
    expect(panel).toHaveTextContent('Select a request to see its details.')
  })

  it('lists a request for next January in this year too, when it was made or decided this year', async () => {
    mockRows = [
      ...mockRows,
      { ...row('r9', 'Tayla', 'Baron-Urry', 'single_day', '2027-01-18', '2027-01-19', 'rejected'), created_at: '2026-12-03T09:12:08Z', reviewed_at: '2026-12-07T15:10:30Z' },
      // Dated next year and dealt with next year: not this year's.
      { ...row('r10', 'Bo', 'Adams', 'annual', '2027-02-01', '2027-02-05', 'pending'), created_at: '2027-01-04T08:00:00Z' },
    ]
    renderView()
    const january = await screen.findByTestId('requests-month-2027-01')
    expect(within(january).getAllByText('Tayla Baron-Urry').length).toBeGreaterThan(0)
    expect(screen.queryByTestId('requests-month-2027-02')).not.toBeInTheDocument()
    expect(screen.getByText(/4 requests in 2026/)).toBeInTheDocument()
    // The read asks for dates in the year, and for made / decided / cancelled in it.
    expect(mockOr[0]).toMatch(/and\(date_from\.lte\.2026-12-31,date_to\.gte\.2026-01-01\)/)
    expect(mockOr[0]).toMatch(/reviewed_at\.gte\.2025-12-31,reviewed_at\.lt\.2027-01-02/)
  })
})
