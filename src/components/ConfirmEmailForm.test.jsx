import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

const resendSignupOtp = vi.fn()
const verifySignupOtp = vi.fn()
const turnstile = { onVerify: null, reset: vi.fn() }

vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ resendSignupOtp, verifySignupOtp }) }))
vi.mock('./TurnstileWidget', () => ({ TURNSTILE_ENABLED: true, default: () => null }))
vi.mock('./TurnstileSlot', async () => {
  const { forwardRef, useImperativeHandle } = await import('react')
  return {
    default: forwardRef(function Slot({ onVerify }, ref) {
      turnstile.onVerify = onVerify
      useImperativeHandle(ref, () => ({ reset: turnstile.reset }))
      return null
    }),
  }
})

import ConfirmEmailForm from './ConfirmEmailForm'

function renderForm(props) {
  return render(<MemoryRouter><ConfirmEmailForm email="lucy@example.com" {...props} /></MemoryRouter>)
}

describe('ConfirmEmailForm', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resendSignupOtp.mockResolvedValue({ error: null })
  })

  it('waits for a Turnstile token before sending the code on mount, and sends it with the token', async () => {
    renderForm({ sendOnMount: true })
    expect(resendSignupOtp).not.toHaveBeenCalled()
    expect(screen.getByText(/Sending a 6-digit code to/)).toBeInTheDocument()

    act(() => turnstile.onVerify('token-1'))
    await waitFor(() => expect(resendSignupOtp).toHaveBeenCalledWith('lucy@example.com', 'token-1'))
    await waitFor(() => expect(screen.getByText(/We sent a 6-digit code to/)).toBeInTheDocument())
    expect(turnstile.reset).toHaveBeenCalled()
  })

  it('resends with a fresh token each time, and not without one', async () => {
    const user = userEvent.setup()
    renderForm()
    const resend = screen.getByRole('button', { name: /Resend/ })
    expect(resend).toBeDisabled()

    act(() => turnstile.onVerify('token-2'))
    await user.click(resend)
    expect(resendSignupOtp).toHaveBeenCalledWith('lucy@example.com', 'token-2')
    await waitFor(() => expect(screen.getByRole('button', { name: /Code resent/ })).toBeDisabled())
  })

  it('says so when the code could not be sent', async () => {
    resendSignupOtp.mockResolvedValue({ error: { message: 'Email rate limit exceeded' } })
    renderForm({ sendOnMount: true })
    act(() => turnstile.onVerify('token-3'))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Email rate limit exceeded'))
    expect(screen.getByText(/We have not yet sent a code to/)).toBeInTheDocument()
  })
})
