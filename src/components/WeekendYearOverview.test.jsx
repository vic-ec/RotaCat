import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import WeekendYearOverview from './WeekendYearOverview'

// The request panel shows its action to admins and anyone who can submit
// leave; the form it opens talks to Supabase, so it is stubbed.
let mockAuth = { isAdmin: true, canSubmitLeave: false, profile: { id: 'admin-1' } }
vi.mock('../context/AuthContext', () => ({ useAuth: () => mockAuth }))
vi.mock('./LeaveRequestForm', () => ({
  default: ({ initialLeaveType, initialDateFrom, initialDateTo }) => (
    <p>LeaveRequestFormStub: {initialLeaveType} {initialDateFrom} to {initialDateTo}</p>
  ),
}))
import { groupEntriesByWeekend, saturdaysInMonth } from '../lib/weekendPlanner'

// The clock is pinned to 1 Aug 2026 (see beforeEach), so August 2026 is
// always the default-selected month here.
const YEAR = 2026
const [aug1, aug8] = saturdaysInMonth(YEAR, 8)

// aug1: all 4 groups filled (green/fully planned). aug8: only MO filled
// (amber/needs staff, 3 gaps). aug15/22/29 and every other weekend of the
// year: nothing planned (red/empty, 4 gaps).
const ENTRIES = [
  { id: 'e1', weekend_saturday: aug1, profile_id: 'p1', category: 'MO' },
  { id: 'e2', weekend_saturday: aug1, profile_id: 'p2', category: 'Registrar' },
  { id: 'e3', weekend_saturday: aug1, profile_id: 'p3', category: 'Intern' },
  { id: 'e4', weekend_saturday: aug1, profile_id: 'p4', category: 'OT_Intern' },
  { id: 'e5', weekend_saturday: aug8, profile_id: 'p1', category: 'MO' },
]
const BY_WEEKEND = groupEntriesByWeekend(ENTRIES)

function renderOverview(overrides = {}) {
  return render(
    <WeekendYearOverview year={YEAR} onYearChange={vi.fn()} byWeekend={BY_WEEKEND} onOpenMonth={vi.fn()} {...overrides} />
  )
}

// Scopes month-card queries to the grid, excluding the inspector's own
// DateStepper (its label is also "<Month> <year>", and a card's own
// accessible name isn't just the bare month either — its gap-count badges'
// digit text is part of it too, e.g. "August 3444").
function grid() {
  return within(screen.getByTestId('weekend-year-grid'))
}

