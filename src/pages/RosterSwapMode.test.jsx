import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Routes, Route } from 'react-router-dom'

// Swap mode on the roster: the entry point on a doctor's own shift, the
// chip states, the request panel, and the marker on a swapped shift.
const state = vi.hoisted(() => ({ auth: null, status: 'published', calls: [], open: {}, swapped: {}, desktop: true }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => state.auth }))
vi.mock('../lib/changeLog', () => ({ logRosterEntryChange: vi.fn(), setLogErrorListener: vi.fn(), fetchLatestChangeByEntry: vi.fn().mockResolvedValue(new Map()) }))
vi.mock('../lib/approvedLeave', async () => ({ ...(await vi.importActual('../lib/approvedLeave')), fetchApprovedLeave: vi.fn().mockResolvedValue([]) }))
vi.mock('../lib/weekendPatternSync', () => ({ syncWeekendPatternsFromEntries: vi.fn() }))
vi.mock('../components/RosterLanesView', () => ({ default: () => null, LanesLegend: () => null }))
vi.mock('../lib/swapRequests', async () => ({
  ...(await vi.importActual('../lib/swapRequests')),
  fetchMyOpenRequestsByEntry: async () => state.open,
  fetchSwappedEntries: async () => state.swapped,
  fetchPeople: async ids => Object.fromEntries(ids.map(id => [id, PEOPLE.find(p => p.id === id)])),
  callSwap: async (action, payload) => {
    state.calls.push([action, payload])
    if (action === 'candidates') return { ok: true, kind: payload.kind, group: 'senior', unavailable: 1, candidates: payload.kind === 'cover' ? [] : CANDIDATES }
    return { ok: true, request_id: 'new' }
  },
}))

const SHIFT_TYPES = [
  { id: 'd', code: 'WD_08', start_time: '08:00:00', end_time: '18:00:00' },
  { id: 'l', code: 'WD_15', start_time: '15:00:00', end_time: '01:00:00' },
]
const doc = (id, surname, extra = {}) => ({ id, name: surname, surname, category: 'MO', role: 'doctor', swap_group: 'senior', is_active: true, is_approved: true, color_code: '#2563EB', ...extra })
const PEOPLE = [doc('me', 'Dlamini'), doc('jac', 'Jacobs'), doc('nai', 'Naidoo'), doc('bot', 'Botha')]
const ENTRIES = [
  { id: 'past', date: '2026-08-03', shift_type_id: 'd', profile_id: 'me', position: 0 },
  { id: 'mine', date: '2026-08-20', shift_type_id: 'l', profile_id: 'me', position: 0 },
  { id: 'mine2', date: '2026-08-25', shift_type_id: 'd', profile_id: 'me', position: 0 },
  { id: 'clean', date: '2026-08-21', shift_type_id: 'd', profile_id: 'jac', position: 0 },
  { id: 'adm', date: '2026-08-19', shift_type_id: 'd', profile_id: 'nai', position: 0 },
  { id: 'off', date: '2026-08-18', shift_type_id: 'd', profile_id: 'bot', position: 0 },
  { id: 'later', date: '2026-08-27', shift_type_id: 'd', profile_id: 'jac', position: 0 },
]
const CANDIDATES = [
  { target_id: 'nai', target_entry_id: 'adm', tier: 'admin', date: '2026-08-19', start: '08:00', end: '18:00', hours: 10 },
  { target_id: 'jac', target_entry_id: 'clean', tier: 'clean', date: '2026-08-21', start: '08:00', end: '18:00', hours: 10 },
  { target_id: 'jac', target_entry_id: 'later', tier: 'clean', date: '2026-08-27', start: '08:00', end: '18:00', hours: 10 },
]

vi.mock('../lib/supabase', () => ({
  supabase: {
    rpc: () => Promise.resolve({ data: [], error: null }),
    from(table) {
      let single = false
      const filters = []
      const b = {
        select: () => b, update: () => b, insert: () => b, delete: () => b, neq: () => b, in: () => b, is: () => b, not: () => b,
        gte: () => b, lte: () => b, order: () => b, limit: () => b,
        eq(c, v) { filters.push([c, v]); return b },
        maybeSingle() { single = true; return b },
        single() { single = true; return b },
        then(resolve, reject) {
          let data = []
          if (table === 'roster_months') {
            const roster = { id: 'rm1', year: 2026, month: 8, status: state.status, deleted_at: null }
            data = single ? roster : [roster]
          }
          if (table === 'roster_entries') data = ENTRIES
          if (table === 'profiles') data = filters.some(([c, v]) => c === 'category' && v === 'Consultant') ? [] : PEOPLE
          if (table === 'shift_types') data = single ? SHIFT_TYPES[0] : SHIFT_TYPES
          return Promise.resolve({ data, error: null }).then(resolve, reject)
        },
      }
      return b
    },
  },
}))
const { default: RosterGridPage } = await import('./RosterGridPage')

