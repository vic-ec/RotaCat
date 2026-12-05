import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import CreateRosterModal from './CreateRosterModal'

function open() {
  const h = { onClose: vi.fn(), onGenerate: vi.fn(), onBuild: vi.fn() }
  render(<CreateRosterModal {...h} />)
  return h
}

describe('CreateRosterModal', () => {
  it('asks which roster, with Generate chosen, and Continue runs it', async () => {
    const user = userEvent.setup()
    const h = open()
    expect(screen.getByText('Which roster do you want to create?')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Generate one for me' })).toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(h.onGenerate).toHaveBeenCalledTimes(1)
    expect(h.onBuild).not.toHaveBeenCalled()
  })

  it('Build my own, then Continue', async () => {
    const user = userEvent.setup()
    const h = open()
    await user.click(screen.getByRole('radio', { name: 'Build my own' }))
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(h.onBuild).toHaveBeenCalledTimes(1)
    expect(h.onGenerate).not.toHaveBeenCalled()
  })

  it('closes on Cancel, and on the close button', async () => {
    const user = userEvent.setup()
    const h = open()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(h.onClose).toHaveBeenCalledTimes(2)
  })

  it('what each option does is behind its (?), which does not pick it', async () => {
    const user = userEvent.setup()
    open()
    expect(screen.queryByText('A blank roster will be created')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'About Build my own' }))
    expect(screen.getByText('A blank roster will be created')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Generate one for me' })).toBeChecked()
  })
})