describe('WeekendYearOverview', () => {
  // Pinned rather than leaning on the ambient clock happening to be August
  // 2026. Nested blocks below that need a different "now" still set their
  // own inside their own beforeEach, which runs after this one.
  beforeEach(() => vi.setSystemTime(new Date(2026, 7, 1, 9, 0, 0))) // 1 Aug 2026
  afterEach(() => vi.useRealTimers())

  it('defaults the inspector/selection to the current month (August) and shows its per-health counts', () => {
    renderOverview()
    const augustCard = grid().getByRole('button', { name: /^August/ })
    expect(augustCard).toHaveAttribute('aria-pressed', 'true')

    const inspector = within(screen.getByTestId('weekend-year-inspector'))
    expect(inspector.getByText('Selected month')).toBeInTheDocument()
    expect(inspector.getByRole('heading', { name: 'August 2026' })).toBeInTheDocument()
    // aug1 fully planned, aug8 needs staff, aug15/22/29 empty — the inspector
    // only shows the selected month's own stats now, so each label is unique.
    expect(inspector.getByText('Fully staffed').closest('div')).toHaveTextContent('1')
    expect(inspector.getByText('Need staff').closest('div')).toHaveTextContent('1')
    expect(inspector.getByText('No staff').closest('div')).toHaveTextContent('3')
  })

  it('the panel holds the year stepper, the one period control, with no Today, then Request weekend off', async () => {
    const user = userEvent.setup()
    const onYearChange = vi.fn()
    renderOverview({ onYearChange })
    expect(screen.queryByTestId('weekend-year-stats')).not.toBeInTheDocument()
    expect(screen.queryByText('Select year')).not.toBeInTheDocument()
    const panel = screen.getByTestId('planner-request-panel')
    expect(panel).toHaveTextContent('Weekends · Overview')
    expect(within(panel).getByRole('button', { name: `${YEAR}, jump to year` })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Today' })).not.toBeInTheDocument()
    // Under the stepper, in the same panel — as on the Annual and Special
    // overviews. It opens the weekend-off form on a Saturday and its Sunday.
    const request = within(panel).getByRole('button', { name: 'Request weekend off' })
    expect(request).toHaveClass('btn-primary')
    await user.click(request)
    expect(screen.getByText(/LeaveRequestFormStub: weekend_exception \d{4}-\d{2}-\d{2} to \d{4}-\d{2}-\d{2}/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Close' }))
    await user.click(within(panel).getByRole('button', { name: 'Next year' }))
    expect(onYearChange).toHaveBeenCalledWith(YEAR + 1)
    // The card has no stepper of its own.
    expect(within(screen.getByTestId('weekend-year-inspector')).queryByRole('button', { name: 'Next month' })).not.toBeInTheDocument()
  })

  it('marks a fully-planned weekend with a check badge instead of a gap-count badge', () => {
    renderOverview()
    // aug1 is fully planned (0 gaps); aug8 needs staff (3 gaps).
    const augustCard = grid().getByRole('button', { name: /^August/ })
    const aug1Square = within(augustCard).getByTitle(/1 Aug — Fully planned/)
    expect(aug1Square.querySelector('svg')).not.toBeNull()
    expect(within(aug1Square).queryByText('0')).not.toBeInTheDocument()

    const aug8Square = within(augustCard).getByTitle(/8 Aug — Needs staff/)
    expect(within(aug8Square).getByText('3')).toBeInTheDocument()
  })

  it('clicking an unselected month selects it (updating the inspector) without opening it', async () => {
    const user = userEvent.setup()
    const onOpenMonth = vi.fn()
    renderOverview({ onOpenMonth })

    await user.click(grid().getByRole('button', { name: /^January/ }))
    expect(onOpenMonth).not.toHaveBeenCalled()
    const inspector = within(screen.getByTestId('weekend-year-inspector'))
    expect(inspector.getByRole('heading', { name: 'January 2026' })).toBeInTheDocument()
    expect(grid().getByRole('button', { name: /^January/ })).toHaveAttribute('aria-pressed', 'true')
    expect(grid().getByRole('button', { name: /^August/ })).toHaveAttribute('aria-pressed', 'false')
  })

  it('clicking the already-selected month opens it directly', async () => {
    const user = userEvent.setup()
    const onOpenMonth = vi.fn()
    renderOverview({ onOpenMonth })

    // August is already selected by default (current month) — one click opens it.
    await user.click(grid().getByRole('button', { name: /^August/ }))
    expect(onOpenMonth).toHaveBeenCalledWith(8)
  })

  it('a read-only viewer (a clerk) gets no request action', () => {
    mockAuth = { isAdmin: false, canSubmitLeave: false, profile: { id: 'clerk-1' } }
    renderOverview()
    expect(screen.queryByRole('button', { name: 'Request weekend off' })).not.toBeInTheDocument()
    mockAuth = { isAdmin: true, canSubmitLeave: false, profile: { id: 'admin-1' } }
  })

  it('the card\'s outlined "Open month" opens the selected month; the filled buttons are the request and Plan now', async () => {
    const user = userEvent.setup()
    const onOpenMonth = vi.fn()
    renderOverview({ onOpenMonth })

    const open = screen.getByRole('button', { name: 'Open month' })
    expect(open).toHaveClass('btn-secondary')
    await user.click(open)
    expect(onOpenMonth).toHaveBeenCalledWith(8)
    const filled = [...document.querySelectorAll('.btn-primary')]
    // The request twice: the phone's copy leads, above the panel and its
    // year stepper (lg:hidden); the panel keeps its own for lg+.
    expect(filled.map(b => b.textContent.trim())).toEqual(['Request weekend off', 'Request weekend off', 'Plan now'])
    expect(filled[0]).toHaveClass('lg:hidden')
    expect(filled[0].compareDocumentPosition(screen.getByTestId('planner-request-panel')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(filled[1]).toHaveClass('hidden', 'lg:flex')
  })

  it('the year stepper\'s label opens a jump-to-year sheet', async () => {
    const user = userEvent.setup()
    const onYearChange = vi.fn()
    renderOverview({ onYearChange })
    await user.click(screen.getByRole('button', { name: `${YEAR}, jump to year` }))
    const sheet = within(screen.getByRole('dialog', { name: 'Jump to year' }))
    await user.click(sheet.getByRole('button', { name: String(YEAR + 1) }))
    expect(onYearChange).toHaveBeenCalledWith(YEAR + 1)
  })

  it('shows a gap-count badge for a needs-staff/empty weekend, omitted for a fully-planned one', () => {
    renderOverview()
    const augustCard = grid().getByRole('button', { name: /^August/ })
    // aug1 (fully planned) has no badge; aug8 (needs staff, 3 gaps) does.
    expect(within(augustCard).getByText('3')).toBeInTheDocument()
    expect(within(augustCard).getAllByText('4').length).toBeGreaterThan(0) // aug15/22/29, each 4 gaps
  })

  describe('"Next weekend needing staff" panel', () => {
    it('shows the nearest open weekend (today or later), and "Plan now" hands it off via onPlanWeekend', async () => {
      vi.setSystemTime(new Date(2026, 7, 1, 9, 0, 0)) // Aug 1 2026
      const user = userEvent.setup()
      const onPlanWeekend = vi.fn()
      renderOverview({ onPlanWeekend })

      // aug1 is fully planned, so aug8 (only MO filled, 3 groups still open)
      // is the nearest one actually needing staff.
      const panel = screen.getByText('Next weekend needing staff').closest('div')
      const dateLine = within(panel).getByText('Sat 8 - Sun 9 Aug 2026')
      expect(dateLine).toBeInTheDocument()
      // Amber, not red — some groups are filled, matching the legend's "amber = partial" fill.
      expect(dateLine).toHaveClass('text-flagAmber')
      expect(within(panel).getByText('1 of 4 groups staffed')).toBeInTheDocument()

      await user.click(within(panel).getByRole('button', { name: 'Plan now' }))
      expect(onPlanWeekend).toHaveBeenCalledWith(aug8)
      vi.useRealTimers()
    })

    it('is omitted once nothing in the browsed year is on/after today', () => {
      vi.setSystemTime(new Date(2027, 0, 1, 9, 0, 0)) // past every 2026 Saturday
      renderOverview()
      expect(screen.queryByText('Next weekend needing staff')).not.toBeInTheDocument()
      vi.useRealTimers()
    })
  })

  describe('weekend exceptions in the Selected month panel', () => {
    // Oct 31 / Nov 1 2026 is a real Sat/Sun pair — the month-straddling case
    // that must show under both October and November.
    const EXCEPTIONS = [
      { id: 'x1', profile_id: 'p1', date_from: '2026-08-01', date_to: '2026-08-02', status: 'approved', profiles: { name: 'Ada', surname: 'Nolan' } },
      { id: 'x2', profile_id: 'p2', date_from: '2026-08-08', date_to: '2026-08-09', status: 'pending', profiles: { name: 'Bo', surname: 'Reddy' } },
      { id: 'x3', profile_id: 'p3', date_from: '2026-10-31', date_to: '2026-11-01', status: 'pending', profiles: { name: 'Cy', surname: 'Patel' } },
    ]
    const NAMES = new Map([['p1', 'Nolan'], ['p2', 'Reddy'], ['p3', 'Patel']])

    function renderWithExceptions(overrides = {}) {
      return renderOverview({ weekendExceptions: EXCEPTIONS, displayNames: NAMES, ...overrides })
    }

    function panel() {
      return within(screen.getByTestId('weekend-exception-list'))
    }

    it('lists the selected month\'s approved and pending exceptions, with the pending one badged', () => {
      renderWithExceptions()
      expect(panel().getByText('Weekend off requests (2)')).toBeInTheDocument()
      expect(panel().getByText(/\bNolan\b/)).toBeInTheDocument()
      expect(panel().getByText(/\bReddy\b/)).toBeInTheDocument()
      expect(panel().getByText('Approved')).toBeInTheDocument()
      expect(panel().getByText('Pending')).toBeInTheDocument()
      // Not this month's — October's exception stays out of August.
      expect(panel().queryByText(/\bPatel\b/)).not.toBeInTheDocument()
    })

    it('sits below the staffing counts and above Open month', () => {
      renderWithExceptions()
      const inspector = screen.getByTestId('weekend-year-inspector')
      const nodes = [
        inspector.querySelector('[class*="grid-cols-3"]'),
        screen.getByTestId('weekend-exception-list'),
        within(inspector).getByRole('button', { name: 'Open month' }),
      ]
      // Each node precedes the next in document order.
      expect(nodes[0].compareDocumentPosition(nodes[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(nodes[1].compareDocumentPosition(nodes[2]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it('shows a month-straddling weekend under BOTH months', async () => {
      const user = userEvent.setup()
      renderWithExceptions()

      await user.click(grid().getByRole('button', { name: /^October/ }))
      expect(panel().getByText(/\bPatel\b/)).toBeInTheDocument()
      expect(panel().getByText(/Sat 31 Oct - Sun 1 Nov 2026/)).toBeInTheDocument()

      await user.click(grid().getByRole('button', { name: /^November/ }))
      expect(panel().getByText(/\bPatel\b/)).toBeInTheDocument()
    })

    it('omits the section entirely for a month with no exceptions', async () => {
      const user = userEvent.setup()
      renderWithExceptions()
      await user.click(grid().getByRole('button', { name: /^September/ }))
      expect(screen.queryByTestId('weekend-exception-list')).not.toBeInTheDocument()
    })

    it('renders without exceptions supplied at all', () => {
      renderOverview()
      expect(screen.queryByTestId('weekend-exception-list')).not.toBeInTheDocument()
    })
  })
})
