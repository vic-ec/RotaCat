import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

const state = vi.hoisted(() => ({ auth: null, requests: [], calls: [], answers: {}, desktop: true }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => state.auth }))
vi.mock('../lib/supabase', () => ({ supabase: {} }))
vi.mock('../lib/useIsDesktop', () => ({ useIsDesktop: () => state.desktop }))
vi.mock('../lib/useLiveRefresh', () => ({ useLiveRefresh: () => {} }))
vi.mock('../lib/swapRequests', async () => {
  const real = await vi.importActual('../lib/swapRequests')
  return {
    ...real,
    fetchSwapRequests: async () => ({ requests: state.requests, error: null }),
    fetchTargetCount: async () => 3,
    fetchMyUpcomingShifts: async () => ({ shifts: [state.myShift], error: null }),
    fetchPeople: async ids => Object.fromEntries(ids.map(id => [id, person(id)])),
    callSwap: async (action, payload) => {
      state.calls.push([action, payload])
      const a = state.answers[action]
      return typeof a === 'function' ? a(payload) : (a || { ok: true })
    },
  }
})
const { default: SwapsPage } = await import('./SwapsPage')

const st = (start, end, night = false) => ({ start_time: `${start}:00`, end_time: `${end}:00`, is_night_shift: night, duration_hours: 10 })
const entry = (id, date, type = st('08:00', '18:00')) => ({ id, date, roster_month_id: 'dec', shift_type: type })
function person(id, extra = {}) { return { id, name: 'Sam', surname: id, category: 'MO', role: 'doctor', swap_group: 'senior', is_approved: true, is_active: true, ...extra } }
const row = (id, who, status, extra = {}) => ({ id, target_id: who, target_entry_id: `e-${who}`, status, person: person(who), entry: entry(`e-${who}`, '2026-12-17'), ...extra })
const req = (id, extra = {}) => ({
  id, kind: 'swap', status: 'pending', requester_id: 'Dlamini', requester: person('Dlamini'), target_id: null, winner: null,
  requester_entry_id: 'mine', requester_entry: entry('mine', '2026-12-15', st('15:00', '01:00')), target_entry: null, targets: [],
  created_at: '2026-12-01T08:00:00Z', expires_at: '2026-12-13T13:00:00Z', ...extra,
})
state.myShift = entry('mine', '2026-12-15', st('15:00', '01:00'))

function show(path = '/swaps') {
  return render(<MemoryRouter initialEntries={[path]}><SwapsPage /></MemoryRouter>)
}
const asDoctor = (id = 'Dlamini') => { state.auth = { profile: person(id), isAdmin: false } }
const asAdmin = (extra = {}) => { state.auth = { profile: person('Boss', { is_admin: true, category: 'Consultant', ...extra }), isAdmin: true } }

beforeEach(() => {
  state.requests = []; state.calls = []; state.desktop = true
  state.answers = { review: { ok: true, tier: 'clean', findings: [], hours: {} } }
})

