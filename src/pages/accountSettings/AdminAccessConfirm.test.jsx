import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AdminAccessConfirm from './AdminAccessConfirm'

describe('AdminAccessConfirm', () => {
  it('asks before giving admin status, and only acts on the button pressed', async () => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    render(<AdminAccessConfirm name="Heinri Zaayman" granting onConfirm={onConfirm} onCancel={onCancel} />)
    expect(screen.getByText('Make Heinri Zaayman an admin?')).toBeInTheDocument()
    expect(screen.getByText(/They will be able to:/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onConfirm).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Yes, make admin' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('words the removal as a removal', () => {
    render(<AdminAccessConfirm name="George Xafis" granting={false} onConfirm={() => {}} onCancel={() => {}} />)
    expect(screen.getByText('Remove George Xafis as an admin?')).toBeInTheDocument()
    expect(screen.getByText(/They will no longer be able to:/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Yes, remove as admin' })).toBeInTheDocument()
  })
})
