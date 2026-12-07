// Remembers, on this device, when a sign-up confirmation code was last sent
// to an address.
//
// Two things depend on it. A new code cancels the one before it, so the
// confirm-email form must not ask for another just because it was opened
// again: someone who leaves the app to read their email and comes back to a
// reloaded page would otherwise have the code they just read cancelled, and
// could go round that loop indefinitely. And Auth allows one email a minute
// per address, so the Resend button counts that minute down instead of
// letting a tap fail.
//
// Only the address and a time are kept, and only for the hour a code lasts.

const KEY = 'rotacat.signupCodeSent'

// How long after a send the form trusts that the person still has a usable
// code and does not send another on its own. Well inside the hour a code is
// valid for; Resend is there for anyone who needs one sooner.
export const RECENT_CODE_MS = 10 * 60 * 1000
export const RESEND_WAIT_MS = 60 * 1000
const CODE_LIFETIME_MS = 60 * 60 * 1000

function sameEmail(a, b) {
  return (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase()
}

export function noteCodeSent(email, now = Date.now()) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ email: (email || '').trim().toLowerCase(), at: now }))
  } catch {
    /* storage unavailable (private mode): the form still works, it just forgets */
  }
}

// When a code was last sent to this address, or null.
export function codeSentAt(email, now = Date.now()) {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) || 'null')
    if (!stored || !sameEmail(stored.email, email) || typeof stored.at !== 'number') return null
    if (stored.at > now || now - stored.at > CODE_LIFETIME_MS) return null
    return stored.at
  } catch {
    return null
  }
}

export function hasRecentCode(email, now = Date.now()) {
  const at = codeSentAt(email, now)
  return at !== null && now - at < RECENT_CODE_MS
}

// Whole seconds until another code may be requested; 0 when it may be now.
export function resendWaitSeconds(email, now = Date.now()) {
  const at = codeSentAt(email, now)
  if (at === null) return 0
  return Math.max(0, Math.ceil((RESEND_WAIT_MS - (now - at)) / 1000))
}

export function forgetCodeSent() {
  try {
    localStorage.removeItem(KEY)
  } catch {
    /* nothing to forget */
  }
}
