import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import MyWeekendYearOverview from './MyWeekendYearOverview'

// The request panel reads canSubmitLeave, and its form talks to Supabase —
// both stubbed here so this suite stays about the year overview itself.
let mockAuth = { canSubmitLeave: true, profile: { id: 'p1' } }
vi.mock('../context/AuthContext', () => ({ useAuth: () => mockAuth }))
vi.mock('./LeaveRequestForm', () => ({
  default: ({ initialLeaveType, initialDateFrom, initialDateTo }) => (
    <p>LeaveRequestFormStub: {initialLeaveType} {initialDateFrom} to {initialDateTo}</p>
  ),
}))
import { groupEntriesByWeekend, saturdaysInMonth } from '../lib/weekendPlanner'
import { addDays } from '../lib/dateRange'

// The clock is pinned to 1 Aug 2026 (see beforeEach), so August 2026 is
// always the default-selected month.
const YEAR = 2026
const [aug1, aug8, aug15] = saturdaysInMonth(YEAR, 8)
const MY_PROFILE_ID = 'p1'

// p1 (the signed-in doctor) is rostered on aug1 (working), has a pending
// weekend-exception request on file for aug8 but isn't assigned there yet
// (pending), and has nothing at all for the rest of the year (off).
const ENTRIES = [
  { id: 'e1', weekend_saturday: aug1, profile_id: MY_PROFILE_ID, category: 'MO' },
  { id: 'e2', weekend_saturday: aug1, profile_id: 'p2', category: 'Registrar' },
]
const BY_WEEKEND = groupEntriesByWeekend(ENTRIES)
const MY_REQUESTS = [{ id: 'r1', date_from: aug8, status: 'pending' }]

// jsdom applies no breakpoints, so the mobile month finder and the desktop
// dashboard (toolbar + month grid + inspector) are both in the DOM. Toolbar
// controls exist once in each, so scope those queries to one of them.
const dashboard = () => within(screen.getByTestId('my-weekend-dashboard'))
const finder = () => within(screen.getByTestId('my-weekend-month-finder'))

// The colour key lives behind the Legend icon now (as on the Annual and
// Special planners), so reading it means opening the sheet.
async function openLegend(user, scopeRoot = dashboard) {
  await user.click(scopeRoot().getByRole('button', { name: 'Legend' }))
  return within(screen.getByTestId('weekend-year-legend'))
}

function renderOverview(overrides = {}) {
  return render(
    <MyWeekendYearOverview
      year={YEAR}
      onYearChange={vi.fn()}
      byWeekend={BY_WEEKEND}
      myRequests={MY_REQUESTS}
      myProfileId={MY_PROFILE_ID}
      onOpenMonth={vi.fn()}
      {...overrides}
    />,
    { wrapper: MemoryRouter }
  )
}