describe('doctor sections', () => {
  it('shows the empty line and the Request a swap button', async () => {
    asDoctor()
    show()
    expect(await screen.findByText('No swap requests yet')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Request swap' }).length).toBeGreaterThan(0)
  })

  it('splits requests into Needs your reply, My requests and History, with counts', async () => {
    asDoctor()
    state.requests = [
      req('a', { requester_id: 'Jacobs', requester: person('Jacobs'), targets: [row('1', 'Dlamini', 'pending')] }),
      req('b', { targets: [row('2', 'Jacobs', 'pending'), row('3', 'Naidoo', 'declined')] }),
      req('c', { status: 'completed', target_id: 'Jacobs', winner: person('Jacobs'), target_entry: entry('j', '2026-12-17') }),
    ]
    show()
    expect(await screen.findByRole('button', { name: /Needs your reply\s*1/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /My requests\s*1/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /History\s*1/ })).toBeInTheDocument()

    const card = screen.getByTestId('needs-reply-card')
    expect(within(card).getByText('Sam Jacobs asks to swap')).toBeInTheDocument()
    expect(await within(card).findByText(/sent to 3 people/)).toBeInTheDocument()
    expect(within(card).getByText('You give')).toBeInTheDocument()
    expect(within(card).getByText('You get')).toBeInTheDocument()
    expect(await within(card).findByText('No rules affected')).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: 'Accept' })).toBeInTheDocument()

    expect(screen.getByText('Asked Sam Jacobs (MO), Sam Naidoo (MO) · 1 declined')).toBeInTheDocument()
    expect(screen.getByText('With Sam Jacobs (MO) · Thu 17 Dec · 08:00–18:00')).toBeInTheDocument()
  })

  it('names every shift as a link to its day on the roster', async () => {
    asDoctor()
    state.requests = [req('b', { targets: [row('2', 'Jacobs', 'pending')] })]
    show()
    const link = await screen.findByRole('link', { name: 'Tue 15 Dec · 15:00–01:00' })
    expect(link).toHaveAttribute('href', '/roster/dec?date=2026-12-15&doctor=Dlamini')
  })

  it('gives each status tag its icon', async () => {
    asDoctor()
    state.requests = [
      req('b', { targets: [row('2', 'Jacobs', 'pending')] }),
      req('c', { status: 'awaiting_admin', target_id: 'Jacobs', winner: person('Jacobs') }),
      req('d', { status: 'completed', target_id: 'Jacobs', winner: person('Jacobs') }),
      req('e', { status: 'expired' }),
      req('f', { status: 'cancelled' }),
    ]
    show()
    const icon = async label => (await screen.findByText(label)).parentElement.querySelector('[data-icon]')?.getAttribute('data-icon') ?? null
    expect(await icon('Waiting for a reply')).toBe('MessageCircleMore')
    expect(await icon('Waiting for admin')).toBe('Clock')
    expect(await icon('Swapped')).toBe('MessageCircleCheck')
    expect(await icon('Expired')).toBe('Hourglass')
    // No icon to fall back on, so the row keeps the word on every screen.
    expect((await screen.findByText('Cancelled')).querySelector('[data-icon]')).toBeNull()
    // In a row the words are kept for screen readers and hidden on a phone.
    expect(screen.getByText('Swapped')).toHaveClass('sr-only', 'md:not-sr-only')
  })

  it('keeps History closed on a phone', async () => {
    asDoctor()
    state.desktop = false
    state.requests = [req('c', { status: 'completed', target_id: 'Jacobs', winner: person('Jacobs') })]
    show()
    expect(await screen.findByRole('button', { name: /History/ })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('Swapped')).not.toBeInTheDocument()
  })

  it('copes with a request whose shift was deleted', async () => {
    asDoctor()
    state.requests = [req('c', { status: 'cancelled', requester_entry: null, cancel_reason: 'The shift was removed from the roster.' })]
    show()
    expect(await screen.findByText('Shift no longer on the roster')).toBeInTheDocument()
  })
})