function show() {
  window.matchMedia = vi.fn().mockReturnValue({ matches: state.desktop, addEventListener: vi.fn(), removeEventListener: vi.fn() })
  return render(
    <MemoryRouter initialEntries={['/roster/rm1']}>
      <Routes><Route path="/roster/:id" element={<RosterGridPage />} /><Route path="/swaps" element={<p>Swaps page</p>} /></Routes>
    </MemoryRouter>
  )
}
const chip = id => document.querySelector(`[data-entry-id="${id}"]`)
async function loaded() { await waitFor(() => expect(chip('mine')).not.toBeNull()) }
async function enterSwapMode() {
  show()
  await loaded()
  await userEvent.click(chip('mine'))
  await userEvent.click(await screen.findByRole('button', { name: 'Request swap' }))
  await waitFor(() => expect(chip('clean')).toHaveAttribute('data-swap-state', 'can'))
}

beforeEach(() => {
  vi.setSystemTime(new Date(2026, 7, 5, 9, 0, 0))
  Object.assign(state, { auth: { isAdmin: false, isLocum: false, user: { id: 'me' }, profile: PEOPLE[0] }, status: 'published', calls: [], open: {}, swapped: {}, desktop: true })
})

describe('entry point', () => {
  it('offers Request swap on my own upcoming shift only', async () => {
    show()
    await loaded()
    await userEvent.click(chip('clean'))
    expect(screen.queryByRole('button', { name: 'Request swap' })).not.toBeInTheDocument()
    await userEvent.click(chip('past'))
    expect(screen.queryByRole('button', { name: 'Request swap' })).not.toBeInTheDocument()
    await userEvent.click(chip('mine'))
    expect(await screen.findByRole('button', { name: 'Request swap' })).toBeInTheDocument()
  })

  it('offers nothing on a draft roster', async () => {
    state.status = 'draft'
    state.auth = { isAdmin: true, isLocum: false, user: { id: 'me' }, profile: { ...PEOPLE[0], is_admin: true } }
    show()
    await loaded()
    await userEvent.click(chip('mine'))
    expect(screen.queryByRole('button', { name: 'Request swap' })).not.toBeInTheDocument()
  })

  it('shows View swap request when the shift is already in an open request', async () => {
    state.open = { mine: 'r9' }
    show()
    await loaded()
    await waitFor(async () => {
      await userEvent.click(chip('mine'))
      expect(screen.getByRole('button', { name: 'View swap request' })).toBeInTheDocument()
    })
    expect(screen.queryByRole('button', { name: 'Request swap' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'View swap request' }))
    expect(await screen.findByText('Swaps page')).toBeInTheDocument()
  })
})

