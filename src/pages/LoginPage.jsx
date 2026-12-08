import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { isValidEmail } from '../lib/validateEmail'
import { useIsDesktop } from '../lib/useIsDesktop'
import AuthHero from '../components/AuthHero'
import MobileAuthHero from '../components/MobileAuthHero'
import AuthFooter from '../components/AuthFooter'
import SignInForm from '../components/SignInForm'
import TurnstileWidget, { TURNSTILE_ENABLED } from '../components/TurnstileWidget'
import TurnstileSlot from '../components/TurnstileSlot'
import AuthModal from '../components/AuthModal'
import AuthField from '../components/AuthField'
import ConfirmEmailForm from '../components/ConfirmEmailForm'
import { authErrorMessage, secondsToWait } from '../lib/authErrors'
import { ADMIN_EMAIL } from '../lib/support'
import { TEMP_PASSWORD_EXPIRED_SHORT } from '../lib/tempPassword'
import {
  authButtonClass, AUTH_BUTTON_OUTLINE, AUTH_PANEL, AUTH_PANEL_TITLE, AUTH_CLOSE_BUTTON, AUTH_ERROR,
} from '../lib/authStyles'

// Links on this page are teal and underlined. Rose on white is 3.80:1 and
// misses AA; teal is 5.47:1. Rose stays a brand accent (the collar), not a
// text colour.
const LINK_CLASS = 'font-medium text-accent underline decoration-accent/45 underline-offset-4 transition-colors hover:text-accent-dark hover:decoration-accent-dark'
// The same link on the phone sheet, which sits on the deep ground: mint
// rather than teal, so it reads against it.
const SHEET_LINK_CLASS = 'font-medium text-auth-sheet-link underline decoration-auth-sheet-link/45 underline-offset-4 transition-colors hover:text-auth-sheet-ink hover:decoration-auth-sheet-ink'

// `inert` keeps a subtree out of the tab order and away from assistive
// tech. React 18 only forwards it as a string attribute (a boolean is
// dropped with a warning), hence the spread of `{ inert: '' }` rather than
// `inert={true}`; React 19 would take the boolean.
const inertWhen = (condition) => (condition ? { inert: '' } : {})

