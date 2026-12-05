import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import DashboardPage from './DashboardPage'
import { todayStr, addDays } from '../lib/dateRange'

let mockAuth = {}
vi.mock('../context/AuthContext', () => ({
  useAuth: () => mockAuth,
}))

vi.mock('../lib/adminAttention', () => ({
  fetchAdminAttention: vi.fn().mockResolvedValue([]),
}))
import { fetchAdminAttention } from '../lib/adminAttention'

// Captures what each render registers with useLiveRefresh, so a test can
// run a timed refresh by calling it.
const { liveRefreshes } = vi.hoisted(() => ({ liveRefreshes: [] }))
vi.mock('../lib/useLiveRefresh', () => ({ useLiveRefresh: (refresh, opts) => { liveRefreshes.push({ refresh, opts }) } }))

// `select(cols, { head: true, count: 'exact' })` is keyed separately from a
// plain select — the admin view issues both against leave_requests (one for
// the pending *count*, one for the approved rows), so a single
// "leave_requests:select" fixture couldn't answer both.
const { mockResponses, eqCalls, updateCalls } = vi.hoisted(() => ({ mockResponses: {}, eqCalls: [], updateCalls: [] }))
vi.mock('../components/LateArrivalModal', () => ({ default: ({ option, profileId }) => <div role="dialog" aria-label="Log late arrival">{option || profileId ? 'prefilled' : 'today, anyone rostered'}</div> }))

vi.mock('../lib/supabase', () => ({
  supabase: {
    rpc() { return Promise.resolve({ data: [], error: null }) },
    from(table) {
      let method = null
      const builder = {
        select(_cols, opts) { method = opts?.head ? 'count' : 'select'; return builder },
        update(payload) { method = 'update'; updateCalls.push([table, payload]); return builder },
        eq(col, val) { eqCalls.push([table, col, val]); return builder },
        gte() { return builder },
        lte() { return builder },
        not() { return builder },
        neq() { return builder },
        or() { return builder },
        in() { return builder },
        order() { return builder },
        limit() { return builder },
        then(resolve, reject) {
          const result = mockResponses[`${table}:${method}`] || { data: [], error: null }
          return Promise.resolve(result).then(resolve, reject)
        },
      }
      return builder
    },
  },
}))

function renderDashboard() {
  return render(<DashboardPage />, { wrapper: MemoryRouter })
}

