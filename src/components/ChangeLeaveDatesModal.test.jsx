import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'admin-1' } }) }))
const { state } = vi.hoisted(() => ({ state: { request: null, shifts: [], change: null, after: null } }))
vi.mock('../lib/rosterEdits', () => ({
  fetchLeaveShifts: () => Promise.resolve(state.shifts),
  afterLeaveCancelled: (...a) => state.after(...a),
  newBatchId: () => 'batch-1',
}))
vi.mock('../lib/leaveDateChange', async importOriginal => {
  const real = await importOriginal()
  return {
    ...real,
    fetchLeaveRequest: () => Promise.resolve(state.request),
    fetchHolidaySet: () => Promise.resolve(new Set()),
    changeLeaveDates: (...a) => state.change(...a),
  }
})
vi.mock('../lib/supabase', () => ({ supabase: {} }))

import ChangeLeaveDatesModal from './ChangeLeaveDatesModal'

const REQUEST = {
  id: 'lr-1', profile_id: 'doc-1', leave_type: 'annual', status: 'approved', annual_leave_days: 5,
  date_from: '2999-12-12', date_to: '2999-12-18', profiles: { name: 'Karen', surname: 'Bottomley' },
}
const shift = (date, cover = null) => ({ entry: { id: `e-${date}`, date }, shiftCode: 'WD_08', rosterMonthId: 'rm-1', cover, blocker: null })

function open(props = {}) {
  const onChanged = vi.fn()
  const onClose = vi.fn()
  render(<ChangeLeaveDatesModal request={{ id: 'lr-1' }} onChanged={onChanged} onClose={onClose} {...props} />)
  return { onChanged, onClose }
}

beforeEach(() => {
  state.request = { ...REQUEST }
  state.shifts = []
  state.change = vi.fn().mockResolvedValue([])
  state.after = vi.fn().mockResolvedValue({})
})

describe('ChangeLeaveDatesModal', () => {
  it('End early with no shifts: one screen, recalculated days, Save sends the kept period', async () => {
    const user = userEvent.setup()
    const { onChanged } = open()
    await screen.findByText(/Karen Bottomley/)
    expect(screen.getByRole('dialog', { name: 'Change leave dates' })).toBeInTheDocument()
    const save = screen.getByRole('button', { name: 'Save' })
    expect(save).toBeDisabled()
    await user.selectOptions(screen.getByLabelText('Last day of leave'), '2999-12-15')
    const summary = within(screen.getByTestId('change-leave-summary'))
    expect(summary.getByText('New leave dates')).toBeInTheDocument()
    expect(summary.getByText('Recalculated leave days').nextSibling).toHaveTextContent(/^5 to \d+$/)
    expect(summary.getByText('Returned to annual leave balance')).toBeInTheDocument()
    expect(screen.getByText('Keep as leave')).toBeInTheDocument()
    expect(screen.getByText('Removed leave')).toBeInTheDocument()
    expect(screen.getByTestId('change-leave-strip').querySelectorAll('[data-removed]')).toHaveLength(3)
    await user.type(screen.getByLabelText('Reason (required)'), 'Returned early')
    await user.click(save)
    expect(state.change).toHaveBeenCalledWith('lr-1', [expect.objectContaining({ from: '2999-12-12', to: '2999-12-15' })], 'Returned early')
    expect(onChanged).toHaveBeenCalled()
  })

  it('a leave-days figure is Auto until edited, and can be reset', async () => {
    const user = userEvent.setup()
    open()
    await screen.findByText(/Karen Bottomley/)
    await user.selectOptions(screen.getByLabelText('Last day of leave'), '2999-12-15')
    expect(screen.getByText('Auto')).toBeInTheDocument()
    const field = screen.getByRole('spinbutton')
    await user.clear(field)
    await user.type(field, '1')
    expect(screen.getByRole('button', { name: /Edited · reset/ })).toBeInTheDocument()
    expect(within(screen.getByTestId('change-leave-summary')).getByText('5 to 1')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Edited · reset/ }))
    expect(screen.getByText('Auto')).toBeInTheDocument()
  })

  it('with shifts on the removed days: two steps, Back keeps the choices, and nothing saves until Save', async () => {
    const user = userEvent.setup()
    state.shifts = [shift('2999-12-16'), shift('2999-12-18', 'Mehl (locum)'), shift('2999-12-13')]
    const { onChanged, onClose } = open()
    await screen.findByText(/Karen Bottomley/)
    await user.selectOptions(screen.getByLabelText('Last day of leave'), '2999-12-15')
    await user.type(screen.getByLabelText('Reason (required)'), 'Returned early')
    expect(screen.getByRole('dialog', { name: 'Step 1 of 2: Change leave dates' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByRole('dialog', { name: /^Step 2 of 2: Karen/ })).toBeInTheDocument()
    expect(state.change).not.toHaveBeenCalled()
    // Only the shifts on removed days; no cover → put back, cover → keep.
    const rows = within(screen.getByTestId('change-leave-shifts')).getAllByRole('combobox')
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveValue('undo')
    expect(rows[1]).toHaveValue('keep')
    await user.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByLabelText('Last day of leave')).toHaveValue('2999-12-15')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(state.change).toHaveBeenCalledTimes(1)
    expect(state.after).toHaveBeenCalledTimes(2)
    expect(state.after.mock.calls.map(c => c[0].undoShift)).toEqual([true, false])
    expect(onChanged).toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('closing on step 2 saves nothing', async () => {
    const user = userEvent.setup()
    state.shifts = [shift('2999-12-16')]
    const { onClose } = open()
    await screen.findByText(/Karen Bottomley/)
    await user.selectOptions(screen.getByLabelText('Last day of leave'), '2999-12-15')
    await user.type(screen.getByLabelText('Reason (required)'), 'Returned early')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    // Two buttons only on step 2: Save, and Back to step 1.
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalled()
    expect(state.change).not.toHaveBeenCalled()
    expect(state.after).not.toHaveBeenCalled()
  })

  it('removing days in the past warns first', async () => {
    const user = userEvent.setup()
    state.request = { ...REQUEST, date_from: '2020-01-06', date_to: '2020-01-10' }
    open()
    await screen.findByText(/Karen Bottomley/)
    await user.selectOptions(screen.getByLabelText('Last day of leave'), '2020-01-08')
    await user.type(screen.getByLabelText('Reason (required)'), 'Captured wrongly')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.getByTestId('historical-leave-warning')).toHaveTextContent('Warning: you are adjusting historical leave dates')
    expect(state.change).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(state.change).toHaveBeenCalledTimes(1)
  })

  it('other leave types show the new dates only, no balance rows', async () => {
    const user = userEvent.setup()
    state.request = { ...REQUEST, leave_type: 'study', annual_leave_days: null }
    open()
    await screen.findByText(/Karen Bottomley/)
    await user.selectOptions(screen.getByLabelText('Last day of leave'), '2999-12-15')
    expect(screen.getByText('New leave dates')).toBeInTheDocument()
    expect(screen.queryByText('Recalculated leave days')).not.toBeInTheDocument()
    expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument()
  })
})
