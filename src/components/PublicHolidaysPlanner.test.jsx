import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PublicHolidaysPlanner from './PublicHolidaysPlanner'
import { standardSouthAfricanHolidays } from '../lib/publicHolidays'

let mockAuth = { isAdmin: true }
vi.mock('../context/AuthContext', () => ({ useAuth: () => mockAuth }))

const fetchPublicHolidaysForYear = vi.fn()
const addPublicHolidays = vi.fn()
const updatePublicHoliday = vi.fn()
const deletePublicHoliday = vi.fn()
vi.mock('../lib/publicHolidaysData', () => ({
  fetchPublicHolidaysForYear: (...a) => fetchPublicHolidaysForYear(...a),
  addPublicHolidays: (...a) => addPublicHolidays(...a),
  updatePublicHoliday: (...a) => updatePublicHoliday(...a),
  deletePublicHoliday: (...a) => deletePublicHoliday(...a),
}))

const full2026 = () => standardSouthAfricanHolidays(2026).map((h, i) => ({ id: `h${i}`, ...h }))

describe('PublicHolidaysPlanner', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 10, 29, 9, 0, 0))
    mockAuth = { isAdmin: true }
    fetchPublicHolidaysForYear.mockReset().mockImplementation(async year => (year === 2026 ? full2026() : []))
    addPublicHolidays.mockReset().mockResolvedValue(undefined)
    updatePublicHoliday.mockReset().mockResolvedValue(undefined)
    deletePublicHoliday.mockReset().mockResolvedValue(undefined)
  })

  it('lists the current year, with nothing flagged as missing when it is complete', async () => {
    render(<PublicHolidaysPlanner />)
    const list = await screen.findByRole('list', { name: 'Public holidays 2026' })
    expect(within(list).getByText('Good Friday')).toBeInTheDocument()
    expect(within(list).getByText('Friday, 3 Apr 2026')).toBeInTheDocument()
    expect(screen.queryByTestId('missing-standard')).not.toBeInTheDocument()
  })

  it('an empty year offers the standard holidays, and adds them in one go', async () => {
    const user = userEvent.setup()
    render(<PublicHolidaysPlanner />)
    await screen.findByRole('list', { name: 'Public holidays 2026' })
    await user.click(screen.getByRole('button', { name: 'Next year' }))
    expect(await screen.findByTestId('missing-standard')).toHaveTextContent('No public holidays are on record for 2027.')
    await user.click(screen.getByRole('button', { name: 'Add all 14' }))
    await waitFor(() => expect(addPublicHolidays).toHaveBeenCalledWith(standardSouthAfricanHolidays(2027)))
  })

  it('an admin adds a one-off holiday by hand', async () => {
    const user = userEvent.setup()
    render(<PublicHolidaysPlanner />)
    await screen.findByRole('list', { name: 'Public holidays 2026' })
    await user.click(screen.getByRole('button', { name: 'Add holiday' }))
    await user.type(screen.getByLabelText('Date'), '2026-11-04')
    await user.type(screen.getByLabelText('Name'), 'Voting Day')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(addPublicHolidays).toHaveBeenCalledWith([{ date: '2026-11-04', name: 'Voting Day' }]))
  })

  it('removing a holiday asks first', async () => {
    const user = userEvent.setup()
    render(<PublicHolidaysPlanner />)
    await screen.findByRole('list', { name: 'Public holidays 2026' })
    await user.click(screen.getByRole('button', { name: 'Remove Youth Day' }))
    expect(deletePublicHoliday).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(deletePublicHoliday).toHaveBeenCalledTimes(1))
  })

  it('a doctor sees the list but nothing to change it with', async () => {
    mockAuth = { isAdmin: false }
    render(<PublicHolidaysPlanner />)
    await screen.findByRole('list', { name: 'Public holidays 2026' })
    expect(screen.queryByRole('button', { name: 'Add holiday' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Remove Youth Day' })).not.toBeInTheDocument()
  })
})
