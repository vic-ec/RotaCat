import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

// Data shaped like the live table on 7 Dec 2026, when the Rotations tab
// crashed: a doctor whose current rotation is followed, the next day, by one
// with no end date, so their block has no end date either.
const rotations = [
{ id: 'r1', doctor_id: '431a', rotation_type: 'OT', subtype: 'PSYCH', start_date: '2026-01-01', end_date: '2026-12-31' },
{ id: 'r2', doctor_id: 'f6df', rotation_type: 'EC', subtype: null, start_date: '2026-01-01', end_date: '2026-06-30' },
{ id: 'r3', doctor_id: '0362', rotation_type: 'EC', subtype: null, start_date: '2026-01-01', end_date: '2026-06-30' },
{ id: 'r4', doctor_id: '1643', rotation_type: 'EC', subtype: null, start_date: '2026-01-01', end_date: '2026-12-31' },
{ id: 'r5', doctor_id: '8aa9', rotation_type: 'EC', subtype: null, start_date: '2026-04-01', end_date: '2027-03-31' },
{ id: 'r6', doctor_id: '0362', rotation_type: 'OT', subtype: 'PSYCH', start_date: '2026-07-01', end_date: '2026-12-31' },
{ id: 'r7', doctor_id: 'd951', rotation_type: 'OT', subtype: 'LRCHC', start_date: '2026-09-01', end_date: '2026-09-30' },
{ id: 'r8', doctor_id: '85ce', rotation_type: 'EC', subtype: null, start_date: '2026-10-01', end_date: '2026-12-31' },
{ id: 'r9', doctor_id: '431a', rotation_type: 'EC', subtype: null, start_date: '2027-01-01', end_date: null },
{ id: 'r10', doctor_id: '85ce', rotation_type: 'EC', subtype: null, start_date: '2027-01-01', end_date: '2027-03-31' },
{ id: 'r11', doctor_id: '12a8', rotation_type: 'EC', subtype: null, start_date: '2027-01-01', end_date: '2027-03-31' },
]
const profiles = [
{ id: '12a8', name: 'N12a8', surname: 'S12a8', color_code: '#16A085', category: 'Registrar', is_active: true, scheduled_inactive_date: null, scheduled_active_date: null },
{ id: 'd951', name: 'Nd951', surname: 'Sd951', color_code: '#16A085', category: 'Intern', is_active: false, scheduled_inactive_date: '2026-12-31', scheduled_active_date: null },
{ id: '85ce', name: 'N85ce', surname: 'S85ce', color_code: '#16A085', category: 'Registrar', is_active: true, scheduled_inactive_date: '2026-12-31', scheduled_active_date: null },
{ id: '1643', name: 'N1643', surname: 'S1643', color_code: '#16A085', category: 'Intern', is_active: true, scheduled_inactive_date: '2027-01-01', scheduled_active_date: null },
{ id: '0565', name: 'N0565', surname: 'S0565', color_code: '#16A085', category: 'Registrar', is_active: false, scheduled_inactive_date: '2027-03-01', scheduled_active_date: '2026-12-01' },
{ id: '431a', name: 'N431a', surname: 'S431a', color_code: '#16A085', category: 'Intern', is_active: true, scheduled_inactive_date: '2027-01-01', scheduled_active_date: null },
{ id: '0362', name: 'N0362', surname: 'S0362', color_code: '#16A085', category: 'Intern', is_active: true, scheduled_inactive_date: '2027-01-01', scheduled_active_date: null },
{ id: '8aa9', name: 'N8aa9', surname: 'S8aa9', color_code: '#16A085', category: 'Intern', is_active: true, scheduled_inactive_date: null, scheduled_active_date: null },
{ id: 'f6df', name: 'Nf6df', surname: 'Sf6df', color_code: '#16A085', category: 'Intern', is_active: false, scheduled_inactive_date: null, scheduled_active_date: null },
]

const createInternRotation = vi.fn().mockResolvedValue(undefined)
const deleteInternRotation = vi.fn().mockResolvedValue(undefined)

vi.mock('../lib/supabase', () => ({
  supabase: {
    from: () => ({
      select: () => ({ in: () => Promise.resolve({ data: profiles, error: null }) }),
      update: () => ({ eq: () => Promise.resolve({ error: null }) }),
    }),
  },
}))
vi.mock('../lib/internRotations', async importOriginal => ({
  ...(await importOriginal()),
  fetchAllInternRotations: () => Promise.resolve(rotations),
  createInternRotation: (...a) => createInternRotation(...a),
  updateInternRotation: vi.fn().mockResolvedValue(undefined),
  deleteInternRotation: (...a) => deleteInternRotation(...a),
}))
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ profile: { id: 'admin-1' } }) }))
vi.mock('react-router-dom', () => ({ useSearchParams: () => [new URLSearchParams(), vi.fn()], useNavigate: () => vi.fn() }))

const { default: InternRotationsPlanner } = await import('./InternRotationsPlanner')


describe('InternRotationsPlanner with open-ended rotations', () => {
  it('renders every tab when a block ends in a rotation with no end date', async () => {
    vi.setSystemTime(new Date('2026-12-07T10:00:00Z'))
    const user = userEvent.setup()
    render(<InternRotationsPlanner />)
    await screen.findByText('Right now')
    expect(screen.getAllByText(/then EC · ongoing/).length).toBeGreaterThan(0)
    for (const name of ['Upcoming', 'Completed', 'Active']) {
      const b = screen.queryAllByRole('button', { name: new RegExp(name) })[0] || screen.queryAllByRole('tab', { name: new RegExp(name) })[0]
      if (b) await user.click(b)
    }
  })
})