describe('details and reply', () => {
  it('my open request: who was asked, the expiry line, Change people and a confirmed Cancel', async () => {
    asDoctor()
    state.requests = [req('b', { requester_notes: 'Course', targets: [row('2', 'Jacobs', 'pending'), row('3', 'Naidoo', 'declined')] })]
    show('/swaps?request=b')
    const panel = await screen.findByRole('dialog')
    expect(within(panel).getByText('Asked · first to accept gets it')).toBeInTheDocument()
    expect(within(panel).getByText('Waiting')).toBeInTheDocument()
    expect(within(panel).getByText('Declined')).toBeInTheDocument()
    expect(within(panel).getByText(/48 hours before the shift\. After that, ask admin\./)).toBeInTheDocument()
    // A clean request keeps the reason behind one row.
    expect(within(panel).getByRole('button', { name: /Reason and replies · 1/ })).toHaveAttribute('aria-expanded', 'false')
    expect(within(panel).queryByText('Course')).not.toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: 'Change people' })).toBeInTheDocument()

    await userEvent.click(within(panel).getByRole('button', { name: 'Cancel request' }))
    expect(state.calls.some(c => c[0] === 'cancel')).toBe(false)
    await userEvent.click(within(panel).getByRole('button', { name: 'Yes, cancel it' }))
    expect(state.calls).toContainEqual(['cancel', { request_id: 'b' }])
    expect(await screen.findByText('Request cancelled.')).toBeInTheDocument()
  })

  it('reply, clean: check list, the no-approval banner, the reason behind a row, then the swapped toast', async () => {
    asDoctor()
    state.requests = [req('a', { requester_id: 'Jacobs', requester: person('Jacobs'), requester_notes: 'Course', targets: [row('1', 'Dlamini', 'pending')] })]
    state.answers.review = { ok: true, tier: 'clean', findings: [], hours: { Dlamini: [{ month: '2026-12', before: 224, after: 224 }] } }
    state.answers.accept = { ok: true, status: 'completed' }
    show('/swaps?request=a')
    const panel = await screen.findByRole('dialog', { name: 'Swap request received' })
    expect(await within(panel).findByText('Your hours in December stay at 224')).toBeInTheDocument()
    expect(within(panel).getByText('Same group: both seniors')).toBeInTheDocument()
    expect(within(panel).getByTestId('swap-banner')).toHaveTextContent('No admin approval needed. The roster updates as soon as you accept. Admin is informed.')
    expect(within(panel).queryByText('Course')).not.toBeInTheDocument()
    expect(within(panel).getByLabelText('Your reply (optional, seen by Sam Jacobs and admin)')).toBeInTheDocument()

    await userEvent.click(within(panel).getByRole('button', { name: 'Accept swap' }))
    expect(state.calls).toContainEqual(['accept', { request_id: 'a', target_row_id: '1', note: '' }])
    expect(await screen.findByText('Swapped. You now work Tue 15 Dec 15:00–01:00.')).toBeInTheDocument()
  })

  it('reply, needs admin: the reason in full, a warning mark and the approval banner', async () => {
    asDoctor()
    state.requests = [req('a', { requester_id: 'Jacobs', requester: person('Jacobs'), requester_notes: 'Course', targets: [row('1', 'Dlamini', 'pending')] })]
    state.answers.review = { ok: true, tier: 'admin', findings: [{ code: 'inside_48_hours', tier: 'admin', doctorId: null, message: 'Inside 48 hours.' }], hours: {} }
    state.answers.accept = { ok: true, status: 'awaiting_admin' }
    show('/swaps?request=a')
    const panel = await screen.findByRole('dialog')
    expect(await within(panel).findByText('Less than 48 hours before a shift')).toBeInTheDocument()
    expect(within(panel).getByLabelText('Warning')).toBeInTheDocument()
    expect(within(panel).getByText('Course')).toBeInTheDocument()
    expect(within(panel).getByTestId('swap-banner')).toHaveTextContent('Admin approval needed. If you accept, admin decides. The roster does not change until then.')
    await userEvent.click(within(panel).getByRole('button', { name: 'Accept swap' }))
    expect(await screen.findByText('Accepted. Waiting for admin.')).toBeInTheDocument()
  })
})