// Pinned so the fixtures below (fixed 2026 dates) stay on the correct side
// of "upcoming" as real time passes — same convention as
// LeaveDashboard.test.jsx.
describe('DashboardPage', () => {
  beforeEach(() => {
    vi.setSystemTime(new Date(2026, 7, 1, 9, 0, 0)) // 1 Aug 2026
    eqCalls.length = 0
    updateCalls.length = 0
    for (const key of Object.keys(mockResponses)) delete mockResponses[key]
  })
  afterEach(() => vi.useRealTimers())

  it('doctor: shows only their own upcoming leave, one card each, explicitly scoped by profile_id', async () => {
    mockAuth = { profile: { id: 'doctor-1', name: 'Jane' }, isAdmin: false }
    mockResponses['leave_requests:select'] = {
      data: [{ id: 'lr1', leave_type: 'annual', date_from: '2026-08-10', date_to: '2026-08-14', status: 'approved', annual_leave_days: 3 }],
      error: null,
    }

    renderDashboard()

    expect(await screen.findByText('Annual leave')).toBeInTheDocument()
    expect(screen.getByText('Mon 10 Aug')).toBeInTheDocument()
    expect(screen.getByText('Fri 14 Aug')).toBeInTheDocument()
    expect(screen.getByText('5 calendar days · 3 leave days')).toBeInTheDocument()
    expect(screen.getByText('Approved')).toBeInTheDocument()
    expect(screen.getByText('Next leave')).toBeInTheDocument()
    // Balance comes from the same approved annual row: 3 of 22 booked
    expect(screen.getByText('19')).toBeInTheDocument()
    expect(screen.getByText('3 of 22 booked · 0 pending')).toBeInTheDocument()
    expect(screen.queryByText(/more upcoming/)).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: /View all leave/ })).toHaveAttribute('href', '/leave?tab=my-leave')
    expect(eqCalls).toContainEqual(['leave_requests', 'profile_id', 'doctor-1'])
  })

  it('doctor: heads the shifts panel with its own title and a right-aligned roster link', async () => {
    mockAuth = { profile: { id: 'doctor-1', name: 'Jane' }, isAdmin: false }
    mockResponses['roster_entries:select'] = {
      data: [{ date: '2026-08-03', shift_type: { code: 'WD_08', label: 'Day', start_time: '08:00:00', end_time: '18:00:00', day_type: 'weekday', is_night_shift: false } }],
      error: null,
    }

    renderDashboard()

    // Title and link sit together above the panel, not inside it
    const heading = await screen.findByText('Upcoming shifts')
    const headingRow = heading.closest('div')
    expect(within(headingRow).getByRole('link', { name: /View roster/ })).toHaveAttribute('href', '/roster')
    expect(headingRow.querySelector('.card')).toBeNull()
  })

  it('doctor: keeps the shifts heading and roster link with nothing rostered, message inside the panel', async () => {
    mockAuth = { profile: { id: 'doctor-1', name: 'Jane' }, isAdmin: false }

    renderDashboard()

    // Heading and link stay put even with an empty week — only the panel's
    // contents change
    expect(await screen.findByText('Upcoming shifts')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /View roster/ })).toHaveAttribute('href', '/roster')
    const empty = screen.getByText('No shifts in the next 7 days')
    expect(empty).toHaveClass('card')
    // The link isn't duplicated inside the panel now the heading carries it
    expect(within(empty).queryByRole('link')).toBeNull()
  })

  it('doctor: with nothing booked the leave card shows the full balance and "None booked"', async () => {
    mockAuth = { profile: { id: 'doctor-1', name: 'Jane' }, isAdmin: false }

    renderDashboard()

    expect(await screen.findByText('None booked')).toBeInTheDocument()
    expect(screen.getByText('Annual leave · 2026')).toBeInTheDocument()
    expect(screen.getByText('22')).toBeInTheDocument()
    expect(screen.getByText('days left')).toBeInTheDocument()
    expect(screen.getByText('0 of 22 booked · 0 pending')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /View all leave/ })).toHaveAttribute('href', '/leave?tab=my-leave')
    // Request leave and Request swap side by side, above the first heading.
    const request = screen.getByRole('button', { name: 'Request leave' })
    const swap = screen.getByRole('link', { name: 'Request swap' })
    expect(swap).toHaveAttribute('href', '/swaps')
    expect(swap.parentElement).toBe(request.parentElement)
    expect(request.closest('section')).toBeNull()
    expect(request.compareDocumentPosition(screen.getByText('Upcoming shifts')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Capture leave' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Log late arrival' })).not.toBeInTheDocument()
  })

  it('doctor: a week strip over one shift card — opens on the next shift, a tap shows another day', async () => {
    mockAuth = { profile: { id: 'doctor-1', name: 'Jane' }, isAdmin: false }
    const today = todayStr()
    mockResponses['roster_entries:select'] = {
      data: [
        { date: today, profile_id: 'doctor-1', shift_type: { code: 'WD_08', label: 'Day shift', start_time: '08:00:00', end_time: '18:00:00', day_type: 'weekday', is_night_shift: false } },
        { date: today, profile_id: 'doctor-2', shift_type: { code: 'WD_08' }, profile: { surname: 'Landes' } },
        { date: addDays(today, 1), profile_id: 'doctor-1', shift_type: { code: 'WD_22', label: 'Night shift', start_time: '22:00:00', end_time: '08:00:00', day_type: 'weekday', is_night_shift: true } },
      ],
      error: null,
    }

    renderDashboard()

    // 09:00 on the pinned clock: today's 08:00–18:00 is under way.
    const card = await screen.findByTestId('upcoming-shift-card')
    expect(within(card).getByText('On now · 9h left')).toBeInTheDocument()
    expect(within(card).getByText('08:00 – 18:00')).toBeInTheDocument()
    expect(within(card).getByText('Day · 10h')).toBeInTheDocument()
    expect(within(within(card).getByRole('list', { name: 'On with' })).getByText('Landes')).toBeInTheDocument()
    // The break after it, and when the next one starts.
    expect(within(card).getByText('1 day 4h off')).toBeInTheDocument()
    expect(within(card).getByText(/next on Sunday 2 August at 22:00/)).toBeInTheDocument()
    // No consultant rostered: no on-call line.
    expect(screen.queryByTestId('upcoming-on-call')).not.toBeInTheDocument()

    // The strip: seven days, today pressed, a tap swaps the card.
    const strip = screen.getByRole('group', { name: 'The next seven days' })
    const days = within(strip).getAllByRole('button')
    expect(days).toHaveLength(7)
    expect(days[0]).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(days[1])
    expect(within(card).getByText('22:00 – 08:00')).toBeInTheDocument()
    expect(within(card).getByText('Night · 10h')).toBeInTheDocument()
    expect(within(card).getByText('Nothing else rostered yet')).toBeInTheDocument()
    // A day with nothing rostered says so, and when the next shift is.
    await userEvent.click(days[2])
    expect(within(card).getByText('Day off')).toBeInTheDocument()
    expect(within(card).getByText('Nothing else rostered yet')).toBeInTheDocument()
    await userEvent.click(days[0])
    expect(within(card).queryByText('Day off')).not.toBeInTheDocument()
  })

  it('doctor: the shift card names the consultant on call; Contact opens the contact menu', async () => {
    mockAuth = { profile: { id: 'doctor-1', name: 'Jane' }, isAdmin: false }
    const today = todayStr()
    mockResponses['roster_entries:select'] = {
      data: [
        { date: today, roster_month_id: 'rm-1', profile_id: 'doctor-1', consultant_profile_id: 'cons-1', consultant: { name: 'Philip', surname: 'Cloete', phone: '0821234567', email_verified: true }, shift_type: { code: 'WD_08', label: 'Day shift', start_time: '08:00:00', end_time: '18:00:00', day_type: 'weekday', is_night_shift: false } },
      ],
      error: null,
    }
    renderDashboard()
    const line = await screen.findByTestId('upcoming-on-call')
    expect(within(line).getByText('Consultant on call')).toBeInTheDocument()
    expect(within(line).getByText('Philip Cloete')).toBeInTheDocument()
    const name = within(line).getByRole('button', { name: /Philip Cloete, consultant on call/ })
    expect(name).toHaveTextContent('Contact')
    expect(name).toHaveAttribute('aria-haspopup', 'menu')
    // The button is not inside the card's roster link.
    expect(name.closest('a')).toBeNull()
    await userEvent.click(name)
    expect(await screen.findByTestId('contact-menu')).toBeInTheDocument()
    await userEvent.click(name)
    expect(screen.queryByTestId('contact-menu')).not.toBeInTheDocument()
  })

  it('doctor: a name under "On with" opens their contact menu', async () => {
    mockAuth = { profile: { id: 'doctor-1', name: 'Jane' }, isAdmin: false }
    const today = todayStr()
    mockResponses['roster_entries:select'] = {
      data: [
        { date: today, profile_id: 'doctor-1', shift_type: { code: 'WD_08', label: 'Day shift', start_time: '08:00:00', end_time: '18:00:00', day_type: 'weekday', is_night_shift: false } },
        { date: today, profile_id: 'doctor-2', shift_type: { code: 'WD_08' }, profile: { name: 'Ann', surname: 'Landes', role: 'doctor', phone: '0821234567', email_verified: true } },
      ],
      error: null,
    }
    renderDashboard()
    const card = await screen.findByTestId('upcoming-shift-card')
    expect(within(card).getAllByText('On with').length).toBeGreaterThan(0)
    const name = within(card).getAllByRole('button', { name: 'Landes. Contact' })[0]
    expect(name.closest('a')).toBeNull()
    await userEvent.click(name)
    expect(await screen.findByRole('menu', { name: 'Contact Landes' })).toBeInTheDocument()
  })

  // Regression: the last day of the strip said "Nothing else rostered in
  // the next 7 days" when the next shift was simply past the week shown.
  it('doctor: the end of the week still says when the next shift is', async () => {
    mockAuth = { profile: { id: 'doctor-1', name: 'Jane' }, isAdmin: false }
    const today = todayStr()
    mockResponses['roster_entries:select'] = {
      data: [
        { date: today, profile_id: 'doctor-1', shift_type: { code: 'WD_08', label: 'Day shift', start_time: '08:00:00', end_time: '18:00:00', day_type: 'weekday', is_night_shift: false } },
        // Nine days out: past the seven the strip shows.
        { date: addDays(today, 9), profile_id: 'doctor-1', shift_type: { code: 'WD_15', label: 'Late', start_time: '15:00:00', end_time: '01:00:00', day_type: 'weekday', is_night_shift: false } },
      ],
      error: null,
    }
    renderDashboard()
    const card = await screen.findByTestId('upcoming-shift-card')
    expect(within(card).getByText(/next on Monday 10 August at 15:00/)).toBeInTheDocument()
    const days = within(screen.getByRole('group', { name: 'The next seven days' })).getAllByRole('button')
    await userEvent.click(days[6])
    expect(within(card).getByText('Day off')).toBeInTheDocument()
    expect(within(card).getByText('Next on Monday 10 August at 15:00')).toBeInTheDocument()
    expect(within(card).queryByText(/Nothing else rostered/)).not.toBeInTheDocument()
  })

  it('doctor: on their own on-call day the line says "You", with no menu', async () => {
    mockAuth = { profile: { id: 'doctor-1', name: 'Jane' }, isAdmin: false }
    const today = todayStr()
    mockResponses['roster_entries:select'] = {
      data: [
        { date: today, profile_id: 'doctor-1', consultant_profile_id: 'doctor-1', consultant: { name: 'Jane', surname: 'Doe', phone: null, email_verified: false }, shift_type: { code: 'WD_08', label: 'Day shift', start_time: '08:00:00', end_time: '18:00:00', day_type: 'weekday', is_night_shift: false } },
      ],
      error: null,
    }
    renderDashboard()
    const line = await screen.findByTestId('upcoming-on-call')
    expect(within(line).getByText('You')).toBeInTheDocument()
    expect(within(line).queryByRole('button')).toBeNull()
  })

  it('doctor: the shift card opens the roster on its day; locums are marked in words', async () => {
    mockAuth = { profile: { id: 'doctor-1', name: 'Jane' }, isAdmin: false }
    const today = todayStr()
    mockResponses['roster_entries:select'] = {
      data: [
        { date: today, roster_month_id: 'rm-1', profile_id: 'doctor-1', shift_type: { code: 'WD_12', label: 'Weekday 12:00–22:00', start_time: '12:00:00', end_time: '22:00:00', day_type: 'weekday', is_night_shift: false } },
        { date: today, profile_id: 'loc-1', is_locum: false, shift_type: { code: 'WD_12' }, profile: { surname: 'Martin', role: 'locum' } },
        { date: today, profile_id: null, is_locum: true, locum_name: '[Alli]', shift_type: { code: 'WD_12' } },
        { date: today, profile_id: null, is_locum: true, locum_name: '[ ]', shift_type: { code: 'WD_12' } },
        { date: today, profile_id: 'doctor-2', shift_type: { code: 'WD_12' }, profile: { surname: 'Tout', role: 'doctor' } },
      ],
      error: null,
    }
    renderDashboard()
    const card = await screen.findByTestId('upcoming-shift-card')
    // (The mock answers every roster query with these rows, so the card repeats.)
    expect(within(card).getAllByText('Late · 10h').length).toBeGreaterThan(0)
    const team = within(card).getAllByRole('list', { name: 'On with' })[0]
    expect(within(team).getAllByRole('listitem').map(li => li.textContent)).toEqual(['Martin · locum', 'Alli · locum', 'Tout'])
    expect(screen.getAllByRole('link', { name: /Weekday 12:00–22:00, .*Open on the roster/ })[0])
      .toHaveAttribute('href', `/roster/rm-1?date=${today}&doctor=doctor-1`)
  })

  it('doctor: shows only the next leave, with a link to the rest', async () => {
    mockAuth = { profile: { id: 'doctor-1', name: 'Jane' }, isAdmin: false }
    mockResponses['leave_requests:select'] = {
      data: [
        { id: 'lr2', leave_type: 'annual', date_from: '2026-09-07', date_to: '2026-09-07', status: 'pending', annual_leave_days: 1 },
        { id: 'lr1', leave_type: 'annual', date_from: '2026-08-10', date_to: '2026-08-14', status: 'approved', annual_leave_days: 3 },
      ],
      error: null,
    }

    renderDashboard()

    // Soonest first, and only that one
    expect(await screen.findByText('Mon 10 Aug')).toBeInTheDocument()
    expect(screen.queryByText('Mon 7 Sep')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: /\+1 more upcoming/ })).toHaveAttribute('href', '/leave?tab=my-leave')
    // The next leave opens its planner on its first day's month.
    expect(screen.getByTestId('next-leave-link')).toHaveAttribute('href', '/leave?tab=planners&sub=annual&month=2026-08&highlight=2026-08-10')
    expect(screen.getByText('My leave')).toBeInTheDocument()
    // Pending counts the request, booked counts only approved days
    expect(screen.getByText('3 of 22 booked · 1 pending')).toBeInTheDocument()
  })

  it('doctor: omits the swap section entirely when nothing is waiting on them', async () => {
    mockAuth = { profile: { id: 'doctor-1', name: 'Jane' }, isAdmin: false }

    renderDashboard()

    await screen.findByText('None booked')
    expect(screen.queryByText('Swap requests for you')).not.toBeInTheDocument()
    expect(screen.queryByText(/No pending swap requests/)).not.toBeInTheDocument()
  })

  it('doctor: shows an incoming swap with both shifts, and accepting hands it to an admin', async () => {
    mockAuth = { profile: { id: 'doctor-1', name: 'Jane' }, isAdmin: false }
    mockResponses['swap_requests:select'] = {
      data: [{
        id: 'sw1', status: 'pending', requester_id: 'doctor-2', target_id: 'doctor-1',
        requester: { name: 'Sam', surname: 'Swapper' },
        requester_entry: { date: '2026-08-12', shift_type: { label: 'Night', start_time: '22:00:00', end_time: '08:00:00', is_night_shift: true } },
        target_entry: { date: '2026-08-15', shift_type: { label: 'Day', start_time: '08:00:00', end_time: '18:00:00', is_night_shift: false } },
      }],
      error: null,
    }

    renderDashboard()

    expect(await screen.findByText('Sam Swapper wants to swap with you')).toBeInTheDocument()
    expect(screen.getByText('Their shift')).toBeInTheDocument()
    expect(screen.getByText('Your shift')).toBeInTheDocument()
    expect(screen.getByText('22:00 - 08:00')).toBeInTheDocument()
    expect(screen.getByText('08:00 - 18:00')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Accept' }))

    expect(updateCalls).toContainEqual(['swap_requests', { status: 'accepted' }])
    expect(screen.queryByText('Sam Swapper wants to swap with you')).not.toBeInTheDocument()
  })

  it('doctor: declining a swap rejects it', async () => {
    mockAuth = { profile: { id: 'doctor-1', name: 'Jane' }, isAdmin: false }
    mockResponses['swap_requests:select'] = {
      data: [{
        id: 'sw1', status: 'pending', requester_id: 'doctor-2', target_id: 'doctor-1',
        requester: { name: 'Sam', surname: 'Swapper' },
        requester_entry: { date: '2026-08-12', shift_type: { label: 'Night', start_time: '22:00:00', end_time: '08:00:00', is_night_shift: true } },
        target_entry: { date: '2026-08-15', shift_type: { label: 'Day', start_time: '08:00:00', end_time: '18:00:00', is_night_shift: false } },
      }],
      error: null,
    }

    renderDashboard()

    await userEvent.click(await screen.findByRole('button', { name: 'Decline' }))
    expect(updateCalls).toContainEqual(['swap_requests', { status: 'rejected' }])
  })

  it('admin: needs-attention rows link to the approval queue, and carry no hours rows (those are the Rosters list Flags)', async () => {
    mockAuth = { profile: { id: 'admin-1', name: 'Admin' }, isAdmin: true }
    mockResponses['leave_requests:count'] = { count: 3, error: null }
    mockResponses['profiles:select'] = { data: [{ id: 'p1', name: 'Nadia', surname: 'Bennett', contract_type: 'five_eighths' }], error: null }

    renderDashboard()

    const pendingRow = await screen.findByRole('link', { name: /leave requests awaiting approval/ })
    expect(pendingRow).toHaveAttribute('href', '/leave?tab=requests')
    expect(within(pendingRow).getByText('3')).toBeInTheDocument()

    expect(screen.queryByRole('link', { name: /contracted hours this month/ })).not.toBeInTheDocument()
  })

  it('admin: lists the other attention rows, each a link, with a dot where a row has no count', async () => {
    mockAuth = { profile: { id: 'admin-1', name: 'Admin' }, isAdmin: true }
    fetchAdminAttention.mockResolvedValueOnce([
      { key: 'signups', count: 2, to: '/staff?tab=pending', label: 'sign-ups awaiting approval' },
      { key: 'next-roster-draft', to: '/roster/dec', label: "December's roster is still a draft" },
    ])

    renderDashboard()

    const signups = await screen.findByRole('link', { name: /sign-ups awaiting approval/ })
    expect(signups).toHaveAttribute('href', '/staff?tab=pending')
    expect(within(signups).getByText('2')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /December's roster is still a draft/ })).toHaveAttribute('href', '/roster/dec')
    expect(screen.queryByText('Nothing needs your attention')).not.toBeInTheDocument()
  })

  it('admin: summarises team leave now and in the next 7 days, ignoring leave further out', async () => {
    mockAuth = { profile: { id: 'admin-1', name: 'Admin' }, isAdmin: true }
    const today = todayStr()
    mockResponses['leave_requests:select'] = {
      data: [
        { id: 'now-1', leave_type: 'annual', date_from: today, date_to: today, profiles: { name: 'On', surname: 'Leave' } },
        { id: 'sick-1', leave_type: 'sick', date_from: today, date_to: today, profiles: { name: 'Off', surname: 'Sick' } },
        { id: 'sick-2', leave_type: 'sick', date_from: addDays(today, -3), date_to: addDays(today, -2), profiles: { name: 'Back', surname: 'Now' } },
        { id: 'soon-1', leave_type: 'annual', date_from: addDays(today, 3), date_to: addDays(today, 5), profiles: { name: 'Soon', surname: 'Doctor' } },
        { id: 'far-1', leave_type: 'annual', date_from: '2099-01-01', date_to: '2099-01-05', profiles: { name: 'Later', surname: 'Doctor' } },
      ],
      error: null,
    }

    renderDashboard()

    // One Team leave section: heading on the page with its link, a card
    // with a row for today and a row for the week ahead.
    expect(await screen.findByText('On Leave')).toBeInTheDocument()
    const heading = screen.getByText('Team leave').closest('div')
    expect(within(heading).getByRole('link', { name: /View team leave/ })).toHaveAttribute('href', '/leave?tab=team')
    const today_ = screen.getByText('Away today').closest('li')
    // Each name carries its leave type — "away" alone never said what for.
    expect(within(today_).getByText('On Leave')).toBeInTheDocument()
    expect(within(today_).getByText(/^Annual · /)).toBeInTheDocument()
    // Sick leave is not planned leave: it has its own panel, today and the last week
    expect(within(today_).queryByText('Off Sick')).not.toBeInTheDocument()
    expect(within(screen.getByText('Off sick today').closest('li')).getByText('Off Sick')).toBeInTheDocument()
    expect(within(screen.getByText('Off sick in the last 7 days').closest('li')).getByText('Back Now')).toBeInTheDocument()
    const next = screen.getByText('Away in the next 7 days').closest('li')
    expect(within(next).getByText('Soon Doctor')).toBeInTheDocument()
    expect(within(next).getByText(/^Annual · /)).toBeInTheDocument()
    // Every name carries its avatar, the same one the Staff list shows.
    expect(within(today_).getByText('OL')).toBeInTheDocument()
    expect(within(next).getByText('SD')).toBeInTheDocument()
    expect(screen.queryByText(/Later Doctor/)).not.toBeInTheDocument()
    // No client-side profile_id scoping for the admin's team-wide widgets
    expect(eqCalls.some(([table, col]) => table === 'leave_requests' && col === 'profile_id')).toBe(false)
  })

  it('admin: keeps both headings, with the empty messages inside their cards', async () => {
    mockAuth = { profile: { id: 'admin-1', name: 'Admin' }, isAdmin: true }

    renderDashboard()

    expect(await screen.findByText('Nothing needs your attention')).toBeInTheDocument()
    expect(screen.getByText('Nobody away today')).toBeInTheDocument()
    expect(screen.getByText('Nobody starting leave')).toBeInTheDocument()
    expect(screen.getByText('Needs attention')).toBeInTheDocument()
    // rows carry their own links; the heading has none to point the wrong way
    expect(screen.queryByRole('link', { name: /View requests/ })).not.toBeInTheDocument()
  })

  it('locum: shows own upcoming shifts, no leave widget', async () => {
    mockAuth = { profile: { id: 'locum-1', name: 'Loc' }, isAdmin: false, isClerk: false, isLocum: true }
    const today = todayStr()
    mockResponses['roster_entries:select'] = {
      data: [{ date: today, shift_type: { code: 'WD_08', label: 'Day shift', start_time: '08:00:00', end_time: '18:00:00', day_type: 'weekday', is_night_shift: false } }],
      error: null,
    }

    renderDashboard()

    expect(await screen.findByTestId('upcoming-shift-card')).toHaveTextContent('08:00 – 18:00')
    expect(screen.queryByText('Annual leave balance')).not.toBeInTheDocument()
    expect(screen.queryByText('Request leave')).not.toBeInTheDocument()
    expect(eqCalls).toContainEqual(['roster_entries', 'profile_id', 'locum-1'])
  })

  it('clerk: shows live team status (on shift, next 24h, on leave), no personal-leave widget', async () => {
    mockAuth = { profile: { id: 'clerk-1', name: 'Clerky' }, isAdmin: false, isClerk: true }
    const today = todayStr()
    const tomorrow = addDays(today, 1)
    mockResponses['roster_entries:select'] = {
      data: [
        {
          date: today, profile_id: 'p1',
          shift_type: { code: 'ALL_DAY', label: 'All day', start_time: '00:00:00', end_time: '23:59:00' },
          profile: { name: 'Onno', surname: 'Now' },
        },
        {
          date: tomorrow, profile_id: 'p2',
          shift_type: { code: 'EARLY', label: 'Early shift', start_time: '00:00:01', end_time: '10:00:00' },
          profile: { name: 'Sona', surname: 'Soon' },
        },
      ],
      error: null,
    }
    mockResponses['leave_requests:select'] = {
      data: [{ id: 'lv1', date_from: today, date_to: today, profiles: { name: 'Lea', surname: 'Vantly' } }],
      error: null,
    }

    renderDashboard()

    expect(await screen.findByText(/Onno Now — All day/)).toBeInTheDocument()
    expect(await screen.findByText(/Sona Soon — Early shift/)).toBeInTheDocument()
    expect(await screen.findByText('Lea Vantly')).toBeInTheDocument()
    expect(screen.queryByText('Your leave')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Roster' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Staff' })).toBeInTheDocument()
  })
})

