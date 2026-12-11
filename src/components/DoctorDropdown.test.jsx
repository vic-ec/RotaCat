import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import DoctorDropdown from './DoctorDropdown'

const PROFILES = [
  { id: 'p1', name: 'Ada', surname: 'Landers', category: 'MO', color_code: '#111111' },
  { id: 'p2', name: 'Bo', surname: 'Venter', category: 'Registrar', color_code: '#222222' },
]

function renderPicker(props = {}) {
  const onClose = vi.fn()
  const onSelect = vi.fn()
  render(
    <DoctorDropdown
      profiles={PROFILES}
      displayNames={new Map()}
      search=""
      onSearchChange={() => {}}
      onSelect={onSelect}
      onClose={onClose}
      date="2026-08-03"
      shiftCode="WD_22"
      {...props}
    />
  )
  return { onClose, onSelect }
}

describe('DoctorDropdown', () => {
  it('is a labelled dialog, so it can be found and scoped by role', () => {
    renderPicker()
    expect(screen.getByRole('dialog', { name: 'Assign doctor — WD_22 on Mon, 3 Aug 2026' })).toBeInTheDocument()
  })

  it('closes on the explicit × — the backdrop beside a max-w-xs card is a thin strip on a phone', async () => {
    const user = userEvent.setup()
    const { onClose } = renderPicker()

    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalled()
  })

  it('closes on Escape', async () => {
    const user = userEvent.setup()
    const { onClose } = renderPicker()

    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalled()
  })

  it('closing does not pick anybody', async () => {
    const user = userEvent.setup()
    const { onSelect } = renderPicker()

    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('still assigns when a doctor is picked', async () => {
    const user = userEvent.setup()
    const { onSelect, onClose } = renderPicker()

    await user.click(screen.getByRole('button', { name: /Landers/ }))
    expect(onSelect).toHaveBeenCalledWith('p1')
    expect(onClose).not.toHaveBeenCalled()  // the caller decides what happens next
  })

  it('offers Back and a named Cancel when opened from a menu, both leaving the picker without closing everything', async () => {
    const user = userEvent.setup()
    const onBack = vi.fn()
    const { onClose } = renderPicker({ onBack, cancelLabel: 'Cancel — keep Ada Landers' })
    await user.click(screen.getByRole('button', { name: 'Back' }))
    await user.click(screen.getByRole('button', { name: 'Cancel — keep Ada Landers' }))
    expect(onBack).toHaveBeenCalledTimes(2)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('lists doctors by first name and surname', () => {
    renderPicker()
    expect(screen.getByText('Ada Landers')).toBeInTheDocument()
    expect(screen.getByText('Bo Venter')).toBeInTheDocument()
  })
})

describe('DoctorDropdown — doctors on leave', () => {
  const ON_LEAVE = [{ profile: { id: 'p9', name: 'Karen', surname: 'Bottomley', category: 'MO', color_code: '#333333' }, leaveType: 'annual' }]

  it('lists them under "On leave", warns before adding, and adds them as a locum', async () => {
    const user = userEvent.setup()
    const onSelectCover = vi.fn()
    const { onSelect } = renderPicker({ onSelectCover, onLeaveProfiles: ON_LEAVE })
    expect(screen.getByText('On leave')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Karen Bottomley/ }))
    expect(onSelectCover).not.toHaveBeenCalled()
    expect(screen.getByTestId('on-leave-confirm')).toHaveTextContent('Karen Bottomley is on annual leave. Are you sure you want to add them to the roster?')
    await user.click(screen.getByRole('button', { name: 'Add to roster' }))
    expect(onSelectCover).toHaveBeenCalledWith({ kind: 'locum', id: 'p9', name: 'Karen Bottomley', surname: 'Bottomley' }, { confirmed: true })
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('Cancel on the warning returns to the list; no section without the roster\'s onSelectCover', async () => {
    const user = userEvent.setup()
    const first = renderPicker({ onSelectCover: vi.fn(), onLeaveProfiles: ON_LEAVE })
    await user.click(screen.getByRole('button', { name: /Karen Bottomley/ }))
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByTestId('on-leave-confirm')).not.toBeInTheDocument()
    expect(screen.getByText('On leave')).toBeInTheDocument()
    expect(first.onClose).not.toHaveBeenCalled()
  })
})
