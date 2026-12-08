import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import LoginPage from './LoginPage'
import { supabase } from '../lib/supabase'

const { signIn, desktop } = vi.hoisted(() => ({
  signIn: vi.fn(),
  desktop: { current: true },
}))

const resendSignupOtp = vi.fn().mockResolvedValue({ error: null })
const verifySignupOtp = vi.fn().mockResolvedValue({ error: null })
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ signIn, resendSignupOtp, verifySignupOtp }) }))
vi.mock('../lib/supabase', () => ({ supabase: { auth: { resetPasswordForEmail: vi.fn(), verifyOtp: vi.fn() } } }))
vi.mock('../lib/useIsDesktop', () => ({ useIsDesktop: () => desktop.current }))
vi.mock('../lib/useAuthMascot', () => ({ useAuthMascot: () => 'mascot.png' }))
vi.mock('../context/ThemeContext', () => ({ useTheme: () => ({ theme: 'light' }) }))

function renderPage(entry = '/login') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/" element={<p>Dashboard</p>} />
        <Route path="/reset-password" element={<p>Choose a new password</p>} />
      </Routes>
    </MemoryRouter>
  )
}

// Both landings (phone sheet and tablet/desktop shell) are in the DOM at
// once and CSS decides which shows, so queries scope to the one in play.
const inlineForm = () => document.querySelector('form:has(#email)')
const signInDialog = () => document.querySelector('[aria-labelledby="signin-title"]')
const forgotDialog = () => document.querySelector('[aria-labelledby="forgot-title"]')

