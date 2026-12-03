import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import LeaveApprovalQueue from './LeaveApprovalQueue'

function renderQueue(props) {
  return render(<LeaveApprovalQueue {...props} />, { wrapper: MemoryRouter })
}

function LocationProbe() {
  const location = useLocation()
  return <p data-testid="location-probe">{location.pathname}{location.search}</p>
}

function renderQueueWithLocationProbe(props, url = '/leave?tab=requests') {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/leave" element={<><LeaveApprovalQueue {...props} /><LocationProbe /></>} />
      </Routes>
    </MemoryRouter>
  )
}

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'admin-1' } }),
}))

const getApprovalWarnings = vi.fn()
vi.mock('../lib/leaveApprovals', async () => {
  const actual = await vi.importActual('../lib/leaveApprovals')
  return { ...actual, getApprovalWarnings: (...args) => getApprovalWarnings(...args) }
})

// fetchAffectedLeaveForRequest is a thin Supabase-querying wrapper
// (unit-tested on its pure half in leaveRequests.test.js) — mocked directly
// here rather than threading fixture rows through the generic supabase mock
// below and hoping its non-filtering eq/neq/gte/lte stand-ins happen to
// produce the right shape. The capacity gauge needs no mock of its own: it
// reads getApprovalWarnings' `capacity` (the annual_leave_capacity RPC's
// reading, with this request excluded — `taken` is the OTHER doctors on
// the worst day, and the gauge adds this request as the +1).
const fetchAffectedLeaveForRequest = vi.fn()
vi.mock('../lib/leaveRequests', async () => {
  const actual = await vi.importActual('../lib/leaveRequests')
  return {
    ...actual,
    fetchAffectedLeaveForRequest: (...args) => fetchAffectedLeaveForRequest(...args),
  }
})

const NO_WARNINGS = { supervisionBreaches: [], balanceWarnings: [], hourCeilingWarning: null, capacityWarning: null, capacity: null, capacityError: null }
function capacityOf(reading) {
  return { ...NO_WARNINGS, capacity: reading }
}

const createNotification = vi.fn().mockResolvedValue({ error: null })
vi.mock('../lib/notifications', () => ({
  createNotification: (...args) => createNotification(...args),
}))

const { mockResponses, fromCalls } = vi.hoisted(() => ({ mockResponses: {}, fromCalls: [] }))
vi.mock('../lib/supabase', () => ({
  supabase: {
    from(table) {
      fromCalls.push(table)
      let method = null
      const builder = {
        select() { method = 'select'; return builder },
        update() { method = 'update'; return builder },
        insert() { method = 'insert'; return builder },
        eq() { return builder },
        neq() { return builder },
        in() { return builder },
        gte() { return builder },
        lte() { return builder },
        not() { return builder },
        order() { return builder },
        single() { return builder },
        maybeSingle() { return builder },
        then(resolve, reject) {
          const result = mockResponses[`${table}:${method}`] || { data: null, error: null }
          return Promise.resolve(result).then(resolve, reject)
        },
      }
      return builder
    },
  },
}))

// 2026-08-10 is a Monday, 2026-08-14 a Friday — 5 calendar days, all within
// August (same-month range, so the drawer's compact DateCards stay hidden —
// see the "crosses a month" test below for when they reappear).
const PENDING_REQUEST = {
  id: 'req-1',
  profile_id: 'doctor-1',
  leave_type: 'annual',
  date_from: '2026-08-10',
  date_to: '2026-08-14',
  annual_leave_days: 5,
  notes: null,
  status: 'pending',
  created_at: '2026-08-05T14:32:00.000Z',
  profiles: { name: 'Jane', surname: 'Doe', category: 'MO', contract_type: 'full' },
}

// Opens the row's detail drawer — approve/reject/period/warnings all live
// there rather than inline on the row (see LeaveApprovalQueue.jsx).
// Clicking the visible name text bubbles up to the row's own onClick.
// Returns the drawer's dialog element, since once it's open the row stays
// visible behind it — name/category text exists twice in the document, so
// callers should scope further queries with `within(dialog)` rather than
// plain `screen` queries wherever the row could also match.
async function openPanel(user, name = 'Jane Doe') {
  await user.click(await screen.findByText(name))
  return screen.getByRole('dialog')
}

