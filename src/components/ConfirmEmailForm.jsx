import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import AuthField from './AuthField'
import TurnstileSlot from './TurnstileSlot'
import { TURNSTILE_ENABLED } from './TurnstileWidget'
import { authErrorMessage } from '../lib/authErrors'
import { ADMIN_EMAIL } from '../lib/support'
import { codeSentAt, forgetCodeSent, hasRecentCode, noteCodeSent, resendWaitSeconds } from '../lib/signupCode'
import { authButtonClass, AUTH_LINK, AUTH_LINK_MUTED, AUTH_ERROR } from '../lib/authStyles'

// The "enter the 6-digit code we emailed you" step, shared by the two
// places it is needed: right after registering (the Create-account modal's
// success state) and when someone who skipped it comes back to sign in
// and is told "Email not confirmed" (the login page's Confirm-your-email
// dialog). One form, so the two cannot drift.
//
// `sendOnMount` asks Supabase for a fresh code as soon as the form appears
// — for the sign-in path, where the original code is long gone. The
// registration path leaves it off: signUp has just sent one.
//
// `haveCode` is for someone who says they already hold a code (the sign-in
// page's "Have a confirmation code?" link): nothing is sent on opening and
// Resend is free straight away, since this device sent nothing.
//
// A code already sent in the last few minutes is not replaced on opening
// (see `sent` below), and Resend waits out Auth's one-email-a-minute limit.
//
// Asking for a code is CAPTCHA-protected like sign-in, and a Turnstile
// token is single-use, so the form carries its own widget: the send on
// mount waits for its token, and every resend takes a fresh one.
// `onChangeEmail`, when given, adds "Wrong address? Change it" — for the
// registration path, where a typo in the email means the code went to an
// inbox the person cannot read and nothing on this screen can help.
//
// `onConfirmed` runs once the code is accepted; the caller decides where
// to go (both currently land on the dashboard, since verifyOtp signs the
// person in).
export default function ConfirmEmailForm({ email, onConfirmed, onChangeEmail, sendOnMount = false, haveCode = false, showBackLink = true }) {
  const { verifySignupOtp, resendSignupOtp } = useAuth()
  const [otp, setOtp] = useState('')
  const [otpError, setOtpError] = useState('')
  const [verifying, setVerifying] = useState(false)
  const [resending, setResending] = useState(false)
  const [resent, setResent] = useState(false)
  const [sendError, setSendError] = useState('')
  // Whether this device knows of a code that is still worth entering: the
  // one signUp has just sent (the registration path), or one this form sent
  // in the last few minutes before the page was closed or reloaded. If so
  // the form does NOT send another on opening — a new code cancels the old
  // one, which would strand someone who has just come back from their
  // inbox with it. See lib/signupCode.
  const [sent, setSent] = useState(() => !sendOnMount || hasRecentCode(email))
  const [wait, setWait] = useState(() => resendWaitSeconds(email))
  const [captchaToken, setCaptchaToken] = useState('')
  const turnstileRef = useRef(null)
  const sentOnMount = useRef(false)
  const awaitingCaptcha = TURNSTILE_ENABLED && !captchaToken

  // The registration path: signUp sent the code a moment ago.
  useEffect(() => {
    if (!sendOnMount && !haveCode && codeSentAt(email) === null) {
      noteCodeSent(email)
      setWait(resendWaitSeconds(email))
    }
  }, [email, sendOnMount, haveCode])

  // Auth allows one email a minute per address; count it down on the
  // Resend button rather than let a tap fail.
  useEffect(() => {
    if (wait <= 0) return undefined
    const timer = setInterval(() => setWait(resendWaitSeconds(email)), 1000)
    return () => clearInterval(timer)
  }, [wait > 0, email]) // eslint-disable-line react-hooks/exhaustive-deps

  async function sendCode() {
    const { error } = await resendSignupOtp(email, captchaToken)
    // The token is spent whatever the outcome — get a fresh one.
    turnstileRef.current?.reset()
    setCaptchaToken('')
    if (error) {
      setSendError(authErrorMessage(error, 'code'))
      return false
    }
    noteCodeSent(email)
    setWait(resendWaitSeconds(email))
    setSent(true)
    return true
  }

  useEffect(() => {
    if (!sendOnMount || sent || sentOnMount.current || awaitingCaptcha) return
    sentOnMount.current = true
    sendCode()
    // sendCode only reads the email and the token, both listed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [email, sendOnMount, awaitingCaptcha])

  async function handleVerify(e) {
    e.preventDefault()
    setOtpError('')
    setVerifying(true)
    const { error } = await verifySignupOtp(email, otp)
    setVerifying(false)
    if (error) {
      setOtpError(authErrorMessage(error, 'code'))
      return
    }
    forgetCodeSent()
    onConfirmed?.()
  }

  async function handleResend() {
    setResending(true)
    setResent(false)
    setSendError('')
    setOtpError('')
    const ok = await sendCode()
    setResending(false)
    if (ok) {
      setResent(true)
      setOtp('')
    }
  }

  return (
    <div className="text-center">
      <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-success-bg">
        <svg className="h-6 w-6 text-success" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
        </svg>
      </div>
      <p className="text-sm text-ink-muted">
        {haveCode && !resent ? 'Enter the 6-digit code we sent to' : sent ? 'We sent a 6-digit code to' : sendError ? 'We have not yet sent a code to' : 'Sending a 6-digit code to'}{' '}
        <span className="font-medium text-ink">{email}</span>.
        {/* Its own line, so the address never splits the sentence. */}
        {(sent || sendError) && (
          <span className="block">{haveCode && !resent ? 'It confirms your address and signs you in.' : sent ? 'Enter it below to confirm your address.' : 'Use Resend below.'}</span>
        )}
      </p>

      <form onSubmit={handleVerify} className="mt-4 text-left">
        <AuthField
          id="otp"
          label="Confirmation code"
          name="otp"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          required
          value={otp}
          onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
          placeholder="123456"
          controlClassName="text-center text-lg tracking-[0.3em] placeholder:tracking-normal"
        />

        {(otpError || sendError) && (
          <div role="alert" className={`mt-4 ${AUTH_ERROR}`}>
            {otpError || sendError}
          </div>
        )}

        <button
          type="submit"
          disabled={verifying || otp.length !== 6}
          className={authButtonClass({ large: false, extra: 'mt-4' })}
        >
          {verifying ? 'Confirming…' : 'Confirm email'}
        </button>
      </form>

      <TurnstileSlot ref={turnstileRef} onVerify={setCaptchaToken} onExpire={() => setCaptchaToken('')} />

      <button
        type="button"
        onClick={handleResend}
        disabled={resending || awaitingCaptcha || wait > 0}
        className={`mt-3 text-sm ${AUTH_LINK} disabled:no-underline disabled:opacity-60`}
      >
        {resending ? 'Sending…'
          : wait > 0 ? `${resent ? 'New code sent. ' : ''}Send another in ${wait}s`
          : "Didn't get a code? Send a new one"}
      </button>
      <p className="mt-2 text-xs text-ink-light">
        Check your junk folder too. Only the newest code works.
        <span className="block">
          Still nothing after a few minutes? Email{' '}
          <a href={`mailto:${ADMIN_EMAIL}`} className={AUTH_LINK}>{ADMIN_EMAIL}</a>.
        </span>
      </p>

      {onChangeEmail && (
        <p className="mt-3 text-sm text-ink-light">
          Wrong address?{' '}
          <button type="button" onClick={onChangeEmail} className={AUTH_LINK}>Change it</button>
        </p>
      )}

      {showBackLink && (
        <Link to="/login" className={`mt-6 block text-sm ${AUTH_LINK_MUTED}`}>
          Back to sign in
        </Link>
      )}
    </div>
  )
}