describe('MyWeekendYearOverview', () => {
  // Pinned rather than leaning on the ambient clock happening to be August
  // 2026 — "which weekends are still ahead" is relative to today.
  beforeEach(() => {
    vi.setSystemTime(new Date(2026, 7, 1, 9, 0, 0)) // 1 Aug 2026
    mockAuth = { canSubmitLeave: true, profile: { id: 'p1' } }
  })
  afterEach(() => vi.useRealTimers())

  it('renders the personal-read legend (Working/Weekend off pending/Off) behind the Legend icon', async () => {
    const user = userEvent.setup()
    renderOverview()
    const legend = await openLegend(user)
    expect(legend.getByText('Working')).toBeInTheDocument()
    expect(legend.getByText('Weekend off pending')).toBeInTheDocument()
    expect(legend.getByText('Off')).toBeInTheDocument()
  })

  it('defaults to the current month (August) and shows working/request counts for it', () => {
    renderOverview()
    const augustCard = screen.getByRole('button', { name: 'August' })
    expect(augustCard).toHaveAttribute('aria-pressed', 'true')

    const inspector = within(screen.getByTestId('my-weekend-year-inspector'))
    expect(inspector.getByText('Selected month')).toBeInTheDocument()
    expect(inspector.getByRole('heading', { name: 'August 2026' })).toBeInTheDocument()
    expect(inspector.getByText('Weekends working').closest('div')).toHaveTextContent('1')
    // One request on file this month, pending — and an approved count that
    // reads 0 rather than being absent, so "nothing approved yet" is said
    // out loud instead of inferred from a missing line.
    expect(inspector.getByText('Weekend off requests').closest('div')).toHaveTextContent('1')
    expect(inspector.getByText('1 pending')).toBeInTheDocument()
    expect(inspector.getByText('0 approved')).toBeInTheDocument()
  })

  it('clicking an unselected month selects it without opening it', async () => {
    const user = userEvent.setup()
    const onOpenMonth = vi.fn()
    renderOverview({ onOpenMonth })

    await user.click(screen.getByRole('button', { name: 'January' }))
    expect(onOpenMonth).not.toHaveBeenCalled()
    expect(within(screen.getByTestId('my-weekend-year-inspector')).getByRole('heading', { name: 'January 2026' })).toBeInTheDocument()
  })

  it('clicking the already-selected month opens it directly', async () => {
    const user = userEvent.setup()
    const onOpenMonth = vi.fn()
    renderOverview({ onOpenMonth })

    await user.click(screen.getByRole('button', { name: 'August' }))
    expect(onOpenMonth).toHaveBeenCalledWith(8)
  })

  it('the inspector\'s "Open month" button opens the selected month', async () => {
    const user = userEvent.setup()
    const onOpenMonth = vi.fn()
    renderOverview({ onOpenMonth })

    await user.click(screen.getByRole('button', { name: 'Open month' }))
    expect(onOpenMonth).toHaveBeenCalledWith(8)
  })

  it('year nav buttons call onYearChange with prev/next year', async () => {
    const user = userEvent.setup()
    const onYearChange = vi.fn()
    renderOverview({ onYearChange })

    await user.click(dashboard().getByRole('button', { name: 'Previous year' }))
    expect(onYearChange).toHaveBeenCalledWith(YEAR - 1)
    await user.click(dashboard().getByRole('button', { name: 'Next year' }))
    expect(onYearChange).toHaveBeenCalledWith(YEAR + 1)
  })

  // The year stepper is the request panel's first control, above Showing,
  // on both viewports — no toolbar stepper and no Today beside it (the
  // stepper's jump sheet covers getting back to the current year).
  it('the year stepper leads the request panel on both viewports, with no Today button anywhere', () => {
    renderOverview()
    expect(screen.queryByRole('button', { name: 'Today' })).not.toBeInTheDocument()

    for (const [view, id] of [[dashboard(), 'weekend-scope-desktop'], [finder(), 'weekend-scope-mobile']]) {
      const scope = document.getElementById(id)
      const panel = scope.closest('div.rounded-xl')
      const stepper = within(panel).getByRole('button', { name: `${YEAR}, jump to year` }).parentElement
      expect(stepper).toHaveClass('btn-utility', 'w-full')
      expect(stepper.compareDocumentPosition(scope) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      // The title stands alone; the legend is on the panel's label row.
      expect(view.getByRole('heading', { name: 'Weekend Planner' })).not.toContainElement(stepper)
      expect(within(panel).getByRole('button', { name: 'Legend' })).toBeInTheDocument()
      expect(view.getAllByRole('button', { name: 'Previous year' })).toHaveLength(1)
    }
  })

  // One period control per view: the panel's year stepper. The card is
  // titled by the grid's selection, with an outlined Open month and the
  // way to the viewer's own requests.
  it('the Selected month card has no stepper of its own, an outlined Open month and a My requests link', () => {
    renderOverview()
    const inspector = within(screen.getByTestId('my-weekend-year-inspector'))
    expect(inspector.queryByRole('button', { name: 'Next month' })).not.toBeInTheDocument()
    expect(inspector.queryByRole('button', { name: /^August 2026/ })).not.toBeInTheDocument()
    expect(inspector.getByRole('button', { name: /Open month/ })).toHaveClass('btn-secondary')
    expect(inspector.getByRole('link', { name: 'My requests' })).toHaveAttribute('href', '/leave?tab=requests&from=weekends')
    // Exactly one filled button on the desktop page: the panel's action.
    // The request button twice: the phone's copy above the panel (lg:hidden)
    // and the panel's own (lg only).
    const filled = [...screen.getByTestId('my-weekend-dashboard').querySelectorAll('.btn-primary')]
    expect(filled).toHaveLength(2)
    expect(filled[0]).toHaveClass('lg:hidden')
    expect(filled[1]).toHaveClass('hidden', 'lg:flex')
  })

  it('the panel eyebrow names the planner and the view', () => {
    renderOverview()
    expect(dashboard().getByText('Weekends · Overview')).toBeInTheDocument()
  })

  it('lists months as single lines of weekend blocks, current month first', () => {
    renderOverview()
    // Coming and Previous are section bars now (label plus a count).
    const headings = finder().getAllByText(/^(Current month|Coming months|Previous months)( \d+)?$/).map(n => n.textContent.replace(/ \d+$/, ''))
    expect(headings).toEqual(['Current month', 'Coming months', 'Previous months'])

    // August is the current month, so it leads — ahead of both the rest of
    // the year and January–July.
    const tiles = finder().getAllByRole('button').filter(b => /^(January|February|March|April|May|June|July|August|September|October|November|December)/.test(b.textContent))
    expect(tiles).toHaveLength(12)
    expect(tiles[0]).toHaveTextContent('August')
    expect(tiles[1]).toHaveTextContent('September')
    // Aug, then Sep–Dec, then Jan onwards.
    expect(tiles[5]).toHaveTextContent('January')
  })

  it('each month tile carries its own working and request counts, and opens the month', async () => {
    const user = userEvent.setup()
    const onOpenMonth = vi.fn()
    renderOverview({
      onOpenMonth,
      myRequests: [...MY_REQUESTS, { id: 'r2', date_from: aug15, status: 'approved' }],
    })

    const august = finder().getAllByRole('button').find(b => b.textContent.startsWith('August'))
    expect(august).toHaveTextContent('1 working')
    expect(august).toHaveTextContent('Weekend off requests: 1 pending, 1 approved')
    // A month with nothing on file says so rather than showing three zeroes.
    const march = finder().getAllByRole('button').find(b => b.textContent.startsWith('March'))
    expect(march).toHaveTextContent('No weekends')
    expect(march).toHaveTextContent('No weekend off requests')

    await user.click(august)
    expect(onOpenMonth).toHaveBeenCalledWith(8)
  })

  it('counts an approved weekend off separately from a pending one', () => {
    renderOverview({ myRequests: [...MY_REQUESTS, { id: 'r2', date_from: aug15, status: 'approved' }] })
    const inspector = within(screen.getByTestId('my-weekend-year-inspector'))
    expect(inspector.getByText('Weekend off requests').closest('div')).toHaveTextContent('2')
    expect(inspector.getByText('1 pending')).toBeInTheDocument()
    expect(inspector.getByText('1 approved')).toBeInTheDocument()
  })

  it('names the approved-weekend-off state in the legend', async () => {
    const user = userEvent.setup()
    renderOverview()
    expect((await openLegend(user)).getByText('Weekend off approved')).toBeInTheDocument()
  })

  it('the Showing picker switches the finder to the whole department\'s weekends', async () => {
    const user = userEvent.setup()
    renderOverview()
    const augustTile = () => finder().getAllByRole('button').find(b => b.textContent.startsWith('August'))
    expect(augustTile()).toHaveTextContent('1 working')

    // The trigger is named by its current value, the same as every other
    // SelectMenu in the app.
    await user.click(finder().getByRole('button', { name: 'Showing' }))
    await user.click(screen.getByRole('option', { name: 'All weekends' }))

    // Staffing read now: aug1 has an MO and a Registrar but not all four
    // rotation groups, so the month is short rather than fully planned.
    expect(augustTile()).toHaveTextContent('0 of 5 planned')
    expect(augustTile()).toHaveTextContent('open slots across the month')
    expect(augustTile()).not.toHaveTextContent('1 working')
    // The legend follows the scope: staffing states, not personal ones.
    expect((await openLegend(user, finder)).getByText('Fully planned')).toBeInTheDocument()
  })

  // Regression: the desktop cards read a `square` fill the staffing states
  // didn't have, so switching to All weekends left twelve blank cards.
  it('keeps the desktop month cards filled under All weekends', async () => {
    const user = userEvent.setup()
    renderOverview()
    const august = () => screen.getByRole('button', { name: 'August' })
    const blocks = card => [...card.querySelectorAll('span[class*="rounded-md"]')]
    expect(blocks(august()).length).toBeGreaterThan(0)

    // The desktop picker carries a real <label>, so it's named "Showing"
    // rather than by its current value the way the finder's is.
    await user.click(dashboard().getByRole('button', { name: 'Showing' }))
    await user.click(await screen.findByRole('option', { name: 'All weekends' }))

    const filled = blocks(august()).filter(b => /bg-(success|flagAmber|flagRed)\b/.test(b.className))
    expect(filled).toHaveLength(blocks(august()).length)
  })

  // The desktop cards match the phone rows: a working weekend in solid teal,
  // not the pale tint that read the same as an off one by day.
  it('shows the weekends this doctor works in solid teal on the desktop cards', () => {
    renderOverview()
    const august = screen.getByRole('button', { name: 'August' })
    const working = [...august.querySelectorAll('span[title*="Working"] > span')]
    expect(working.length).toBeGreaterThan(0)
    for (const b of working) expect(b).toHaveClass('bg-accent')
  })

  // The year view had no request path at all: a doctor could see they were
  // on every weekend in September and had nowhere to say so.
  it('Request weekend off opens the form on the next weekend this doctor works', async () => {
    const user = userEvent.setup()
    renderOverview()
    await user.click(within(dashboard().getByTestId('planner-request-panel')).getByRole('button', { name: 'Request weekend off' }))
    // p1 is rostered on aug1, which is today — the weekend they'd be asking
    // about, not merely the next Saturday on the calendar.
    expect(screen.getByText(`LeaveRequestFormStub: weekend_exception ${aug1} to ${addDays(aug1, 1)}`)).toBeInTheDocument()
  })

  it('hides the request action from a viewer who cannot submit leave, keeping the scope picker', () => {
    mockAuth = { canSubmitLeave: false, profile: { id: 'p1' } }
    renderOverview()
    expect(screen.queryByRole('button', { name: 'Request weekend off' })).not.toBeInTheDocument()
    expect(dashboard().getByLabelText('Showing')).toBeInTheDocument()
  })

  it('has no gap-count badges (this view is not a staffing-health read)', () => {
    renderOverview()
    const augustCard = screen.getByRole('button', { name: 'August' })
    // MyWeekendMonthCard never renders a corner badge at all — unlike
    // WeekendYearOverview's WeekendMonthCard, there's no gapCount concept
    // here (working/pending/off, not fully-planned/needs-staff/empty).
    expect(within(augustCard).queryByText(/^\d+$/)).not.toBeInTheDocument()
  })
})