// Full-screen backdrop + card carrying the sign-in form below `lg` — the
// mobile sheet and the tablet-width card both open it from their "Sign in"
// button; from `lg` up the form is inline and this is not rendered at all.
// Stays mounted (not conditionally rendered) while it is in play, so the
// email/password fields exist in the DOM from page load — some password
// managers only scan for fillable fields once at load and never notice
// ones added later by a modal opening. Hidden via opacity/pointer-events
// instead of `display:none` (`hidden`): a display:none subtree reads as
// absent to a number of autofill engines — `offsetParent` is null, same
// as if the fields didn't exist — which defeated the whole point of
// keeping it mounted for at least one password manager reported not
// picking up the fields anymore. opacity-0 keeps it laid out and
// "visible" enough to be discovered, while pointer-events-none stops the
// invisible backdrop from eating clicks meant for the page underneath.
// `inert` while closed is what keeps those invisible fields out of the
// tab order and away from a screen reader's virtual cursor.
function SignInModal({ isOpen, onClose, triggerRef, formProps }) {
  useEffect(() => {
    if (!isOpen) return
    function handleKeyDown(e) {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose])

  // Return focus to whatever triggered the modal (the "Sign in" button,
  // captured synchronously by the caller's click handler — not read here
  // via document.activeElement, since that would race the sign-in form's
  // own autofocus effect and end up capturing the email field instead).
  useEffect(() => {
    if (!isOpen) triggerRef.current?.focus?.()
  }, [isOpen, triggerRef])

  return (
    <div
      className={`fixed inset-0 z-50 flex items-start justify-center scrim p-4 pt-20 backdrop-blur-sm md:items-center md:pt-4 ${
        isOpen ? 'opacity-100' : 'pointer-events-none opacity-0'
      }`}
      onClick={onClose}
      {...inertWhen(!isOpen)}
    >
      {/* `relative` is the anchor for the form's credential banner, which
          sits above this panel (and so above the title) without pushing
          the fields down. */}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="signin-title"
        className={`relative w-full max-w-sm p-5 ${AUTH_PANEL}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-1 flex items-center justify-between">
          <h2 id="signin-title" className={AUTH_PANEL_TITLE}>Sign in to your account</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className={AUTH_CLOSE_BUTTON}
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <SignInForm variant="modal" autoFocus={isOpen} {...formProps} />
      </div>
    </div>
  )
}

// Reset your password, on the shared AuthModal shell (the same one the
// three Create-account forms use) in its small size. Kept as its own
// component rather than folded into SignInModal since the two are mutually
// exclusive (only one open at a time) and swapping content in-place would
// need its own submitted/not-submitted branch anyway. Stays mounted always
// (isOpen just toggles visibility) for the same reason SignInModal does, so
// the fade-free open/close stays instant and consistent between the two.
//
// Two steps, like sign-up: the email, then the 6-digit code that was sent
// to it. A code rather than a link because mail scanners (the kind a
// government mailbox sits behind) open every link in an email before the
// person does, which spends a single-use reset link and left people on
// "Link expired" at their first click. A correct code signs the person in
// and `onVerified` takes them to /reset-password to choose the new
// password. Links from emails sent before this change still land there too.
function ForgotPasswordModal({ isOpen, onClose, onBackToSignIn, onVerified, triggerRef }) {
  const [email, setEmail] = useState('')
  const [emailTouched, setEmailTouched] = useState(false)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [code, setCode] = useState('')
  const [checking, setChecking] = useState(false)
  const [resent, setResent] = useState(false)
  const [captchaToken, setCaptchaToken] = useState('')
  const turnstileRef = useRef(null)
  const emailRef = useRef(null)

  const emailInvalid = emailTouched && email.length > 0 && !isValidEmail(email)

  // Auth's "you can only request this after N seconds": shown as a live
  // countdown, with Send held until it runs out.
  const [waitUntil, setWaitUntil] = useState(0)
  const [wait, setWait] = useState(0)
  useEffect(() => {
    if (!waitUntil) { setWait(0); return undefined }
    const tick = () => {
      const left = Math.ceil((waitUntil - Date.now()) / 1000)
      if (left <= 0) { setWait(0); setWaitUntil(0) } else setWait(left)
    }
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [waitUntil])

  // Closing (X, backdrop, Escape, or "Back to sign in") resets the form —
  // otherwise reopening after a successful request would keep showing
  // "Check your email" instead of a fresh form for a different address.
  useEffect(() => {
    if (!isOpen) {
      setSubmitted(false)
      setCode('')
      setResent(false)
      setEmail('')
      setEmailTouched(false)
      setError('')
      setWaitUntil(0)
    }
  }, [isOpen])

  // Asks Auth to email a code. Used by the first step and by "Send a new
  // one" on the second; either way the Turnstile token is spent.
  async function sendCode() {
    setSubmitting(true)
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      // Only used by a link, which the current email no longer carries;
      // kept so a project still on the older template keeps working.
      redirectTo: `${window.location.origin}/reset-password`,
      captchaToken,
    })
    setSubmitting(false)
    // A Turnstile token is single-use — reset for a fresh one regardless
    // of outcome, otherwise a retry after a failed request would submit
    // the same already-consumed token.
    turnstileRef.current?.reset()
    setCaptchaToken('')

    if (error) {
      // "Wait N seconds": count it down and hold the button until then.
      const seconds = secondsToWait(error.message)
      if (seconds !== null) setWaitUntil(Date.now() + seconds * 1000)
      else setError(authErrorMessage(error, 'code'))
      return false
    }
    // Auth allows one email a minute per address.
    setWaitUntil(Date.now() + 60 * 1000)
    return true
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')

    if (TURNSTILE_ENABLED && !captchaToken) {
      setError('Please complete the verification check.')
      return
    }
    if (await sendCode()) setSubmitted(true)
  }

  async function handleResend() {
    setError('')
    setResent(false)
    if (await sendCode()) {
      setResent(true)
      setCode('')
    }
  }

  async function handleVerify(e) {
    e.preventDefault()
    setError('')
    setChecking(true)
    const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code, type: 'recovery' })
    setChecking(false)
    if (error) {
      setError(authErrorMessage(error, 'code'))
      return
    }
    onVerified?.()
  }

  return (
    <AuthModal
      open={isOpen}
      size="medium"
      title={submitted ? 'Enter your code' : 'Reset your password'}
      titleId="forgot-title"
      onClose={onClose}
      initialFocusRef={emailRef}
      returnFocusRef={triggerRef}
      footer={submitted ? null : (
        <>
          <button
            type="submit"
            form="forgot-password-form"
            disabled={submitting || wait > 0 || (TURNSTILE_ENABLED && !captchaToken)}
            className={authButtonClass({ large: false })}
          >
            {submitting ? 'Sending…' : wait > 0 ? `Send code in ${wait}s` : 'Send code'}
          </button>
          <p className="mt-3 text-center text-sm text-ink-light">
            Remembered it after all?{' '}
            <button type="button" onClick={onBackToSignIn} className={LINK_CLASS}>
              Sign in
            </button>
          </p>
        </>
      )}
    >
      {submitted ? (
        <div className="text-center">
          <p className="text-sm text-ink-muted">
            {/* Kept short so it fits one row on the dialog's width and the
                instruction below stays on the second. */}
            If <span className="font-medium text-ink">{email.trim()}</span> has an account, we&apos;ve sent it a code.
            <span className="block">Enter it below to choose a new password.</span>
          </p>

          <form onSubmit={handleVerify} className="mt-4 text-left">
            <AuthField
              id="reset-code"
              label="Reset code"
              name="reset-code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              required
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              placeholder="123456"
              controlClassName="text-center text-lg tracking-[0.3em] placeholder:tracking-normal"
            />

            {error && (
              <div role="alert" className={`mt-4 ${AUTH_ERROR}`}>
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={checking || code.length !== 6}
              className={authButtonClass({ large: false, extra: 'mt-4' })}
            >
              {checking ? 'Checking…' : 'Continue'}
            </button>
          </form>

          <TurnstileSlot ref={turnstileRef} onVerify={setCaptchaToken} onExpire={() => setCaptchaToken('')} />

          <button
            type="button"
            onClick={handleResend}
            disabled={submitting || wait > 0 || (TURNSTILE_ENABLED && !captchaToken)}
            className={`mt-3 text-sm ${LINK_CLASS} disabled:no-underline disabled:opacity-60`}
          >
            {submitting ? 'Sending…'
              : wait > 0 ? `${resent ? 'New code sent. ' : ''}Send another in ${wait}s`
              : "Didn't get a code? Send a new one"}
          </button>
          <p className="mt-2 text-xs text-ink-light">
            Check your junk folder too. Only the newest code works, and it lasts one hour.
            <span className="block">
              Still nothing after a few minutes? Email{' '}
              <a href={`mailto:${ADMIN_EMAIL}`} className={LINK_CLASS}>{ADMIN_EMAIL}</a>.
            </span>
          </p>
          <button
            type="button"
            onClick={onBackToSignIn}
            className={`${AUTH_BUTTON_OUTLINE} mt-6`}
          >
            Back to sign in
          </button>
        </div>
      ) : (
        <form id="forgot-password-form" onSubmit={handleSubmit}>
          <p className="text-sm text-ink-muted">
            Enter your account email and we&apos;ll send you a 6-digit code to reset your password.
          </p>

          <AuthField
            ref={emailRef}
            id="forgot-email"
            label="Email"
            icon="mail"
            className="mt-4"
            name="email"
            type="email"
            required
            autoComplete="email"
            inputMode="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            onBlur={() => setEmailTouched(true)}
            placeholder="Your email"
            error={emailInvalid ? 'Enter a valid email address.' : undefined}
          />

          <TurnstileSlot ref={turnstileRef} onVerify={setCaptchaToken} onExpire={() => setCaptchaToken('')} />

          {(error || wait > 0) && (
            <div role="alert" className={`mt-4 ${AUTH_ERROR}`}>
              {wait > 0 ? `Please wait ${wait} second${wait === 1 ? '' : 's'} before asking for another email.` : error}
            </div>
          )}
        </form>
      )}
    </AuthModal>
  )
}

// "Have a confirmation code?": for someone who registered, closed the page
// before entering the emailed code, and has come back with it. Asks for
// the email only, then shows the usual code form without sending a new
// code (a new one would cancel the one in their hand).
// `initialEmail` is the address from the confirmation email's own button
// (/login?code=1&email=…): with it the email step is skipped.
// Stays mounted while closed (`open` toggles it), like the sign-in and
// reset dialogs: on an iPhone, a box created in the same tap that focuses it
// lost focus again as the keyboard rose, so the dialog opened with the
// keyboard closing. A box that already exists keeps its focus.
function HaveCodeModal({ open, onClose, onConfirmed, initialEmail = '' }) {
  const [email, setEmail] = useState(initialEmail)
  const [touched, setTouched] = useState(false)
  const [confirmedEmail, setConfirmedEmail] = useState(() => (isValidEmail(initialEmail) ? initialEmail : ''))
  const [submitted, setSubmitted] = useState(false)
  const emailRef = useRef(null)
  // An empty box is never an error on its own: the dialog opens with the box
  // focused, and focus leaving it (a tap elsewhere, the keyboard closing)
  // must not turn it red. Only a typed address that is wrong, or pressing
  // Continue with nothing valid, shows the error.
  const valid = isValidEmail(email.trim())
  const invalid = !valid && (submitted || (touched && email.trim().length > 0))

  function handleSubmit(e) {
    e.preventDefault()
    setSubmitted(true)
    if (!isValidEmail(email.trim())) return
    setConfirmedEmail(email.trim())
  }

  return (
    <AuthModal
      open={open}
      size="medium"
      title={confirmedEmail ? 'Confirm your email' : 'Enter your confirmation code'}
      titleId="have-code-title"
      onClose={onClose}
      initialFocusRef={emailRef}
    >
      {confirmedEmail ? (
        <ConfirmEmailForm email={confirmedEmail} haveCode showBackLink={false} onConfirmed={onConfirmed} />
      ) : (
        <form onSubmit={handleSubmit} noValidate>
          <p className="text-sm text-ink-muted">
            Enter the email you registered with, then use the code already in your inbox.
            We won&apos;t send a new one unless you ask.
          </p>
          <AuthField
            ref={emailRef}
            id="have-code-email"
            label="Email"
            icon="mail"
            className="mt-4"
            name="email"
            type="email"
            required
            autoComplete="email"
            inputMode="email"
            value={email}
            onChange={(e) => { setEmail(e.target.value); setSubmitted(false) }}
            onBlur={() => setTouched(true)}
            placeholder="Your email"
            error={invalid ? 'Enter a valid email address.' : undefined}
          />
          <button type="submit" className={authButtonClass({ large: false, extra: 'mt-4' })}>
            Continue
          </button>
        </form>
      )}
    </AuthModal>
  )
}

export default function LoginPage() {
  const { signIn } = useAuth()
  const navigate = useNavigate()
  // Matches the `md:` breakpoint, where the split shell replaces the phone
  // layout. From here up the sign-in form is inline in the shell's right
  // half; below it the phone sheet's Welcome button opens the modal. The
  // two are swapped in the DOM, not just in CSS, so exactly one form — one
  // `#email`, one `#password` — exists at any width.
  const isDesktop = useIsDesktop(768)

  const [showSignInModal, setShowSignInModal] = useState(false)
  const [showForgotPasswordModal, setShowForgotPasswordModal] = useState(false)
  // Set when Supabase answers "Email not confirmed": the person registered
  // but never entered the code. The error banner then offers "Enter code",
  // which opens the confirm-email dialog for that address (it sends a code
  // unless one went out in the last few minutes — see ConfirmEmailForm).
  const [unconfirmedEmail, setUnconfirmedEmail] = useState('')
  const [showConfirmEmail, setShowConfirmEmail] = useState(false)
  // Set when sign-in refuses an admin-issued password past its 14 days.
  // The banner then offers "Reset it", which opens Forgot password: a code
  // to their inbox lets them choose a password without waiting for an admin.
  const [tempExpired, setTempExpired] = useState(false)
  const [showHaveCode, setShowHaveCode] = useState(false)
  const [haveCodeEmail, setHaveCodeEmail] = useState('')
  const [haveCodeRound, setHaveCodeRound] = useState(0)
  const signInTriggerRef = useRef(null)
  const forgotTriggerRef = useRef(null)
  const [searchParams, setSearchParams] = useSearchParams()

  // Sign-in state the page owns and hands to whichever SignInForm is
  // mounted: the credential-error text, the in-flight flag, and the
  // Turnstile token (with the widget's reset handle, since a token is
  // single-use and has to be refreshed after every attempt).
  const [error, setError] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [captchaToken, setCaptchaToken] = useState('')
  const turnstileRef = useRef(null)
  // Set while the security check has failed or stalled; its own notice says
  // so, and "Checking your connection is secure…" steps aside for it.
  const [captchaProblem, setCaptchaProblem] = useState(null)
  const verifying = TURNSTILE_ENABLED && !captchaToken

  // Deep link from ResetPasswordPage's "Request a new link" (an expired
  // recovery link lands there) — auto-opens this modal instead of landing
  // on the bare Welcome page with an extra click required. One-shot: the
  // param is stripped right back out so it doesn't reopen on a later
  // back-navigation to this same URL.
  useEffect(() => {
    // The confirmation email's "Enter this code in RotaCat" button. A "+"
    // in an address arrives as a space in a query string; put it back.
    if (searchParams.get('code') === '1') {
      setHaveCodeEmail((searchParams.get('email') || '').trim().replace(/ /g, '+'))
      setShowHaveCode(true)
      const next = new URLSearchParams(searchParams)
      next.delete('code')
      next.delete('email')
      setSearchParams(next, { replace: true })
      return
    }
    if (searchParams.get('forgot') === '1') {
      setShowForgotPasswordModal(true)
      setSearchParams(prev => {
        const next = new URLSearchParams(prev)
        next.delete('forgot')
        return next
      }, { replace: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one-shot on mount
  }, [])

  // The sign-in modal has no counterpart from `lg` up (the form is inline),
  // so a window widened past the breakpoint with it open must not leave a
  // phantom "open" flag that would re-show it the moment the window shrinks.
  useEffect(() => {
    if (isDesktop) setShowSignInModal(false)
  }, [isDesktop])

  async function handleSignIn(email, password) {
    setError(null)
    setUnconfirmedEmail('')
    setTempExpired(false)

    if (verifying) {
      setError('Please complete the verification check.')
      return { ok: false, invalidCredentials: false }
    }

    setSubmitting(true)
    const { error: signInError } = await signIn(email, password, captchaToken)
    setSubmitting(false)
    // A Turnstile token is single-use — reset for a fresh one regardless
    // of outcome, otherwise a retry after a failed sign-in would submit
    // the same already-consumed token.
    turnstileRef.current?.reset()
    setCaptchaToken('')

    if (signInError) {
      const invalidCredentials = signInError.message === 'Invalid login credentials'
      if (invalidCredentials) {
        setError('Incorrect email or password.')
      } else if (signInError.code === 'temp_password_expired') {
        setError(TEMP_PASSWORD_EXPIRED_SHORT)
        setTempExpired(true)
      } else if (signInError.message === 'Email not confirmed') {
        setError('Email not confirmed.')
        setUnconfirmedEmail(email)
      } else {
        setError(authErrorMessage(signInError, 'signin'))
      }
      return { ok: false, invalidCredentials }
    }
    navigate('/')
    return { ok: true, invalidCredentials: false }
  }

  function openSignInModal(e) {
    signInTriggerRef.current = e.currentTarget
    setShowSignInModal(true)
  }

  function openForgotPasswordModal(e) {
    if (e?.currentTarget) forgotTriggerRef.current = e.currentTarget
    setShowSignInModal(false)
    setShowForgotPasswordModal(true)
  }

  function backToSignInFromForgot() {
    setShowForgotPasswordModal(false)
    // From `lg` up the form is already on the page; there is no modal to
    // return to, so this just closes the sheet and hands focus back.
    if (!isDesktop) setShowSignInModal(true)
  }

  const modalOpen = showSignInModal || showForgotPasswordModal || showConfirmEmail || showHaveCode

  const formProps = {
    onSubmit: handleSignIn,
    error,
    submitting,
    verifying,
    captchaProblem: Boolean(captchaProblem),
    onForgotPassword: openForgotPasswordModal,
    onHaveCode: () => setShowHaveCode(true),
    onDismissError: () => { setError(null); setUnconfirmedEmail(''); setTempExpired(false) },
    errorAction: unconfirmedEmail
      ? { label: 'Enter code', onClick: () => { setShowSignInModal(false); setShowConfirmEmail(true) } }
      : tempExpired
        ? { label: 'Reset it', onClick: openForgotPasswordModal }
        : null,
    captcha: TURNSTILE_ENABLED
      ? <TurnstileWidget ref={turnstileRef} onVerify={setCaptchaToken} onExpire={() => setCaptchaToken('')} onProblem={setCaptchaProblem} />
      : null,
  }

  return (
    <>
      {/* Mobile: full-bleed hero + rounded bottom sheet, no outer background
          frame. `min-h-` rather than `h-` on both the column and the sheet so
          200% text has room to grow and the page scrolls instead of clipping.
          The whole landing goes `inert` while a modal is open, so Tab and a
          screen reader's cursor stay inside the dialog. */}
      <div className="flex min-h-dvh flex-col bg-auth-hero md:hidden" {...inertWhen(modalOpen)}>
        <MobileAuthHero />

        {/* The sheet is the one phone surface with no wordmark on it, so it
            carries the deep brushed ground (spec rev. 7 Nov) with its
            rounded top intact; the hero above stays white. Everything on it
            is set in the sheet's own light inks, and Sign in is the
            mint-on-sheen key. */}
        <div className="auth-sheet relative -mt-[28px] flex min-h-[44dvh] flex-none flex-col justify-center rounded-t-[28px] px-8 py-4">
          <h2 className="text-center text-2xl font-semibold text-auth-sheet-ink">Welcome</h2>
          <p className="mt-2 text-center text-[14.7px] text-auth-sheet-ink-light">Sign in to manage your shifts</p>

          <div className="mt-6">
            <button
              type="button"
              onClick={openSignInModal}
              className="btn-surface-mint w-full rounded-xl py-[23px] text-lg font-bold"
            >
              Sign in
            </button>

            <button
              type="button"
              onClick={openForgotPasswordModal}
              className={`mt-3 block w-full text-center text-xs ${SHEET_LINK_CLASS}`}
            >
              Forgot password?
            </button>

            <p className="mt-5 text-center text-[14.7px] text-auth-sheet-ink-light">
              New here?{' '}
              <Link to="/signup" className={SHEET_LINK_CLASS}>
                Create an account
              </Link>
            </p>
            <p className="mt-2 text-center text-xs text-auth-sheet-ink-light">
              Have a confirmation code?{' '}
              <button type="button" onClick={() => setShowHaveCode(true)} className={SHEET_LINK_CLASS}>
                Enter it
              </button>
            </p>
          </div>

          <AuthFooter onSheen topGap="mt-4" />
        </div>
      </div>

      {/* Tablet and desktop (md up): one raised white shell on a deep page,
          two flush white halves with a 1px seam between them. The side
          inset scales with the viewport (64px at 1600px) and the shell is
          as tall as its content, like the Create-account card: the brand
          half's own padding sets the height, and the halves stay 50/50.
          The sign-in form is inline at every width this layout shows. */}
      <div
        className="auth-page hidden min-h-dvh flex-col items-center justify-center px-[4vw] py-[3.75vw] md:flex"
        {...inertWhen(modalOpen)}
      >
        {/* min-h is shared with the Create-account shell so the two cards
            are the same height on any window: on a tall one the brand half
            sets the height, on a short one this floor does, and either way
            both pages get the same answer. */}
        <div className="mx-auto flex min-h-[720px] w-full max-w-[1800px] overflow-hidden rounded-[24px] border border-auth-shell-border bg-auth-panel shadow-auth-shell md:flex-row">
          <AuthHero seam="shell" />

          {/* py-16 on the half, with the footer pinned inside that bottom
              band, so the content is centred on the whole half, not on the
              space above the footer. */}
          <div className="relative flex flex-1 flex-col bg-auth-panel px-10 py-16 lg:px-[4.375rem]">
            {/* The split shell and the phone layout swap at the same `md`
                breakpoint the hook watches, so the inline form is the only
                thing this half ever holds — a phone-sized window gets the
                sheet above instead. The guard only covers the instant a
                resize crosses the line before the hook has caught up. */}
            {isDesktop && (
              <div className="flex flex-1 items-center justify-center">
                <SignInForm variant="inline" {...formProps} />
              </div>
            )}

            {/* Copyright pinned to the half's own bottom edge, inside the
                padding band, so it takes no part in centring the content. */}
            <div className="absolute inset-x-0 bottom-6">
              <AuthFooter onLight topGap="mt-0" />
            </div>
          </div>
        </div>
      </div>

      {!isDesktop && (
        <SignInModal
          isOpen={showSignInModal}
          onClose={() => setShowSignInModal(false)}
          triggerRef={signInTriggerRef}
          formProps={formProps}
        />
      )}
      {showConfirmEmail && (
        <AuthModal
          size="medium"
          title="Confirm your email"
          titleId="confirm-email-title"
          onClose={() => setShowConfirmEmail(false)}
        >
          <ConfirmEmailForm
            email={unconfirmedEmail}
            sendOnMount
            showBackLink={false}
            onConfirmed={() => { setShowConfirmEmail(false); navigate('/') }}
          />
        </AuthModal>
      )}
      {/* The key starts the dialog afresh after each close, and when the
          confirmation email's link supplies the address. */}
      <HaveCodeModal
        key={`${haveCodeRound}:${haveCodeEmail}`}
        open={showHaveCode}
        initialEmail={haveCodeEmail}
        onClose={() => { setShowHaveCode(false); setHaveCodeEmail(''); setHaveCodeRound(n => n + 1) }}
        onConfirmed={() => { setShowHaveCode(false); navigate('/') }}
      />
      <ForgotPasswordModal
        isOpen={showForgotPasswordModal}
        onClose={() => setShowForgotPasswordModal(false)}
        onVerified={() => { setShowForgotPasswordModal(false); navigate('/reset-password') }}
        onBackToSignIn={backToSignInFromForgot}
        triggerRef={forgotTriggerRef}
      />
    </>
  )
}