describe('DashboardPage — Log late arrival', () => {
  it('admin: a button on the Needs attention heading opens the form with nothing but today filled in', async () => {
    mockAuth = { profile: { id: 'admin-1', name: 'Admin' }, isAdmin: true }
    renderDashboard()
    const button = await screen.findByRole('button', { name: 'Log late arrival' })
    // Above the Needs attention heading, not on it.
    expect(button.closest('section')).toBeNull()
    expect(button.compareDocumentPosition(screen.getByText('Needs attention')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.queryByRole('dialog', { name: 'Log late arrival' })).not.toBeInTheDocument()
    await userEvent.click(button)
    expect(screen.getByRole('dialog', { name: 'Log late arrival' })).toHaveTextContent('today, anyone rostered')
  })

  it('admin: Capture leave sits beside Log late arrival and opens the capture form', async () => {
    mockAuth = { profile: { id: 'admin-1', name: 'Admin' }, isAdmin: true }
    renderDashboard()
    const capture = await screen.findByRole('button', { name: 'Capture leave' })
    expect(capture.parentElement).toBe(screen.getByRole('button', { name: 'Log late arrival' }).parentElement)
    await userEvent.click(capture)
    expect(screen.getByRole('dialog', { name: 'Capture leave for a doctor' })).toBeInTheDocument()
  })

  it('doctor: Request leave opens the request form in place', async () => {
    mockAuth = { profile: { id: 'doctor-1', name: 'Jane' }, isAdmin: false }
    renderDashboard()
    await userEvent.click(await screen.findByRole('button', { name: 'Request leave' }))
    expect(screen.getByRole('dialog', { name: 'Request leave' })).toBeInTheDocument()
  })

  it('is not shown to a doctor', async () => {
    mockAuth = { profile: { id: 'doc-1', name: 'Doc' }, isAdmin: false }
    renderDashboard()
    await screen.findAllByText(/./)
    expect(screen.queryByRole('button', { name: 'Log late arrival' })).not.toBeInTheDocument()
  })
})

// The minute refresh keeps team leave, sick leave and the pending count
// current; Needs attention (about ten reads) has its own 5-minute refresh
// that also runs on return to the app.
describe('DashboardPage — admin refresh cadence', () => {
  beforeEach(() => {
    liveRefreshes.length = 0
    fetchAdminAttention.mockReset().mockResolvedValue([])
  })

  const latest = () => {
    // Each render registers both, in order: the minute one, then attention.
    const last = liveRefreshes.slice(-2)
    return { minute: last[0], attention: last[1] }
  }

  it('the minute refresh leaves Needs attention alone; its own runs every 5 minutes', async () => {
    mockAuth = { profile: { id: 'admin-1', name: 'Admin' }, isAdmin: true }
    renderDashboard()
    await screen.findByText('Nothing needs your attention')
    expect(fetchAdminAttention).toHaveBeenCalledTimes(1)

    const { minute, attention } = latest()
    expect(minute.opts.intervalMs).toBeUndefined() // the hook's 1-minute default
    expect(attention.opts).toMatchObject({ intervalMs: 5 * 60 * 1000, enabled: true })

    await act(async () => { await minute.refresh() })
    expect(fetchAdminAttention).toHaveBeenCalledTimes(1)

    fetchAdminAttention.mockResolvedValueOnce([{ key: 'signups', count: 2, to: '/staff?tab=pending', label: 'sign-ups awaiting approval' }])
    await act(async () => { await latest().attention.refresh() })
    expect(fetchAdminAttention).toHaveBeenCalledTimes(2)
    expect(await screen.findByRole('link', { name: /sign-ups awaiting approval/ })).toBeInTheDocument()
  })

  it('a doctor has no attention refresh running', async () => {
    mockAuth = { profile: { id: 'doctor-1', name: 'Jane' }, isAdmin: false }
    renderDashboard()
    await screen.findByText('Upcoming shifts')
    expect(latest().attention.opts.enabled).toBe(false)
    expect(fetchAdminAttention).not.toHaveBeenCalled()
  })
})
