import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import { PlannerLeaveRow } from './PlannerLeaveLink'
import { usePlannerLeaveLink } from '../lib/usePlannerLeaveLink'

let mockAuth = { isAdmin: true }
vi.mock('../context/AuthContext', () => ({ useAuth: () => mockAuth }))

const inIds = vi.fn()
vi.mock('../lib/supabase', () => ({
  supabase: { from: () => ({ select: () => ({ in: inIds }) }) },
}))
vi.mock('./LeaveBlockDetail', () => ({ default: ({ request }) => <p>Detail for {request.id}</p> }))

function Probe() {
  const location = useLocation()
  return <p data-testid="probe">{location.pathname}{location.search}</p>
}

function List({ entries }) {
  const link = usePlannerLeaveLink({ entries, heading: 'Sat, 1 Aug 2026' })
  return (
    <>
      <ul>
        {entries.map(e => (
          <PlannerLeaveRow key={e.id} entry={e} link={link} label={`${e.name}. Open leave details`} className="flex">
            <span>{e.name}</span>
          </PlannerLeaveRow>
        ))}
      </ul>
      {link.modal}
    </>
  )
}

function renderList(entries) {
  return render(
    <MemoryRouter initialEntries={['/leave?tab=planners&sub=special']}>
      <Routes>
        <Route path="/leave" element={<><List entries={entries} /><Probe /></>} />
      </Routes>
    </MemoryRouter>
  )
}

describe('planner leave rows', () => {
  beforeEach(() => { mockAuth = { isAdmin: true }; inIds.mockReset() })

  it('an approved row opens Leave details in place', async () => {
    inIds.mockResolvedValue({ data: [{ id: 'lr-1', status: 'approved', profiles: { name: 'Megan', surname: 'Landes', category: 'MO' } }] })
    const user = userEvent.setup()
    renderList([{ id: 'lr-1', name: 'Landes', status: 'approved' }])
    await user.click(screen.getByRole('button', { name: 'Landes. Open leave details' }))
    const dialog = await screen.findByRole('dialog', { name: 'Leave details' })
    expect(dialog).toHaveTextContent('Detail for lr-1')
    expect(dialog).toHaveTextContent('Sat, 1 Aug 2026')
    expect(dialog).toHaveTextContent('1/1')
  })

  it("the name stepper walks the day's requests and loops round", async () => {
    const p = (name, surname) => ({ name, surname, category: 'MO' })
    inIds.mockResolvedValue({ data: [
      { id: 'b', status: 'approved', profiles: p('Nadine', 'Venter') },
      { id: 'a', status: 'approved', profiles: p('Megan', 'Landes') },
      { id: 'c', status: 'approved', profiles: p('Sipho', 'Jantjies') },
    ] })
    const user = userEvent.setup()
    renderList([{ id: 'a', name: 'Landes', status: 'approved' }, { id: 'b', name: 'Venter', status: 'approved' }, { id: 'c', name: 'Jantjies', status: 'approved' }])
    await user.click(screen.getByRole('button', { name: 'Landes. Open leave details' }))
    const dialog = await screen.findByRole('dialog', { name: 'Leave details' })
    expect(dialog).toHaveTextContent('1/3')
    expect(dialog).toHaveTextContent('Megan Landes')
    await user.click(screen.getByRole('button', { name: 'Previous request' }))
    expect(dialog).toHaveTextContent('3/3')
    expect(dialog).toHaveTextContent('Detail for c')
    await user.click(screen.getByRole('button', { name: 'Next request' }))
    expect(dialog).toHaveTextContent('Detail for a')
    expect(screen.getByRole('button', { name: 'Previous request' })).toBeEnabled()
  })

  it('a pending row opens Requests with it open, offering the way back to this planner', async () => {
    const user = userEvent.setup()
    renderList([{ id: 'lr-2', name: 'Baron-Urry', status: 'pending' }])
    await user.click(screen.getByRole('button', { name: 'Baron-Urry. Open leave details' }))
    expect(screen.getByTestId('probe')).toHaveTextContent('/leave?tab=requests&request=lr-2&from=special')
  })

  it('is a plain row for a non-admin', () => {
    mockAuth = { isAdmin: false }
    renderList([{ id: 'lr-1', name: 'Landes', status: 'approved' }])
    expect(screen.getByText('Landes')).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})