describe('swap mode', () => {
  it('lights what can be taken, marks needs-admin, dims the rest and shows the legend', async () => {
    await enterSwapMode()
    expect(chip('mine')).toHaveAttribute('data-swap-state', 'mine')
    expect(within(chip('mine')).getByText('you')).toBeInTheDocument()
    expect(chip('mine').className).toContain('ring-accent')
    expect(chip('adm')).toHaveAttribute('data-swap-state', 'admin')
    expect(within(chip('adm')).getByTestId('swap-needs-admin')).toBeInTheDocument()
    expect(chip('off').className).toContain('opacity-30')
    expect(chip('mine2').className).toContain('opacity-30')
    const legend = screen.getByTestId('swap-legend')
    for (const label of ['You or chosen', 'Can swap', 'Needs admin', 'Not available']) expect(within(legend).getByText(label)).toBeInTheDocument()
    expect(screen.getByTestId('swap-desktop-bar')).toHaveTextContent('Choosing a shift to swap into — your shift: Thu 20 Aug 15:00–01:00 · click a lit shift, you can choose more than one')
  })

  it('a dimmed shift cannot be chosen; a lit one ticks and unticks', async () => {
    await enterSwapMode()
    await userEvent.click(chip('off'))
    expect(chip('off')).toHaveAttribute('data-swap-state', 'off')
    await userEvent.click(chip('clean'))
    expect(chip('clean')).toHaveAttribute('data-swap-state', 'chosen')
    expect(within(chip('clean')).getByTestId('swap-chosen')).toBeInTheDocument()
    await userEvent.click(chip('clean'))
    expect(chip('clean')).toHaveAttribute('data-swap-state', 'can')
  })

  it('desktop: the panel lists the chosen shifts, needs a reason for a needs-admin one, and sends', async () => {
    await enterSwapMode()
    const panel = screen.getByTestId('swap-panel')
    const send = () => within(panel).getByRole('button', { name: /^Send to/ })
    expect(send()).toBeDisabled()
    await userEvent.click(chip('clean'))
    await userEvent.click(chip('later'))
    expect(send()).toHaveTextContent('Send to 1 person')
    expect(send()).toBeEnabled()
    await userEvent.click(within(panel).getByRole('button', { name: 'Remove Jacobs Thu 27 Aug' }))
    expect(chip('later')).toHaveAttribute('data-swap-state', 'can')
    await userEvent.click(chip('adm'))
    expect(within(panel).getByText(/required/)).toBeInTheDocument()
    expect(send()).toBeDisabled()
    await userEvent.type(within(panel).getByLabelText(/^Reason/), 'Course')
    await userEvent.click(send())
    expect(state.calls).toContainEqual(['create', {
      entry_id: 'mine', kind: 'swap', reason: 'Course',
      targets: [{ target_id: 'nai', target_entry_id: 'adm' }, { target_id: 'jac', target_entry_id: 'clean' }],
    }])
    expect(await screen.findByText('Request sent to 2 people')).toBeInTheDocument()
    expect(screen.queryByTestId('swap-panel')).not.toBeInTheDocument()
    expect(chip('mine')).not.toHaveAttribute('data-swap-state')
  })

  it('Cancel leaves swap mode; "Ask for cover instead" opens the sheet on Cover only', async () => {
    await enterSwapMode()
    await userEvent.click(within(screen.getByTestId('swap-panel')).getByRole('button', { name: 'Ask for cover instead' }))
    const sheet = await screen.findByRole('dialog', { name: 'Request a swap' })
    expect(within(sheet).getByRole('button', { name: 'Cover only' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(within(sheet).getByRole('button', { name: 'Back' }))
    await userEvent.click(within(screen.getByTestId('swap-desktop-bar')).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByTestId('swap-legend')).not.toBeInTheDocument()
    expect(chip('clean')).not.toHaveAttribute('data-swap-state')
  })

  it('phone: week view, choices kept across weeks, and Review opens the sheet with them ticked', async () => {
    state.desktop = false
    await enterSwapMode()
    // The week of the shift being swapped (Mon 17 to Sun 23 Aug).
    expect(chip('later')).toBeNull()
    const bar = screen.getByTestId('swap-phone-bar')
    expect(bar).toHaveTextContent('Swapping Thu 20 Aug · 15:00')
    expect(bar).toHaveTextContent('0 shifts chosen')
    expect(within(bar).getByRole('button', { name: 'Review' })).toBeDisabled()
    await userEvent.click(chip('clean'))
    expect(bar).toHaveTextContent('1 shift chosen')
    // Choices are kept while stepping through the weeks.
    await userEvent.click(screen.getAllByRole('button', { name: 'Next week' })[0])
    await waitFor(() => expect(chip('later')).not.toBeNull())
    expect(chip('clean')).toBeNull()
    expect(bar).toHaveTextContent('1 shift chosen')
    await userEvent.click(screen.getAllByRole('button', { name: 'Previous week' })[0])
    await waitFor(() => expect(chip('clean')).toHaveAttribute('data-swap-state', 'chosen'))
    await userEvent.click(within(bar).getByRole('button', { name: 'Review' }))
    const sheet = await screen.findByRole('dialog', { name: 'Request a swap' })
    await waitFor(() => expect(within(sheet).getByRole('checkbox', { name: /Jacobs.*Fri 21 Aug/ })).toBeChecked())
    expect(within(sheet).getByRole('checkbox', { name: /Naidoo/ })).not.toBeChecked()
  })

  it('cannot be on together with Edit mode', async () => {
    state.auth = { isAdmin: true, isLocum: false, user: { id: 'me' }, profile: { ...PEOPLE[0], is_admin: true } }
    show()
    await loaded()
    expect(screen.getByRole('button', { name: /^Edit/ })).toBeInTheDocument()
    await userEvent.click(chip('mine'))
    await userEvent.click(await screen.findByRole('button', { name: 'Request swap' }))
    await waitFor(() => expect(screen.getByTestId('swap-legend')).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: /^Edit/ })).not.toBeInTheDocument()
    expect(screen.queryByTestId('roster-edit-bar')).not.toBeInTheDocument()
  })
})

describe('after a swap', () => {
  it('marks a swapped shift, says who with, and never prints the marker', async () => {
    state.swapped = { clean: 'Swapped with Dlamini on Thu 20 Aug' }
    show()
    await loaded()
    const marker = await within(chip('clean')).findByTestId('swap-marker')
    expect(marker).toHaveAttribute('aria-label', 'Swapped with Dlamini on Thu 20 Aug')
    expect(marker.getAttribute('class')).toContain('print:hidden')
    expect(chip('clean')).toHaveAttribute('title', 'Swapped with Dlamini on Thu 20 Aug')
    expect(within(chip('mine')).queryByTestId('swap-marker')).not.toBeInTheDocument()
  })
})