describe('request a swap', () => {
  const candidates = {
    ok: true, kind: 'swap', group: 'senior', unavailable: 2,
    candidates: [
      { target_id: 'Jacobs', target_entry_id: 'j1', tier: 'clean', date: '2026-12-17', start: '08:00', end: '18:00', hours: 10 },
      { target_id: 'Naidoo', target_entry_id: 'n1', tier: 'admin', date: '2026-12-18', start: '08:00', end: '18:00', hours: 10 },
    ],
  }
  const cover = { ok: true, kind: 'cover', group: 'senior', unavailable: 1, candidates: [{ target_id: 'Jacobs', target_entry_id: null, tier: 'admin', hours_before: 214, hours_after: 224 }] }

  async function openSheet(list = candidates) {
    asDoctor()
    state.answers.candidates = p => (p.kind === 'cover' ? cover : list)
    state.answers.create = { ok: true, request_id: 'new' }
    show()
    await userEvent.click((await screen.findAllByRole('button', { name: 'Request swap' }))[0])
    await userEvent.click(await screen.findByRole('button', { name: /Tuesday 15 December/ }))
    return screen.findByRole('dialog', { name: 'Request a swap' })
  }

  it('offers no cover-only option, and filters the list by time of day and by day', async () => {
    const sheet = await openSheet({ ...candidates, candidates: [
      ...candidates.candidates.slice(0, 1),
      { target_id: 'Adams', target_entry_id: 'a1', tier: 'clean', date: '2026-12-18', start: '15:00', end: '23:00', hours: 8 },
      { target_id: 'Naidoo', target_entry_id: 'n1', tier: 'admin', date: '2026-12-18', start: '07:00', end: '17:00', hours: 10 },
    ] })
    expect(within(sheet).queryByRole('button', { name: 'Cover only' })).not.toBeInTheDocument()
    await within(sheet).findByRole('checkbox', { name: /Jacobs/ })
    const first = () => within(sheet).getAllByRole('checkbox')[0].closest('label').textContent
    expect(first()).toContain('Jacobs')
    // The shift being swapped sits in the title bar.
    expect(within(sheet).getByTestId('swap-own-shift')).toHaveTextContent('Tue 15 Dec 2026 15h-01h • Late • 10h')
    expect(within(sheet).queryByRole('button', { name: 'Name' })).not.toBeInTheDocument()
    // Time of day: Late keeps only the 15:00 shift.
    await userEvent.click(within(sheet).getByRole('button', { name: 'Late' }))
    expect(within(sheet).getAllByRole('checkbox')).toHaveLength(1)
    expect(first()).toContain('Adams')
    await userEvent.click(within(sheet).getByRole('button', { name: 'All' }))
    await userEvent.click(within(sheet).getByRole('radio', { name: 'Fri 18 Dec' }))
    expect(within(sheet).getAllByRole('checkbox')).toHaveLength(2)
    await userEvent.click(within(sheet).getByRole('button', { name: /Days/ }))
    expect(within(sheet).getAllByRole('checkbox')).toHaveLength(3)
    expect(within(sheet).getByTestId('swap-key')).toHaveTextContent('swaps as soon as they accept')
  })

  it('needs a reason only when admin will be involved', async () => {
    const sheet = await openSheet()
    expect(await within(sheet).findByRole('img', { name: /Swaps at once/ })).toBeInTheDocument()
    // The (!) opens the explainer: the rule, and what this swap would do.
    await userEvent.click(within(sheet).getByRole('button', { name: /Needs admin approval: see why/ }))
    const why = await screen.findByTestId('rule-explainer')
    expect(why).toHaveTextContent('You can still ask: admin decides once your colleague accepts.')
    await userEvent.click(screen.getByRole('button', { name: 'Got it' }))
    expect(within(sheet).getByText('2 other colleagues are not available for this shift.')).toBeInTheDocument()
    const send = () => within(sheet).getByRole('button', { name: /^Send to/ })
    expect(send()).toBeDisabled()

    await userEvent.click(within(sheet).getByRole('checkbox', { name: /Jacobs/ }))
    expect(send()).toHaveTextContent('Send to 1 person')
    expect(send()).toBeEnabled()
    expect(within(sheet).queryByText(/required/)).not.toBeInTheDocument()

    await userEvent.click(within(sheet).getByRole('checkbox', { name: /Naidoo/ }))
    expect(send()).toHaveTextContent('Send to 2 people')
    expect(within(sheet).getByText(/required/)).toBeInTheDocument()
    expect(send()).toBeDisabled()

    await userEvent.type(within(sheet).getByLabelText(/^Reason/), 'Course')
    await userEvent.click(send())
    expect(state.calls).toContainEqual(['create', {
      entry_id: 'mine', kind: 'swap', reason: 'Course',
      targets: [{ target_id: 'Jacobs', target_entry_id: 'j1' }, { target_id: 'Naidoo', target_entry_id: 'n1' }],
    }])
    expect(await screen.findByText('Request sent to 2 people')).toBeInTheDocument()
  })
})