describe('LoginPage — desktop (lg and up)', () => {
  beforeEach(() => {
    desktop.current = true
    signIn.mockReset()
  })

  it('mounts the sign-in form inline and never the sign-in modal', () => {
    renderPage()
    expect(inlineForm()).not.toBeNull()
    expect(signInDialog()).toBeNull()
    // The spec's local ids, each exactly once.
    expect(document.querySelectorAll('#email')).toHaveLength(1)
    expect(document.querySelectorAll('#password')).toHaveLength(1)
  })

  it('orders the controls Email → Password → Show → Forgot → Sign in → Create an account', () => {
    renderPage()
    const focusable = [...inlineForm().querySelectorAll('input, button, a')]
    expect(focusable.map(el => el.id || el.getAttribute('aria-label') || el.textContent.trim())).toEqual([
      'email', 'password', 'Show password', 'Forgot password?', 'Sign in', 'Create an account', 'Enter it',
    ])
  })

  it('the confirmation email\'s link opens the code window for that address', async () => {
    resendSignupOtp.mockClear()
    renderPage('/login?code=1&email=new%40example.com')
    expect(await screen.findByLabelText('Confirmation code')).toBeInTheDocument()
    expect(screen.getByText('new@example.com')).toBeInTheDocument()
    expect(resendSignupOtp).not.toHaveBeenCalled()
  })

  it('"Have a confirmation code?" asks for the email, then the code, without sending a new one', async () => {
    const user = userEvent.setup()
    resendSignupOtp.mockClear()
    renderPage()
    await user.click(within(inlineForm()).getByRole('button', { name: 'Enter it' }))
    await user.type(document.querySelector('#have-code-email'), 'new@example.com')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    await user.type(screen.getByLabelText('Confirmation code'), '123456')
    await user.click(screen.getByRole('button', { name: 'Confirm email' }))
    await waitFor(() => expect(verifySignupOtp).toHaveBeenCalledWith('new@example.com', '123456'))
    expect(resendSignupOtp).not.toHaveBeenCalled()
    expect(await screen.findByText('Dashboard')).toBeInTheDocument()
  })

  it('the confirmation-code email box is not marked wrong until an address is wrong', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(within(inlineForm()).getByRole('button', { name: 'Enter it' }))
    const box = document.querySelector('#have-code-email')
    // Empty and left: no error.
    await user.click(box)
    await user.tab()
    expect(box).not.toHaveAttribute('aria-invalid')
    expect(screen.queryByText('Enter a valid email address.')).not.toBeInTheDocument()
    // A wrong address, once left: error.
    await user.type(box, 'nope')
    await user.tab()
    expect(box).toHaveAttribute('aria-invalid', 'true')
    // Continue with nothing typed: error.
    await user.clear(box)
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(screen.getByText('Enter a valid email address.')).toBeInTheDocument()
  })

  it('gives the eye toggle its pressed state and the field it controls', async () => {
    const user = userEvent.setup()
    renderPage()
    const toggle = screen.getByRole('button', { name: 'Show password' })
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    expect(toggle).toHaveAttribute('aria-controls', 'password')
    await user.click(toggle)
    expect(screen.getByRole('button', { name: 'Hide password' })).toHaveAttribute('aria-pressed', 'true')
    expect(document.getElementById('password')).toHaveAttribute('type', 'text')
  })

  it('keeps the Caps Lock notice up across fields until Caps Lock is off', async () => {
    const user = userEvent.setup()
    renderPage()
    const password = document.getElementById('password')
    const email = document.getElementById('email')
    const capsOn = (el) => el.dispatchEvent(new KeyboardEvent('keyup', { key: 'A', modifierCapsLock: true, bubbles: true }))
    const capsOff = (el) => el.dispatchEvent(new KeyboardEvent('keyup', { key: 'A', modifierCapsLock: false, bubbles: true }))

    password.focus()
    capsOn(password)
    expect(await screen.findByText('Caps Lock is on')).toBeInTheDocument()

    // Moving to the email field does not dismiss it.
    await user.click(email)
    expect(screen.getByText('Caps Lock is on')).toBeInTheDocument()

    // A key event anywhere with Caps Lock off does.
    capsOff(email)
    await waitFor(() => expect(screen.queryByText('Caps Lock is on')).toBeNull())
  })

  it('describes an invalid email with its own error message', async () => {
    const user = userEvent.setup()
    renderPage()
    const email = document.getElementById('email')
    await user.type(email, 'paul@exampl')
    await user.tab()
    expect(email).toHaveAttribute('aria-invalid', 'true')
    expect(email).toHaveAttribute('aria-describedby', 'email-error')
    expect(document.getElementById('email-error')).toHaveTextContent('Enter a valid email address.')
  })

  it('on wrong credentials: announces the banner, flags both fields and puts focus in the password', async () => {
    const user = userEvent.setup()
    signIn.mockResolvedValue({ error: { message: 'Invalid login credentials' } })
    renderPage()
    const alert = document.querySelector('[role="alert"]')
    expect(alert).toBeEmptyDOMElement()
    expect(alert).toHaveAttribute('aria-live', 'assertive')

    await user.type(document.getElementById('email'), 'paul@example.com')
    await user.type(document.getElementById('password'), 'wrongpass')
    await user.click(within(inlineForm()).getByRole('button', { name: 'Sign in' }))

    await waitFor(() => expect(alert).toHaveTextContent('Incorrect email or password.'))
    expect(document.getElementById('email')).toHaveAttribute('aria-invalid', 'true')
    expect(document.getElementById('password')).toHaveAttribute('aria-invalid', 'true')
    expect(document.activeElement).toBe(document.getElementById('password'))
    expect(signIn).toHaveBeenCalledWith('paul@example.com', 'wrongpass', '')

    // Editing either field withdraws the red outlines.
    await user.type(document.getElementById('password'), 'x')
    expect(document.getElementById('email')).toHaveAttribute('aria-invalid', 'false')

    // Dismiss empties the banner and hands focus back to the password.
    await user.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(alert).toBeEmptyDOMElement()
    expect(document.activeElement).toBe(document.getElementById('password'))
  })

  it('on an unconfirmed email: offers "Enter code", which opens the confirm-email dialog for that address', async () => {
    const user = userEvent.setup()
    signIn.mockResolvedValue({ error: { message: 'Email not confirmed' } })
    renderPage()

    await user.type(document.getElementById('email'), 'lucy@example.com')
    await user.type(document.getElementById('password'), 'secret-pass-1!')
    await user.click(within(inlineForm()).getByRole('button', { name: 'Sign in' }))

    const alert = document.querySelector('[role="alert"]')
    await waitFor(() => expect(alert).toHaveTextContent('Email not confirmed.'))
    await user.click(within(alert).getByRole('button', { name: 'Enter code' }))

    const dialog = document.querySelector('[aria-labelledby="confirm-email-title"]')
    expect(dialog).toHaveAttribute('role', 'dialog')
    expect(within(dialog).getByText('lucy@example.com')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Confirmation code')).toBeInTheDocument()
  })

  it('marks the form busy and keeps the submit button in the tab order while signing in', async () => {
    const user = userEvent.setup()
    let release
    signIn.mockReturnValue(new Promise(resolve => { release = resolve }))
    renderPage()
    await user.type(document.getElementById('email'), 'paul@example.com')
    await user.type(document.getElementById('password'), 'secret')
    await user.click(within(inlineForm()).getByRole('button', { name: 'Sign in' }))

    const button = within(inlineForm()).getByRole('button', { name: /Signing in…/ })
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(button).not.toBeDisabled()
    expect(inlineForm()).toHaveAttribute('aria-busy', 'true')

    release({ error: null })
    await screen.findByText('Dashboard')
  })

  it('keeps the closed Forgot-password dialog inert, and makes the page inert while it is open', async () => {
    const user = userEvent.setup()
    renderPage()
    const forgotWrapper = forgotDialog().parentElement
    expect(forgotWrapper).toHaveAttribute('inert')
    expect(forgotDialog()).toHaveAttribute('role', 'dialog')
    expect(forgotDialog()).toHaveAttribute('aria-modal', 'true')

    await user.click(within(inlineForm()).getByRole('button', { name: 'Forgot password?' }))
    expect(forgotWrapper).not.toHaveAttribute('inert')
    expect(inlineForm().closest('[inert]')).not.toBeNull()
    expect(screen.getByRole('heading', { name: 'Reset your password' }).id).toBe('forgot-title')

    await user.keyboard('{Escape}')
    expect(forgotWrapper).toHaveAttribute('inert')
    expect(inlineForm().closest('[inert]')).toBeNull()
  })

  it('on an expired temporary password: offers "Reset it", which opens Forgot password', async () => {
    const user = userEvent.setup()
    signIn.mockResolvedValue({ error: { code: 'temp_password_expired', message: 'expired' } })
    renderPage()

    await user.type(document.getElementById('email'), 'lucy@example.com')
    await user.type(document.getElementById('password'), 'secret-pass-1!')
    await user.click(within(inlineForm()).getByRole('button', { name: 'Sign in' }))

    const alert = document.querySelector('[role="alert"]')
    await waitFor(() => expect(alert).toHaveTextContent('Your temporary password has expired.'))
    await user.click(within(alert).getByRole('button', { name: 'Reset it' }))
    expect(forgotDialog().parentElement).not.toHaveAttribute('inert')
  })

  it('resets a password by emailed code: wrong code explained, right code goes on to choose a new password', async () => {
    const user = userEvent.setup()
    supabase.auth.resetPasswordForEmail.mockResolvedValue({ error: null })
    supabase.auth.verifyOtp
      .mockResolvedValueOnce({ error: { code: 'otp_expired', message: 'Token has expired or is invalid' } })
      .mockResolvedValueOnce({ error: null })
    renderPage()

    await user.click(within(inlineForm()).getByRole('button', { name: 'Forgot password?' }))
    const dialog = forgotDialog()
    await user.type(within(dialog).getByLabelText('Email'), ' lucy@example.com')
    await user.click(within(dialog).getByRole('button', { name: 'Send code' }))

    expect(supabase.auth.resetPasswordForEmail).toHaveBeenCalledWith('lucy@example.com', expect.any(Object))
    const code = await within(dialog).findByLabelText('Reset code')
    // One email a minute: the resend link counts it down.
    expect(within(dialog).getByRole('button', { name: /Send another in \d+s/ })).toBeDisabled()

    await user.type(code, '111111')
    await user.click(within(dialog).getByRole('button', { name: 'Continue' }))
    await waitFor(() => expect(within(dialog).getByRole('alert')).toHaveTextContent(/newest email/))
    expect(supabase.auth.verifyOtp).toHaveBeenLastCalledWith({ email: 'lucy@example.com', token: '111111', type: 'recovery' })

    await user.clear(code)
    await user.type(code, '482913')
    await user.click(within(dialog).getByRole('button', { name: 'Continue' }))
    await screen.findByText('Choose a new password')
  })
})

