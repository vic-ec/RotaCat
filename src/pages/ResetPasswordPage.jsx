import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { PASSWORD_HINT_SHORT, passwordProblem } from '../lib/passwordPolicy'
import { supabase } from '../lib/supabase'
import { authErrorMessage } from '../lib/authErrors'
import AuthHero from '../components/AuthHero'
import AuthFooter from '../components/AuthFooter'
import CapsLockNotice from '../components/CapsLockNotice'
import PasswordRevealToggle from '../components/PasswordRevealToggle'
import { useCapsLockWarning } from '../lib/useCapsLockWarning'
import { authFieldClass, authButtonClass, AUTH_LABEL_LG, AUTH_BUTTON_OUTLINE, AUTH_PANEL, AUTH_ERROR, AUTH_HINT, AUTH_FIELD_ERROR } from '../lib/authStyles'


export default function ResetPasswordPage() {
  const { user, profile, loading, refreshProfile } = useAuth()
  const navigate = useNavigate()

  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [done, setDone] = useState(false)
  // Per field, not one shared flag — revealing the one you're checking
  // shouldn't expose the other.
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const capsLock = useCapsLockWarning()
  // Checked as it is typed, as on the Create-account forms: a mismatch is
  // flagged as soon as something is in Confirm, and a match is confirmed.
  const mismatch = confirm.length > 0 && password !== confirm
  const matches = confirm.length > 0 && password === confirm

  // A submit error about the passwords is out of date as soon as either
  // field is edited — the live match check under Confirm takes over — so
  // it is withdrawn then rather than left contradicting it.
  useEffect(() => { setError('') }, [password, confirm])

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')

    const pwProblem = passwordProblem(password)
    if (pwProblem) {
      setError(pwProblem)
      return
    }
    if (password !== confirm) {
      setError('Passwords do not match.')
      return
    }

    setSubmitting(true)
    const { error } = await supabase.auth.updateUser({ password })

    if (error) {
      setSubmitting(false)
      setError(authErrorMessage(error, 'reset'))
      return
    }

    // Someone still on an admin-issued password has now chosen their own,
    // which is all the forced change at /set-password asks for. Without
    // this they would be sent there next and asked for a "temporary
    // password" they no longer have — or, past its 14 days, told it had
    // expired with no way on. Same write SetPasswordPage makes, and only
    // after the password itself changed.
    if (profile?.must_change_password) {
      const { error: profileError } = await supabase
        .from('profiles')
        .update({ must_change_password: false, temp_password_issued_at: null })
        .eq('id', profile.id)
      if (profileError) console.error('Password reset, but the temporary-password flag was not cleared:', profileError.message)
      else await refreshProfile?.()
    }
    setSubmitting(false)
    setDone(true)
  }

  if (done) {
    return (
      <div className="auth-page flex min-h-dvh flex-col items-center justify-center px-4">
        <div className={`w-full max-w-[560px] p-8 text-center ${AUTH_PANEL}`}>
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-success-bg">
            <svg className="h-6 w-6 text-success" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <h2 className="font-display text-xl font-bold text-ink">Password updated</h2>
          <p className="mt-2 text-sm text-ink-muted">
            Your password has been reset. You&apos;re signed in — continue to your account.
          </p>
          <button
            onClick={() => navigate('/')}
            className={`${AUTH_BUTTON_OUTLINE} mt-6`}
          >
            Continue
          </button>
        </div>
        <AuthFooter onSheen />
      </div>
    )
  }

  // Still resolving the session: the reset code has just been accepted on
  // the sign-in page, or (emails sent before codes) a recovery link is
  // being read from the URL
  if (loading) {
    return (
      <div className="auth-page flex min-h-dvh flex-col items-center justify-center px-4">
        <p className="text-sm text-auth-sheet-ink">Just a moment…</p>
        <AuthFooter onSheen />
      </div>
    )
  }

  // No session — nobody arrived here from an accepted code, or an older
  // email's link was invalid, expired, or already used
  if (!user) {
    return (
      <div className="auth-page flex min-h-dvh flex-col items-center justify-center px-4">
        <div className={`w-full max-w-[560px] p-8 text-center ${AUTH_PANEL}`}>
          <h2 className="font-display text-xl font-bold text-ink">Start again</h2>
          <p className="mt-2 text-sm text-ink-muted">
            This password reset has expired or was already used. Request a new code to continue.
          </p>
          <Link
            to="/login?forgot=1"
            className={`${AUTH_BUTTON_OUTLINE} mt-6`}
          >
            Request a new code
          </Link>
        </div>
        <AuthFooter onSheen />
      </div>
    )
  }

  return (
    <div className="auth-page flex min-h-dvh flex-col items-center justify-start px-4 py-3 md:justify-center md:px-[4vw] md:py-[3.75vw]">
      {/* The login card: white halves, 1px seam, on the brushed page. */}
      <div className={`mx-auto flex w-full max-w-[1800px] flex-col overflow-hidden md:min-h-[720px] md:flex-row ${AUTH_PANEL} bg-auth-panel`}>
        <AuthHero seam="shell" />

        <div className="relative flex flex-1 flex-col justify-center px-6 py-8 md:px-10 md:py-16 lg:px-[4.375rem]">
          <div className="mx-auto w-full max-w-[456px]">
            <h2 className="text-center text-2xl font-semibold text-ink md:text-3xl">Set a new password</h2>
            <p className="mt-2 text-center text-sm text-ink-light md:text-base">Choose a new password for your account.</p>

            <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-3 md:mt-8 md:gap-[22px]">
              <div>
                <label htmlFor="password" className={AUTH_LABEL_LG}>
                  New password
                </label>
                <div className="relative">
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    onKeyDown={capsLock.onKeyDown}
                    onKeyUp={capsLock.onKeyUp}
                    placeholder="Enter new password"
                    className={authFieldClass({ trailing: true, large: true })}
                  />
                  <PasswordRevealToggle revealed={showPassword} onToggle={() => setShowPassword(v => !v)} controls="password" />
                </div>
                <p className={AUTH_HINT}>{PASSWORD_HINT_SHORT}</p>
              </div>

              <div>
                <label htmlFor="confirm" className={AUTH_LABEL_LG}>
                  Confirm password
                </label>
                <div className="relative">
                  <input
                    id="confirm"
                    type={showConfirm ? 'text' : 'password'}
                    required
                    autoComplete="new-password"
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                    onKeyDown={capsLock.onKeyDown}
                    onKeyUp={capsLock.onKeyUp}
                    placeholder="Re-enter new password"
                    aria-invalid={mismatch || undefined}
                    aria-describedby={mismatch || matches ? 'confirm-status' : undefined}
                    className={authFieldClass({ trailing: true, large: true })}
                  />
                  <PasswordRevealToggle revealed={showConfirm} onToggle={() => setShowConfirm(v => !v)} controls="confirm" />
                </div>
                {mismatch && <p id="confirm-status" role="alert" className={AUTH_FIELD_ERROR}>Passwords do not match.</p>}
                {matches && <p id="confirm-status" className={AUTH_HINT}>Passwords match.</p>}
                <CapsLockNotice show={capsLock.capsOn} />
              </div>

              {error && (
                <div role="alert" className={AUTH_ERROR}>
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className={authButtonClass({ large: true, extra: 'mt-2' })}
              >
                {submitting ? 'Updating…' : 'Update password'}
              </button>
            </form>
          </div>
          <div className="mt-8 md:absolute md:inset-x-0 md:bottom-6 md:mt-0">
            <AuthFooter onLight topGap="mt-0" />
          </div>
        </div>
      </div>
    </div>
  )
}