describe('LeaveApprovalQueue', () => {
  beforeEach(() => {
    getApprovalWarnings.mockReset()
    fetchAffectedLeaveForRequest.mockReset().mockResolvedValue([])
    createNotification.mockClear()
    fromCalls.length = 0
    for (const key of Object.keys(mockResponses)) delete mockResponses[key]
    mockResponses['leave_requests:select'] = { data: [PENDING_REQUEST], error: null }
    mockResponses['leave_requests:update'] = { data: null, error: null }
    mockResponses['notifications:insert'] = { data: null, error: null }
    mockResponses['public_holidays:select'] = { data: [], error: null }
  })

  it('row shows name over category and the request line, with View Calendar / Approve / Reject as icon actions', async () => {
    getApprovalWarnings.mockResolvedValue({ supervisionBreaches: [], balanceWarnings: [], hourCeilingWarning: null })
    renderQueue()

    expect(await screen.findByText('Jane Doe')).toBeInTheDocument()
    expect(screen.getByText(/Medical Officer · Annual leave request, submitted 05-08-2026 · 14:32/)).toBeInTheDocument()

    // The Staff queues' row actions: icon-only, titled.
    expect(screen.getByRole('button', { name: 'View Calendar' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: "Approve Jane Doe's request" })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: "Reject Jane Doe's request" })).toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  })

  it('the row\'s Approve decides on the spot when there is nothing to weigh, and opens the drawer when there is', async () => {
    getApprovalWarnings.mockResolvedValue({ supervisionBreaches: [], balanceWarnings: [], hourCeilingWarning: null })
    const user = userEvent.setup()
    renderQueue()
    await screen.findByText('Jane Doe')
    await user.click(screen.getByRole('button', { name: "Approve Jane Doe's request" }))
    // Approved on the spot: the row leaves the queue without a drawer.
    await waitFor(() => expect(screen.queryByText('Jane Doe')).not.toBeInTheDocument())
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('the row\'s Reject opens the drawer in its declining state, where a reason is required', async () => {
    getApprovalWarnings.mockResolvedValue({ supervisionBreaches: [], balanceWarnings: [], hourCeilingWarning: null })
    const user = userEvent.setup()
    renderQueue()
    await screen.findByText('Jane Doe')
    await user.click(screen.getByRole('button', { name: "Reject Jane Doe's request" }))
    const dialog = await screen.findByRole('dialog')
    // Still in the queue: nothing is declined until a reason is given there.
    expect(within(dialog).getByRole('button', { name: /Confirm/i })).toBeDisabled()
    expect(screen.getAllByText('Jane Doe').length).toBeGreaterThan(0)
  })

  it('clicking a row opens a review drawer with status-led identity, the natural-language period, and a wide primary Approve action', async () => {
    getApprovalWarnings.mockResolvedValue({ supervisionBreaches: [], balanceWarnings: [], hourCeilingWarning: null })
    const user = userEvent.setup()
    renderQueue()

    const dialog = await openPanel(user)

    // Header: dynamic "{leave type} request" title, a "Pending" status
    // pill (not "New"), and a "Submitted DD-MM-YYYY · HH:MM" meta line —
    // no separate "Back to Requests" breadcrumb (the corner × is the only
    // way out, per the drawer/modal "close, don't also breadcrumb" rule).
    expect(within(dialog).getByRole('heading', { name: 'Annual leave request' })).toBeInTheDocument()
    expect(within(dialog).getByText('Pending review')).toBeInTheDocument()
    expect(within(dialog).getByText('Submitted 05-08-2026 · 14:32')).toBeInTheDocument()
    expect(within(dialog).queryByText(/Back to Requests/)).not.toBeInTheDocument()

    // Requested period: a natural-language sentence instead of decorative
    // date boxes (same month, so the compact DateCards stay hidden).
    expect(within(dialog).getByText('10–14 August 2026 · 5 calendar days')).toBeInTheDocument()
    expect(within(dialog).getByText('5 annual-leave days')).toBeInTheDocument()

    // Approve (wide, primary) + Decline… (narrower, outlined) — not an
    // equal-width pair, per the "not equally prominent" design rule.
    const approveBtn = within(dialog).getByRole('button', { name: 'Approve request' })
    const declineBtn = within(dialog).getByRole('button', { name: 'Decline…' })
    expect(approveBtn.className).toMatch(/btn-success/)
    expect(approveBtn).toHaveClass('flex-1')
    expect(declineBtn.className).toMatch(/btn-danger-outline/)
    expect(declineBtn).not.toHaveClass('flex-1')
    expect(within(dialog).queryByText(/drop supervision/i)).not.toBeInTheDocument()
  })

  it('shows compact start/end DateCards only when the range crosses a month boundary', async () => {
    mockResponses['leave_requests:select'] = {
      data: [{ ...PENDING_REQUEST, date_from: '2026-08-28', date_to: '2026-09-03', annual_leave_days: 7 }],
      error: null,
    }
    getApprovalWarnings.mockResolvedValue({ supervisionBreaches: [], balanceWarnings: [], hourCeilingWarning: null })
    const user = userEvent.setup()
    renderQueue()

    const dialog = await openPanel(user)
    // en-GB's short month for September renders as "Sept", not "Sep".
    expect(within(dialog).getByText('28 Aug – 3 Sept 2026 · 7 calendar days')).toBeInTheDocument()
    // DateCard renders each end's weekday abbreviation and date number.
    expect(within(dialog).getByText('Fri')).toBeInTheDocument() // 28 Aug 2026
    expect(within(dialog).getByText('Thu')).toBeInTheDocument() // 3 Sep 2026
  })

  it('closes the drawer via the corner × without approving or rejecting', async () => {
    getApprovalWarnings.mockResolvedValue({ supervisionBreaches: [], balanceWarnings: [], hourCeilingWarning: null })
    const user = userEvent.setup()
    renderQueue()

    const dialog = await openPanel(user)
    await within(dialog).findByRole('button', { name: 'Approve request' })
    await user.click(within(dialog).getByRole('button', { name: 'Close' }))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(fromCalls).not.toContain('roster_entries')
  })

  it('the footer carries no separate Cancel button in the main (non-declining) state', async () => {
    getApprovalWarnings.mockResolvedValue({ supervisionBreaches: [], balanceWarnings: [], hourCeilingWarning: null })
    const user = userEvent.setup()
    renderQueue()

    const dialog = await openPanel(user)
    await within(dialog).findByRole('button', { name: 'Approve request' })
    expect(within(dialog).queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument()
  })

  it('the drawer ends with two left-aligned links: the request on the calendar, then the doctor\'s year', async () => {
    getApprovalWarnings.mockResolvedValue({ supervisionBreaches: [], balanceWarnings: [], hourCeilingWarning: null })
    const user = userEvent.setup()
    renderQueue()

    const dialog = await openPanel(user)
    // Gone from beside the Capacity assessment heading.
    expect(within(dialog).queryByRole('button', { name: 'View calendar' })).not.toBeInTheDocument()
    const calendar = within(dialog).getByRole('button', { name: 'View Jane’s request in the Annual planner' })
    expect(calendar.className).toMatch(/text-accent/)
    expect(calendar).not.toHaveClass('w-full')
    const year = within(dialog).getByRole('link', { name: 'View Jane’s Year' })
    expect(year).toHaveAttribute('href', '/my-year/doctor-1')
    // Calendar first, then the year.
    expect(calendar.compareDocumentPosition(year) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('renders a back link naming backLabel (arrow + label, no "Back to" prefix) and calls onBack when clicked', async () => {
    getApprovalWarnings.mockResolvedValue({ supervisionBreaches: [], balanceWarnings: [], hourCeilingWarning: null })
    const onBack = vi.fn()
    const user = userEvent.setup()
    renderQueue({ onBack, backLabel: 'Annual planner' })

    await screen.findByText('Jane Doe')
    const backButton = screen.getByRole('button', { name: 'Annual planner' })
    expect(backButton.querySelector('svg')).not.toBeNull()
    await user.click(backButton)
    expect(onBack).toHaveBeenCalled()
  })

  it('omits the back link when onBack is not provided', async () => {
    getApprovalWarnings.mockResolvedValue({ supervisionBreaches: [], balanceWarnings: [], hourCeilingWarning: null })
    renderQueue()

    await screen.findByText('Jane Doe')
    expect(screen.queryByRole('button', { name: 'Planners' })).not.toBeInTheDocument()
  })

  describe('Capacity assessment', () => {
    it('shows "Capacity available" with at most half the pool taken', async () => {
      // Nobody else on the worst day: this request is the 1 of 2.
      getApprovalWarnings.mockResolvedValue(capacityOf({ taken: 0, max: 2, pooled: true, columnLabel: 'MO', atCapacity: false, overCapacity: false }))
      const user = userEvent.setup()
      renderQueue()

      const dialog = await openPanel(user)
      expect(await within(dialog).findByText('Capacity available')).toBeInTheDocument()
      expect(within(dialog).getByText('1 of 2 leave slots is reserved for this request.')).toBeInTheDocument()
      expect(within(dialog).getByText(/1 of 2 slots left in the shared pool:/)).toBeInTheDocument()
    })

    it('shows "Limited capacity" once more than half the pool is taken', async () => {
      getApprovalWarnings.mockResolvedValue(capacityOf({ taken: 1, max: 3, pooled: false, columnLabel: 'OT Intern', atCapacity: false, overCapacity: false }))
      const user = userEvent.setup()
      renderQueue()

      const dialog = await openPanel(user)
      expect(await within(dialog).findByText('Limited capacity')).toBeInTheDocument()
      expect(within(dialog).getByText(/1 of 3 slots left for OT Intern/)).toBeInTheDocument()
    })

    it('shows "At capacity" once every slot is taken, and folds it into the approve confirmation gate', async () => {
      // One other doctor on the worst day: with this request the pool is exactly full, not over.
      getApprovalWarnings.mockResolvedValue(capacityOf({ taken: 1, max: 2, pooled: true, columnLabel: 'MO', atCapacity: false, overCapacity: false }))
      const user = userEvent.setup()
      renderQueue()

      const dialog = await openPanel(user)
      expect(await within(dialog).findByText('At capacity')).toBeInTheDocument()
      expect(within(dialog).getByText('1 of 2 leave slots is reserved for this request.')).toBeInTheDocument()
      expect(within(dialog).getByText('0 of 2 slots left in the shared pool: MO, Registrar, EC Intern.')).toBeInTheDocument()

      // At-capacity requires the same second-click confirmation a Tier-2
      // warning would, even though no warning fired.
      const approveBtn = await within(dialog).findByRole('button', { name: 'Approve anyway' })
      await user.click(approveBtn)
      expect(await within(dialog).findByRole('button', { name: 'Confirm approval' })).toBeInTheDocument()
    })

    it('shows a neutral message, not a colored card, when no capacity column applies', async () => {
      getApprovalWarnings.mockResolvedValue(NO_WARNINGS)
      const user = userEvent.setup()
      renderQueue()

      const dialog = await openPanel(user)
      expect(await within(dialog).findByText('No leave-slot limit applies to this category/leave type.')).toBeInTheDocument()
      expect(within(dialog).queryByText('Capacity available')).not.toBeInTheDocument()
    })

    // Bug 2: approval never checked capacity. The live re-check (the
    // annual_leave_capacity RPC with this request excluded) now feeds the
    // card, names the limit and the first breach date, and asks for an
    // explicit overbooked approval — which stays possible.
    it('shows an over-capacity warning naming the limit and first breach date, and requires "Approve as overbooked"', async () => {
      getApprovalWarnings.mockResolvedValue({
        ...NO_WARNINGS,
        capacity: { taken: 2, max: 2, pooled: true, columnLabel: 'MO', atCapacity: true, overCapacity: true, breach: 'fulltime', breachDate: '2026-08-12' },
        capacityWarning: { breach: 'fulltime', columnLabel: 'MO', limitLabel: 'shared pool (MO, Registrar, EC Intern)', limitMax: 2, firstBreachDate: '2026-08-12' },
      })
      const user = userEvent.setup()
      renderQueue()

      const dialog = await openPanel(user)
      expect(await within(dialog).findByText('Over capacity')).toBeInTheDocument()
      expect(within(dialog).getByText(/Approving exceeds the shared pool \(MO, Registrar, EC Intern\) \(2\) from 2026-08-12\. Approve as overbooked to proceed\./)).toBeInTheDocument()

      await user.click(await within(dialog).findByRole('button', { name: 'Approve as overbooked' }))
      await user.click(await within(dialog).findByRole('button', { name: 'Confirm overbooked approval' }))
      await waitFor(() => expect(createNotification).toHaveBeenCalledWith(expect.objectContaining({ type: 'leave_approved' })))
    })

    it('says so, rather than implying room, when the capacity check itself failed', async () => {
      getApprovalWarnings.mockResolvedValue({ ...NO_WARNINGS, capacityError: 'Could not check leave capacity: function annual_leave_capacity does not exist' })
      const user = userEvent.setup()
      renderQueue()

      const dialog = await openPanel(user)
      expect(await within(dialog).findByText(/Capacity could not be checked: Could not check leave capacity/)).toBeInTheDocument()
      expect(within(dialog).queryByText('Capacity available')).not.toBeInTheDocument()
    })

    it('tags a request the doctor submitted as overbooked, on the row and in the drawer', async () => {
      getApprovalWarnings.mockResolvedValue(NO_WARNINGS)
      mockResponses['leave_requests:select'] = { data: [{ ...PENDING_REQUEST, over_capacity: true, capacity_breach: 'column' }], error: null }
      const user = userEvent.setup()
      renderQueue()

      expect(await screen.findByText('Overbooked')).toBeInTheDocument()
      const dialog = await openPanel(user)
      expect(within(dialog).getByText('Overbooked')).toBeInTheDocument()
    })

    it('shows Tier-2 warnings as a red "Requires review" block, not amber', async () => {
      getApprovalWarnings.mockResolvedValue({
        supervisionBreaches: [{ date: '2026-08-10', shiftTypeId: 'wd08', remainingSupervisors: 0 }],
        balanceWarnings: [],
        hourCeilingWarning: null,
      })
      const user = userEvent.setup()
      renderQueue()

      const dialog = await openPanel(user)
      expect(await within(dialog).findByText('Requires review')).toBeInTheDocument()
      expect(within(dialog).getByText('Requires review').className).toMatch(/text-danger/)
      expect(within(dialog).getByText(/drop supervision below the required minimum/i)).toBeInTheDocument()
      const approveBtn = await within(dialog).findByRole('button', { name: 'Approve anyway' })
      await user.click(approveBtn)
      expect(await within(dialog).findByRole('button', { name: 'Confirm approval' })).toBeInTheDocument()
    })

    it('flags a negative annual leave balance', async () => {
      getApprovalWarnings.mockResolvedValue({
        supervisionBreaches: [],
        balanceWarnings: [{ year: 2026, remainingAfter: -3, daysAllotted: 22, daysAlreadyApproved: 20, daysRequested: 5 }],
        hourCeilingWarning: null,
      })
      const user = userEvent.setup()
      renderQueue()

      const dialog = await openPanel(user)
      expect(await within(dialog).findByText(/2026 annual leave balance would go negative/i)).toBeInTheDocument()
      expect(await within(dialog).findByRole('button', { name: 'Approve anyway' })).toBeInTheDocument()
    })

    it('flags a five_eighths doctor already at their hour ceiling', async () => {
      getApprovalWarnings.mockResolvedValue({
        supervisionBreaches: [],
        balanceWarnings: [],
        hourCeilingWarning: { year: 2026, month: 8, alreadyRosteredHours: 122, maxHours: 118 },
      })
      const user = userEvent.setup()
      renderQueue()

      const dialog = await openPanel(user)
      expect(await within(dialog).findByText(/already has 122h rostered this month/i)).toBeInTheDocument()
      expect(await within(dialog).findByRole('button', { name: 'Approve anyway' })).toBeInTheDocument()
    })
  })

  describe('Who is already away', () => {
    it('lists overlapping approved/pending leave with a status pill and a summary count', async () => {
      fetchAffectedLeaveForRequest.mockResolvedValue([
        { id: 'lr-2', profileId: 'doctor-2', name: 'Sam Morgan', category: 'MO', status: 'approved', dateFrom: '2026-08-08', dateTo: '2026-08-16' },
        { id: 'lr-3', profileId: 'doctor-3', name: 'Priya Nolan', category: 'Registrar', status: 'pending', dateFrom: '2026-08-05', dateTo: '2026-08-10' },
      ])
      getApprovalWarnings.mockResolvedValue({ supervisionBreaches: [], balanceWarnings: [], hourCeilingWarning: null })
      const user = userEvent.setup()
      renderQueue()

      const dialog = await openPanel(user)
      expect(await within(dialog).findByText('Who is already away')).toBeInTheDocument()
      expect(within(dialog).getByText('1 approved · 1 pending')).toBeInTheDocument()
      expect(within(dialog).getByText('Morgan · Approved')).toBeInTheDocument()
      expect(within(dialog).getByText(/MO · 8–16 Aug/)).toBeInTheDocument()
      expect(within(dialog).getByText('Nolan · Pending review')).toBeInTheDocument()
    })

    it('shows a positive empty state when nobody else is away', async () => {
      fetchAffectedLeaveForRequest.mockResolvedValue([])
      getApprovalWarnings.mockResolvedValue(capacityOf({ taken: 0, max: 2, pooled: true, columnLabel: 'MO', atCapacity: false, overCapacity: false }))
      const user = userEvent.setup()
      renderQueue()

      const dialog = await openPanel(user)
      expect(await within(dialog).findByText('No overlapping leave in this pool.')).toBeInTheDocument()
    })

    it('phrases the empty state generically when no capacity pool is being scoped against', async () => {
      fetchAffectedLeaveForRequest.mockResolvedValue([])
      getApprovalWarnings.mockResolvedValue({ supervisionBreaches: [], balanceWarnings: [], hourCeilingWarning: null })
      const user = userEvent.setup()
      renderQueue()

      const dialog = await openPanel(user)
      expect(await within(dialog).findByText('No overlapping leave in this period.')).toBeInTheDocument()
    })
  })

  it('pending requests sit under a collapsible "Pending review" header; Expand all appears once every section is folded', async () => {
    getApprovalWarnings.mockResolvedValue({ supervisionBreaches: [], balanceWarnings: [], hourCeilingWarning: null })
    const user = userEvent.setup()
    renderQueue()

    const pending = within(await screen.findByTestId('pending-requests-section'))
    const header = pending.getByRole('button', { name: /Pending review 1/ })
    expect(header).toHaveAttribute('aria-expanded', 'true')
    expect(pending.getByText('Jane Doe')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Expand all' })).not.toBeInTheDocument()

    await user.click(header)
    expect(header).toHaveAttribute('aria-expanded', 'false')
    expect(pending.queryByText('Jane Doe')).not.toBeInTheDocument()
    // The Approved section starts folded, so folding Pending folds everything.
    await user.click(screen.getByRole('button', { name: 'Expand all' }))
    expect(header).toHaveAttribute('aria-expanded', 'true')
    expect(pending.getByText('Jane Doe')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Approved · current and upcoming/ })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.queryByRole('button', { name: 'Expand all' })).not.toBeInTheDocument()
  })

  it('"View Calendar" on an annual leave request navigates to the Annual month workspace with a highlight', async () => {
    getApprovalWarnings.mockResolvedValue({ supervisionBreaches: [], balanceWarnings: [], hourCeilingWarning: null })
    const user = userEvent.setup()
    renderQueueWithLocationProbe()

    await user.click(await screen.findByRole('button', { name: 'View Calendar' }))
    expect(screen.getByTestId('location-probe')).toHaveTextContent('/leave?tab=planners&sub=annual&month=2026-08&highlight=2026-08-10')
  })

  it('"View Calendar" on a non-annual request opens the Special month workspace on the request\'s first day', async () => {
    mockResponses['leave_requests:select'] = {
      data: [{ ...PENDING_REQUEST, leave_type: 'sick' }],
      error: null,
    }
    getApprovalWarnings.mockResolvedValue({ supervisionBreaches: [], balanceWarnings: [], hourCeilingWarning: null })
    const user = userEvent.setup()
    renderQueueWithLocationProbe()

    await user.click(await screen.findByRole('button', { name: 'View Calendar' }))
    expect(screen.getByTestId('location-probe')).toHaveTextContent('/leave?tab=planners&sub=special&syear=2026&sview=workspace&smonth=8&sday=2026-08-10')
  })

  it('"View Calendar" on a weekend exception opens the Weekend planner on the month of its first day', async () => {
    mockResponses['leave_requests:select'] = {
      data: [{ ...PENDING_REQUEST, leave_type: 'weekend_exception', date_from: '2026-09-05', date_to: '2026-09-06' }],
      error: null,
    }
    getApprovalWarnings.mockResolvedValue({ supervisionBreaches: [], balanceWarnings: [], hourCeilingWarning: null })
    const user = userEvent.setup()
    renderQueueWithLocationProbe()

    await user.click(await screen.findByRole('button', { name: 'View Calendar' }))
    expect(screen.getByTestId('location-probe')).toHaveTextContent('/leave?tab=planners&sub=weekends&wyear=2026&wview=month&wmonth=9')
  })

  it('the open request lives in the address, so coming back reopens it', async () => {
    getApprovalWarnings.mockResolvedValue({ supervisionBreaches: [], balanceWarnings: [], hourCeilingWarning: null })
    const user = userEvent.setup()
    renderQueueWithLocationProbe()
    await openPanel(user)
    expect(screen.getByTestId('location-probe')).toHaveTextContent('request=req-1')
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }))
    expect(screen.getByTestId('location-probe')).not.toHaveTextContent('request=')
  })

  it('arriving with request=<id> opens that request\'s drawer', async () => {
    getApprovalWarnings.mockResolvedValue({ supervisionBreaches: [], balanceWarnings: [], hourCeilingWarning: null })
    renderQueueWithLocationProbe({}, '/leave?tab=requests&request=req-1')
    expect(await screen.findByRole('dialog')).toHaveTextContent('Jane Doe')
  })

  it('a request that is no longer pending opens nothing and says why', async () => {
    getApprovalWarnings.mockResolvedValue({ supervisionBreaches: [], balanceWarnings: [], hourCeilingWarning: null })
    renderQueueWithLocationProbe({}, '/leave?tab=requests&request=req-gone')
    expect(await screen.findByRole('status')).toHaveTextContent('That request is no longer pending.')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByTestId('location-probe')).not.toHaveTextContent('request=')
  })

  it('"View Calendar" carries the way back to the request', async () => {
    getApprovalWarnings.mockResolvedValue({ supervisionBreaches: [], balanceWarnings: [], hourCeilingWarning: null })
    const user = userEvent.setup()
    renderQueueWithLocationProbe()
    await user.click(await screen.findByRole('button', { name: 'View Calendar' }))
    expect(screen.getByTestId('location-probe')).toHaveTextContent('fromRequest=req-1&fromRequestName=Jane')
  })

  it('declining requires a non-empty reason before the confirm button is enabled', async () => {
    getApprovalWarnings.mockResolvedValue({ supervisionBreaches: [], balanceWarnings: [], hourCeilingWarning: null })
    const user = userEvent.setup()
    renderQueue()

    const dialog = await openPanel(user)
    await user.click(await within(dialog).findByRole('button', { name: 'Decline…' }))

    const confirmBtn = within(dialog).getByRole('button', { name: 'Confirm decline' })
    expect(confirmBtn).toBeDisabled()
    // Decline puts the admin straight into the reason box.
    expect(within(dialog).getByLabelText('Reason for declining')).toHaveFocus()

    await user.type(within(dialog).getByLabelText('Reason for declining'), 'Overlaps a staffing gap')
    expect(confirmBtn).toBeEnabled()
  })

  it('declining only updates leave_requests, never touches roster_entries (availability)', async () => {
    getApprovalWarnings.mockResolvedValue({ supervisionBreaches: [], balanceWarnings: [], hourCeilingWarning: null })
    const user = userEvent.setup()
    renderQueue()

    const dialog = await openPanel(user)
    await user.click(await within(dialog).findByRole('button', { name: 'Decline…' }))
    await user.type(within(dialog).getByLabelText('Reason for declining'), 'Overlaps a staffing gap')
    await user.click(within(dialog).getByRole('button', { name: 'Confirm decline' }))

    await waitFor(() => expect(createNotification).toHaveBeenCalledWith(expect.objectContaining({ type: 'leave_rejected' })))
    expect(fromCalls).not.toContain('roster_entries')
  })
})