describe('LoginPage — below lg', () => {
  beforeEach(() => {
    desktop.current = false
    signIn.mockReset()
  })

  it('keeps the form inside a dialog that is inert until the Welcome button opens it', async () => {
    const user = userEvent.setup()
    renderPage()
    expect(document.querySelectorAll('#email')).toHaveLength(1)
    const dialog = signInDialog()
    expect(dialog).toHaveAttribute('role', 'dialog')
    expect(dialog.parentElement).toHaveAttribute('inert')
    expect(screen.getByRole('heading', { name: 'Sign in to your account', hidden: true }).id).toBe('signin-title')

    // Two landings, one per layout, each with a "Sign in" opener.
    const openers = screen.getAllByRole('button', { name: 'Sign in' }).filter(b => b.type === 'button')
    await user.click(openers[0])
    expect(dialog.parentElement).not.toHaveAttribute('inert')
    expect(openers[0].closest('[inert]')).not.toBeNull()
    expect(document.activeElement).toBe(document.getElementById('email'))

    await user.keyboard('{Escape}')
    expect(dialog.parentElement).toHaveAttribute('inert')
    expect(document.activeElement).toBe(openers[0])
  })

  it('uses real headings for the Welcome landings', () => {
    renderPage()
    expect(screen.getAllByRole('heading', { name: 'Welcome' }).length).toBeGreaterThanOrEqual(1)
  })
})
