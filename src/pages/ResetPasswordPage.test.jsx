import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

const auth = { current: null }
const updateUser = vi.fn()
const profileUpdate = vi.fn()
const profileEq = vi.fn()

vi.mock('../context/AuthContext', () => ({ useAuth: () => auth.current }))
vi.mock('../lib/supabase', () => ({
  supabase: {
    auth: { updateUser: (...args) => updateUser(...args) },
    from: () => ({ update: (values) => { profileUpdate(values); return { eq: (...args) => profileEq(...args) } } }),
  },
}))
vi.mock('../lib/useAuthMascot', () => ({ useAuthMascot: () => 'mascot.png' }))
vi.mock('../context/ThemeContext', () => ({ useTheme: () => ({ theme: 'light' }) }))

import ResetPasswordPage from './ResetPasswordPage'

const NEW_PASSWORD = 'Brand-new-pass-1!'

async function choosePassword() {
  const user = userEvent.setup()
  render(<MemoryRouter><ResetPasswordPage /></MemoryRouter>)
  await user.type(document.getElementById('password'), NEW_PASSWORD)
  await user.type(document.getElementById('confirm'), NEW_PASSWORD)
  await user.click(screen.getByRole('button', { name: 'Update password' }))
}

describe('ResetPasswordPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    updateUser.mockResolvedValue({ error: null })
    profileEq.mockResolvedValue({ error: null })
  })

  it('clears the forced password change for someone still on an admin-issued password', async () => {
    const refreshProfile = vi.fn()
    auth.current = { user: { id: 'u-1' }, profile: { id: 'u-1', must_change_password: true }, loading: false, refreshProfile }
    await choosePassword()

    await screen.findByText('Password updated')
    expect(updateUser).toHaveBeenCalledWith({ password: NEW_PASSWORD })
    expect(profileUpdate).toHaveBeenCalledWith({ must_change_password: false, temp_password_issued_at: null })
    expect(profileEq).toHaveBeenCalledWith('id', 'u-1')
    expect(refreshProfile).toHaveBeenCalled()
  })

  it('leaves the profile alone for an ordinary reset', async () => {
    auth.current = { user: { id: 'u-1' }, profile: { id: 'u-1', must_change_password: false }, loading: false }
    await choosePassword()
    await screen.findByText('Password updated')
    expect(profileUpdate).not.toHaveBeenCalled()
  })

  it('does not clear the flag when the password was refused', async () => {
    updateUser.mockResolvedValue({ error: { code: 'same_password', message: 'New password should be different from the old password.' } })
    auth.current = { user: { id: 'u-1' }, profile: { id: 'u-1', must_change_password: true }, loading: false }
    await choosePassword()
    expect(await screen.findByRole('alert')).toHaveTextContent(/different from your current one/)
    expect(profileUpdate).not.toHaveBeenCalled()
  })

  it('withdraws "Passwords do not match" as soon as a field is edited', async () => {
    const user = userEvent.setup()
    auth.current = { user: { id: 'u-1' }, profile: { id: 'u-1' }, loading: false }
    render(<MemoryRouter><ResetPasswordPage /></MemoryRouter>)
    await user.type(document.getElementById('password'), NEW_PASSWORD)
    await user.type(document.getElementById('confirm'), 'Something-else-1!')
    await user.click(screen.getByRole('button', { name: 'Update password' }))
    expect(screen.getAllByText('Passwords do not match.')).toHaveLength(2)

    await user.clear(document.getElementById('confirm'))
    await user.type(document.getElementById('confirm'), NEW_PASSWORD)
    expect(screen.queryByText('Passwords do not match.')).toBeNull()
    expect(screen.getByText('Passwords match.')).toBeInTheDocument()
  })
})
