import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { Turnstile } from '@marsidev/react-turnstile'
import { useTheme } from '../context/ThemeContext'
import { DARK_THEME } from '../lib/themes'
import { AUTH_ERROR, AUTH_LINK } from '../lib/authStyles'

const SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY

// Callers use this to decide whether a token is actually required before
// submitting — an environment without the site key set (e.g. local dev
// without it configured) renders no widget at all, so nothing should ever
// block on a token that can never arrive.
export const TURNSTILE_ENABLED = Boolean(SITE_KEY)

// Thin, shared wrapper around the Cloudflare Turnstile widget — Signup,
// Sign-in, and Forgot-password each need their own instance (Supabase's
// CAPTCHA protection setting, once enabled on the project, is enforced
// across all three endpoints together, not just signup), so this is just
// the one place that reads the site key from env and renders nothing
// (rather than crashing the form) if it's unset. `ref` exposes the
// underlying widget's `reset()`, used to get a fresh token after a
// failed submit — a Turnstile token is single-use.
//
// `appearance`, `size` and the two interactivity callbacks are optional
// and default to the widget's existing behaviour (always shown, flexible
// width), so the sign-in form is untouched by them. The auth modals pass
// appearance "interaction-only" through TurnstileSlot, which shows the
// widget only if Cloudflare actually needs the visitor to do something.
//
// The check can fail to appear at all — a hospital network or an ad blocker
// that blocks Cloudflare, an old browser — and without a token every auth
// button stays disabled, with nothing on screen to say why. So the widget
// reports a `problem`: 'blocked' when Cloudflare's script never loaded
// (its own load error, or no widget after LOAD_TIMEOUT_MS), 'error' when
// the widget loaded and then failed. A token arriving clears it. By default
// the notice is drawn right under the widget; TurnstileSlot, whose widget
// sits in a collapsed box, passes `externalNotice` and draws it itself.
//
// A widget can also load and then never answer (a connection that drops
// mid-check), which left "Checking your connection is secure…" up for good.
// So once loaded it gets STUCK_TIMEOUT_MS to produce a token before the
// problem becomes 'stuck' — unless Cloudflare is waiting on the person to
// tick its box, which is their time to take, not a fault.
const LOAD_TIMEOUT_MS = 15000
const STUCK_TIMEOUT_MS = 20000

// Whether the device itself says it has no connection, kept current. Only
// used to word the notice: a phone that reports "online" can still have no
// working connection, so this never decides whether there is a problem.
function useOffline() {
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false)
  useEffect(() => {
    const update = () => setOffline(navigator.onLine === false)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])
  return offline
}

const PROBLEM_TEXT = {
  blocked: 'The security check could not load.',
  error: 'The security check could not finish.',
  stuck: 'The security check is taking too long.',
}

export function TurnstileProblem({ problem, onRetry, className = '' }) {
  const offline = useOffline()
  if (!problem) return null
  return (
    <div role="alert" className={`${AUTH_ERROR} flex-col !items-start text-left ${className}`}>
      <span>
        {offline
          ? 'You appear to be offline. Reconnect, then try again.'
          : `${PROBLEM_TEXT[problem] || PROBLEM_TEXT.error} Check your connection, or switch between Wi-Fi and mobile data, then try again.`}
      </span>
      <button type="button" onClick={onRetry} className={AUTH_LINK}>Try again</button>
    </div>
  )
}

const TurnstileWidget = forwardRef(function TurnstileWidget({
  onVerify, onExpire, appearance, size = 'flexible', onBeforeInteractive, onAfterInteractive, onProblem,
  externalNotice = false,
}, ref) {
  const { theme } = useTheme()
  const innerRef = useRef(null)
  const loaded = useRef(false)
  const interactive = useRef(false)
  const hasToken = useRef(false)
  const stuckTimer = useRef(null)
  const [problem, setProblem] = useState(null)

  function stopWaiting() {
    clearTimeout(stuckTimer.current)
    stuckTimer.current = null
  }
  // Called whenever the widget starts working towards a token: when it
  // loads, after a reset, and when a token expires and it fetches another.
  function startWaiting() {
    stopWaiting()
    if (hasToken.current) return
    stuckTimer.current = setTimeout(() => {
      if (!interactive.current) report('stuck')
    }, STUCK_TIMEOUT_MS)
  }
  function reset() {
    innerRef.current?.reset()
    hasToken.current = false
    startWaiting()
  }

  // `retry` is what the notice's button does: a widget that loaded can be
  // reset in place; one whose script never arrived can only be fetched
  // again by reloading the page.
  function retry() {
    if (!loaded.current) {
      window.location.reload()
      return
    }
    report(null)
    reset()
  }
  useImperativeHandle(ref, () => ({ reset, retry }))

  function report(next) {
    setProblem(next)
    onProblem?.(next)
  }

  useEffect(() => {
    if (!SITE_KEY) return undefined
    const timer = setTimeout(() => { if (!loaded.current) report('blocked') }, LOAD_TIMEOUT_MS)
    return () => { clearTimeout(timer); stopWaiting() }
    // report only forwards to the latest onProblem; the timer is one-shot
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!SITE_KEY) return null
  const widgetTheme = theme === DARK_THEME ? 'dark' : 'light'
  return (
    <>
      <Turnstile
        // Cloudflare reads theme and size when it renders the widget into its
        // iframe, so a changed option does not repaint an existing one. The
        // key remounts it instead — the cost is a fresh token, which is no
        // loss: a token is single-use and nobody switches theme mid-submit.
        key={`${widgetTheme}-${size}`}
        ref={innerRef}
        siteKey={SITE_KEY}
        onSuccess={(token) => { hasToken.current = true; stopWaiting(); report(null); onVerify?.(token) }}
        onExpire={() => { hasToken.current = false; startWaiting(); onExpire?.() }}
        onWidgetLoad={() => { loaded.current = true; startWaiting(); if (problem === 'blocked') report(null) }}
        onError={() => { stopWaiting(); report('error') }}
        onUnsupported={() => { stopWaiting(); report('error') }}
        scriptOptions={{ onError: () => report('blocked') }}
        onBeforeInteractive={() => { interactive.current = true; stopWaiting(); onBeforeInteractive?.() }}
        onAfterInteractive={() => { interactive.current = false; startWaiting(); onAfterInteractive?.() }}
        // Follows the app's own theme rather than Turnstile's "auto", which
        // keys off the OS and so showed a dark box on the light forms (and
        // would show a white one on the dark theme for anyone whose device
        // says light). "flexible" stretches it to the width of the inputs
        // around it instead of sitting as a fixed 300px block.
        options={{ theme: widgetTheme, size, ...(appearance ? { appearance } : {}) }}
      />
      {!externalNotice && <TurnstileProblem problem={problem} onRetry={retry} className="mt-3" />}
    </>
  )
})

export default TurnstileWidget