describe('admin', () => {
  const waiting = req('w', {
    status: 'awaiting_admin', needs_admin: true, target_id: 'Jacobs', winner: person('Jacobs'), target_entry: entry('j', '2026-12-17'),
    requester_notes: 'Course', accepted_at: '2026-12-02T08:00:00Z',
    admin_reasons: [{ code: 'inside_48_hours', tier: 'admin', message: 'The swap is inside 48 hours of a shift.' }],
    targets: [row('1', 'Jacobs', 'accepted', { response_note: 'Happy to' })],
  })

  it('has the three tabs with counts, and the note about automatic swaps', async () => {
    asAdmin()
    state.requests = [waiting, req('p', { targets: [row('2', 'Jacobs', 'pending')] }), req('d', { status: 'completed', target_id: 'Jacobs', winner: person('Jacobs') })]
    show()
    // The count is the tab's badge, as on every other tab in the app.
    expect(await screen.findByRole('button', { name: 'For approval1' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'In progress1' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Waiting for your decision/ })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Sam Dlamini (MO) and Sam Jacobs (MO)')).toBeInTheDocument()
    expect(screen.getByText('Inside 48 hours')).toBeInTheDocument()
    expect(screen.getByText(/Only swaps that touch a rule or contracted hours wait here for your review/)).toBeInTheDocument()
    // A consultant admin has no swaps of their own.
    expect(screen.queryByRole('button', { name: /My swaps/ })).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /In progress/ }))
    expect(screen.getAllByTestId('swap-row')).toHaveLength(1)
    await userEvent.click(screen.getByRole('button', { name: 'All swaps' }))
    expect(screen.getAllByTestId('swap-row')).toHaveLength(3)
    // Grouped by month under the standard section bar.
    expect(screen.getByRole('button', { name: /December 2026/ })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Any status' }))
    await userEvent.click(screen.getByRole('option', { name: 'Swapped' }))
    expect(screen.getAllByTestId('swap-row')).toHaveLength(1)
  })

  it('an admin who is a rostered doctor also gets their own sections', async () => {
    asAdmin({ category: 'MO' })
    show()
    expect(await screen.findByRole('button', { name: /My swaps/ })).toBeInTheDocument()
  })

  it('review: reason and reply in full, the findings, both doctors\' hours, approve', async () => {
    asAdmin()
    state.requests = [waiting]
    state.answers.review = {
      ok: true, tier: 'admin', findings: waiting.admin_reasons,
      hours: { Dlamini: [{ month: '2026-12', before: 222, after: 222 }], Jacobs: [{ month: '2026-12', before: 226, after: 226 }] },
    }
    show('/swaps?request=w')
    const panel = await screen.findByRole('dialog', { name: 'Swap requiring admin approval' })
    expect(within(panel).getByText('Sam Dlamini gives')).toBeInTheDocument()
    expect(within(panel).getByText('Sam Jacobs gives')).toBeInTheDocument()
    expect(within(panel).getByText('Course')).toBeInTheDocument()
    expect(within(panel).getByText('Happy to')).toBeInTheDocument()
    const cards = within(panel).getByTestId('rule-cards')
    expect(cards).toHaveTextContent('Why this needs your approval · 1 rule')
    expect(cards).toHaveTextContent('Inside 48 hours')
    expect(cards).toHaveTextContent('The swap is inside 48 hours of a shift.')
    expect(await within(panel).findByText('Sam Jacobs\'s hours in December stay at 226')).toBeInTheDocument()
    expect(within(panel).getByPlaceholderText('For example: try Tue 22 Dec instead')).toBeInTheDocument()
    await userEvent.click(within(panel).getByRole('button', { name: 'Approve' }))
    expect(state.calls).toContainEqual(['approve', { request_id: 'w', note: '' }])
  })

  it('review: reject asks first; a blocked swap offers Reject only', async () => {
    asAdmin()
    state.requests = [waiting]
    state.answers.review = { ok: true, tier: 'blocked', findings: [{ code: 'leave', tier: 'blocked', message: 'Jacobs is on leave on Tue 15 Dec.' }], hours: {} }
    show('/swaps?request=w')
    const panel = await screen.findByRole('dialog')
    await waitFor(() => expect(within(panel).getByTestId('swap-banner')).toHaveTextContent('This swap is no longer possible. Jacobs is on leave on Tue 15 Dec.'))
    expect(within(panel).queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument()
    await userEvent.click(within(panel).getByRole('button', { name: 'Reject…' }))
    expect(state.calls.some(c => c[0] === 'reject')).toBe(false)
    await userEvent.click(within(panel).getByRole('button', { name: 'Yes, reject' }))
    expect(state.calls).toContainEqual(['reject', { request_id: 'w', note: '' }])
  })
})
