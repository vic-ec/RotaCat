import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import OnCallSwitch from './OnCallSwitch'
import { resetOnCall } from '../lib/onCall'

let mockAuth
vi.mock('../context/AuthContext', () => ({ useAuth: () => mockAuth }))

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('../lib/supabase', () => ({ supabase: { rpc } }))

const ME = { id: 'me', name: 'Paul', surname: 'Xafis', category: 'Consultant' }
const holderRow = id => ({ profile_id: id, name: id === 'me' ? 'Paul' : 'Sebastian', surname: id === 'me' ? 'Xafis' : 'De Haan', since: '2026-11-30T05:30:00Z', source: 'roster' })

// on_call_now answers from `holder`, which a handover moves.
function mockCall(startHolder) {
  let holder = startHolder
  rpc.mockImplementation(async (fn, args) => {
    if (fn === 'on_call_now') return { data: holder ? [holderRow(holder)] : [], error: null }
    if (fn === 'on_call_candidates') {
      return { data: [
        { profile_id: 'me', name: 'Paul', surname: 'Xafis', on_leave: false },
        { profile_id: 'seb', name: 'Sebastian', surname: 'De Haan', on_leave: false },
        { profile_id: 'anna', name: 'Anna', surname: 'Smit', on_leave: true },
      ], error: null }
    }
    if (fn === 'hand_over_call') { holder = args.p_to; return { error: null } }
    return { data: null, error: null }
  })
}

describe('OnCallSwitch', () => {
  beforeEach(() => { rpc.mockReset(); resetOnCall(); mockAuth = { profile: ME } })

  it('is not shown to anyone who is not a consultant, admin or not', () => {
    mockCall('me')
    mockAuth = { profile: { id: 'mo', category: 'MO', is_admin: true } }
    render(<OnCallSwitch />)
    expect(screen.queryByRole('switch')).not.toBeInTheDocument()
    expect(rpc).not.toHaveBeenCalled()
  })

  it('on call: switching off asks who to hand over to, without those on leave or yourself', async () => {
    const user = userEvent.setup()
    mockCall('me')
    render(<OnCallSwitch />)
    const toggle = await screen.findByRole('switch', { name: 'On call' })
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    expect(toggle).toHaveTextContent('On call')

    await user.click(toggle)
    const dialog = await screen.findByRole('dialog', { name: 'You are going off duty' })
    const select = await within(dialog).findByLabelText('Who do you want to hand over to?')
    expect(within(select).getAllByRole('option').map(o => o.textContent)).toEqual(['Sebastian De Haan'])

    await user.click(within(dialog).getByRole('button', { name: 'Hand over' }))
    expect(rpc).toHaveBeenCalledWith('hand_over_call', { p_to: 'seb' })
    // The switch turns grey and stays on the page.
    expect(await screen.findByRole('switch', { name: 'On call' })).toHaveAttribute('aria-checked', 'false')
    expect(screen.getByRole('switch')).toHaveTextContent('Off call')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('off call: switching on takes the call after a confirmation', async () => {
    const user = userEvent.setup()
    mockCall('seb')
    render(<OnCallSwitch />)
    const toggle = await screen.findByRole('switch', { name: 'On call' })
    expect(toggle).toHaveAttribute('aria-checked', 'false')

    await user.click(toggle)
    const dialog = await screen.findByRole('dialog', { name: 'Go on call now?' })
    // Two buttons and nothing else to read.
    expect(within(dialog).getByRole('button', { name: 'Back' })).toBeInTheDocument()
    expect(dialog).not.toHaveTextContent('Sebastian')
    expect(rpc).not.toHaveBeenCalledWith('hand_over_call', expect.anything())

    await user.click(within(dialog).getByRole('button', { name: 'Yes, go on call' }))
    expect(rpc).toHaveBeenCalledWith('hand_over_call', { p_to: 'me' })
    expect(await screen.findByRole('switch', { name: 'On call' })).toHaveAttribute('aria-checked', 'true')
  })

  it('shows the database’s refusal and leaves the call where it was', async () => {
    const user = userEvent.setup()
    mockCall('seb')
    render(<OnCallSwitch />)
    await user.click(await screen.findByRole('switch'))
    rpc.mockImplementation(async fn => (fn === 'hand_over_call' ? { error: { message: 'Only consultants can hand over or take the call.' } } : { data: [holderRow('seb')], error: null }))
    await user.click(screen.getByRole('button', { name: 'Yes, go on call' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Only consultants can hand over or take the call.')
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'false')
  })
})
