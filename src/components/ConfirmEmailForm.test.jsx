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
import { noteCodeSent } from '../lib/signupCode'

function renderForm(props) {
  return render(<MemoryRouter><ConfirmEmailForm email="lucy@example.com" {...props} /></MemoryRouter>)
}

describe('ConfirmEmailForm', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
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

  it('does not send another code on opening when one went out a few minutes ago', async () => {
    noteCodeSent('lucy@example.com', Date.now() - 3 * 60_000)
    renderForm({ sendOnMount: true })
    act(() => turnstile.onVerify('token-1'))
    expect(screen.getByText(/We sent a 6-digit code to/)).toBeInTheDocument()
    await new Promise(r => setTimeout(r, 20))
    expect(resendSignupOtp).not.toHaveBeenCalled()
  })

  it('right after registering, makes Resend wait out the minute', () => {
    renderForm()
    act(() => turnstile.onVerify('token-2'))
    expect(screen.getByRole('button', { name: /Send another in \d+s/ })).toBeDisabled()
    expect(resendSignupOtp).not.toHaveBeenCalled()
  })

  it('resends with a fresh token once the minute is up, then counts down again', async () => {
    const user = userEvent.setup()
    noteCodeSent('lucy@example.com', Date.now() - 2 * 60_000)
    renderForm()
    const resend = screen.getByRole('button', { name: /Send a new one/ })
    expect(resend).toBeDisabled()

    act(() => turnstile.onVerify('token-2'))
    await user.click(resend)
    expect(resendSignupOtp).toHaveBeenCalledWith('lucy@example.com', 'token-2')
    await waitFor(() => expect(screen.getByRole('button', { name: /New code sent\. Send another in \d+s/ })).toBeDisabled())
  })

  it('explains a wrong or expired code in plain words', async () => {
    const user = userEvent.setup()
    verifySignupOtp.mockResolvedValue({ error: { code: 'otp_expired', message: 'Token has expired or is invalid' } })
    renderForm()
    await user.type(screen.getByLabelText('Confirmation code'), '123456')
    await user.click(screen.getByRole('button', { name: 'Confirm email' }))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/newest email/))
  })

  it('says so when the code could not be sent', async () => {
    resendSignupOtp.mockResolvedValue({ error: { code: 'over_email_send_rate_limit', message: 'email rate limit exceeded' } })
    renderForm({ sendOnMount: true })
    act(() => turnstile.onVerify('token-3'))
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/wait a few minutes/))
    expect(screen.getByText(/We have not yet sent a code to/)).toBeInTheDocument()
  })

  it('offers "Change it" for a wrong address only where the caller can act on it', async () => {
    const user = userEvent.setup()
    const onChangeEmail = vi.fn()
    const { unmount } = renderForm()
    expect(screen.queryByRole('button', { name: 'Change it' })).toBeNull()
    unmount()

    renderForm({ onChangeEmail })
    await user.click(screen.getByRole('button', { name: 'Change it' }))
    expect(onChangeEmail).toHaveBeenCalled()
  })
})
