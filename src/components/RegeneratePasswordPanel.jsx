import { useState } from 'react'
import GeneratedPasswordNotice from './GeneratedPasswordNotice'
import DetailInfoButton from './DetailInfoButton'
import { regenerateStaffPassword } from '../lib/staffCredentials'
import { TEMP_PASSWORD_VALIDITY_DAYS } from '../lib/tempPassword'

// "Regenerate password" — for anyone who lost the welcome email an admin
// created their account with, or never got it (spam, a mistyped address
// since corrected). Issues a fresh temporary password, invalidating the
// previous one, and puts the account back behind the forced
// set-your-own-password screen on next sign-in.
//
// The whole flow — the explanation, the confirm, the outcome — lives here
// rather than in either of its two homes, because those homes are shaped
// differently: the Staff list's row menu opens it as a modal
// (RegeneratePasswordModal), while someone else's Account page opens it
// inline under its own section header, like every other section on that
// page. `onCancel` is omitted where there is nothing to cancel back to (an
// inline section is closed by its own header). Both homes get the standard
// button row: the action on the left, Cancel on the right, equal widths; a
// lone button spans the row.
//
// There is no link here, so this can be run again as many times as needed.
// The password it issues is temporary, though: it stops working after
// TEMP_PASSWORD_VALIDITY_DAYS, and each run restarts that window. It
// leaves is_approved untouched — replacing a credential is not a
// re-vetting of who this person is, and this must never push someone back
// into the pending-approval queue.
//
// Confirmed before it runs because it is destructive to a credential the
// person may currently be using: the moment it succeeds, their existing
// password stops working.
export default function RegeneratePasswordPanel({ person, email, onCancel, onDone }) {
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)

  const firstName = person.name || person.surname || 'this person'
  const fullName = `${person.name ? `${person.name} ` : ''}${person.surname || ''}`.trim() || 'This person'
  const days = TEMP_PASSWORD_VALIDITY_DAYS
  const actionsRow = 'mt-4 flex items-center gap-2'

  async function handleConfirm() {
    setError('')
    setSubmitting(true)
    const response = await regenerateStaffPassword(person.id)
    setSubmitting(false)

    if (!response.ok) {
      setError(response.error)
      return
    }
    setResult(response)
  }

  if (result) {
    return (
      <div>
        <p className="text-sm font-semibold text-ink">
          {result.emailSent ? 'New password sent' : 'New password set — email not sent'}
        </p>
        {result.emailSent ? (
          <p className="mt-2 text-sm text-ink">
            A new temporary password has been emailed to {fullName}{email ? ` at ${email}` : ''}. It
            is valid for {days} days, and they&apos;ll be asked to set their own the next time they
            sign in.
          </p>
        ) : (
          <>
            <p className="mt-2 text-sm text-ink">
              {fullName}&apos;s password was reset, but the email could not be sent
              {result.emailError ? ` (${result.emailError})` : ''}. Their previous password no longer works.
              Valid for {days} days.
            </p>
            {result.password && <GeneratedPasswordNotice password={result.password} />}
          </>
        )}
        <div className={actionsRow}>
          <button type="button" className="btn-primary btn-sheet" onClick={onDone}>Dismiss</button>
        </div>
      </div>
    )
  }

  return (
    <div>
      <div className="flex items-start gap-1.5">
        <p className="min-w-0 flex-1 text-sm text-ink">
          {firstName} gets a new temporary password by email
          {email ? <> at <strong className="font-semibold break-words">{email}</strong></> : ''}.
          {' '}The current one stops working now.
        </p>
        <DetailInfoButton
          label="About temporary passwords"
          text={`The temporary password is valid for ${days} days. They'll be asked to set their own password the first time they sign in. Safe to repeat if the email doesn't arrive. It doesn't affect their approval or active status.`}
        />
      </div>

      {error && (
        <div className="mt-3 rounded bg-flagRed-bg px-3 py-2 text-sm text-flagRed">{error}</div>
      )}

      <div className={actionsRow}>
        <button type="button" className="btn-primary btn-sheet" onClick={handleConfirm} disabled={submitting}>
          {submitting ? 'Sending…' : 'Send password'}
        </button>
        {onCancel && (
          <button type="button" className="btn-secondary btn-sheet" onClick={onCancel} disabled={submitting}>
            Cancel
          </button>
        )}
      </div>
    </div>
  )
}
