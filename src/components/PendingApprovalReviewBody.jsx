import AccountIdentityHeader from './AccountIdentityHeader'
import AccountDetailsSection from './AccountDetailsSection'
import RoleAndAccessSection from './RoleAndAccessSection'
import AccountChecks from './AccountChecks'
import { ROLE_OPTIONS, CATEGORY_OPTIONS } from '../lib/usePendingApprovalReview'

// The scrollable body content of a pending-registration review — identity,
// submitted details, role/access assignment, account checks. Shared by
// both presentations (the standalone /staff/pending/:id page and the
// Staff list's embedded review drawer) so they can never show different
// fields or drift apart; only the surrounding chrome (full page vs.
// drawer) differs between them. `review` is a 'ready'-status result from
// usePendingApprovalReview.
export default function PendingApprovalReviewBody({ review }) {
  return (
    <div className="space-y-6">
      <AccountIdentityHeader profile={review.profile} name={review.fullName} tagLabel={review.assignedLabel} />

      <AccountDetailsSection
        heading="Submitted details"
        editing={review.editingDetails}
        fields={review.detailsFields}
        action={
          review.editingDetails ? (
            <span className="flex items-center gap-3">
              <button
                type="button"
                onClick={review.cancelEditingDetails}
                className="text-xs font-medium text-ink-muted hover:underline"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={review.finishEditingDetails}
                className="text-xs font-medium text-accent hover:underline"
              >
                Done editing
              </button>
            </span>
          ) : (
            <button
              type="button"
              onClick={review.startEditingDetails}
              className="text-xs font-medium text-accent hover:underline"
            >
              Edit submitted details
            </button>
          )
        }
      />

      {review.accountMerge && (
        <section className="rounded-lg border border-slate-line bg-canvas-sunken p-3" data-testid="account-merge">
          <p className="text-sm font-medium text-ink">Already on the staff list?</p>
          <p className="mt-0.5 text-xs text-ink-light">
            {review.accountMerge.candidates.length === 1 ? 'An account' : 'Accounts'} with this surname that nobody has signed in to yet.
            If this is the same person, their shifts, leave and roster settings move onto this registration and the unused account is removed.
          </p>
          <div className="mt-2 space-y-1.5">
            {review.accountMerge.candidates.map(c => (
              <label key={c.id} className="flex items-start gap-2 text-xs text-ink">
                <input
                  type="radio"
                  name="account-merge"
                  className="mt-0.5"
                  checked={review.accountMerge.selectedId === c.id}
                  onChange={() => review.accountMerge.onSelect(c.id)}
                />
                <span>
                  Same person as <span className="font-medium">{c.name}</span> ({c.roleLabel})
                  <span className="block text-ink-muted">
                    {c.email} · {c.shiftCount} roster {c.shiftCount === 1 ? 'entry' : 'entries'} · {c.leaveCount} leave request{c.leaveCount === 1 ? '' : 's'}
                  </span>
                </span>
              </label>
            ))}
            <label className="flex items-start gap-2 text-xs text-ink">
              <input
                type="radio"
                name="account-merge"
                className="mt-0.5"
                checked={review.accountMerge.selectedId === null}
                onChange={() => review.accountMerge.onSelect(null)}
              />
              <span>A different person: approve as a new account.</span>
            </label>
          </div>
        </section>
      )}

      {review.accountMerge?.selectedId ? (
        <p className="text-xs text-ink-light" data-testid="merge-access-note">
          Role, category and hours come from the existing account. Admin access can be granted afterwards from their Account page.
        </p>
      ) : (
      <RoleAndAccessSection
        heading="Access to assign"
        role={review.role} onRoleChange={review.onRoleChange} roleOptions={ROLE_OPTIONS}
        showCategory={review.showCategory} category={review.category} onCategoryChange={review.onCategoryChange} categoryOptions={CATEGORY_OPTIONS}
        showContractType={review.showContractType} contractType={review.contractType} onContractTypeChange={review.onContractTypeChange}
        showSubtype={review.showSubtype} subtype={review.subtype} onSubtypeChange={review.onSubtypeChange}
        adminEnabled={review.hasAdmin} onAdminChange={review.onAdminChange}
        adminAvailable={review.adminAvailable}
        adminUnavailableReason="Only doctor accounts can be granted admin access."
        showActiveFrom={review.showActiveFrom} showActiveUntil={review.showActiveUntil}
        activeFrom={review.activeFrom} onActiveFromChange={review.onActiveFromChange}
        activeUntil={review.activeUntil} onActiveUntilChange={review.onActiveUntilChange}
      />
      )}

      {review.locumMatch && (
        <section className="rounded-lg border border-slate-line bg-canvas-sunken p-3" data-testid="locum-match">
          <p className="text-sm font-medium text-ink">Already on the roster</p>
          <p className="mt-0.5 text-xs text-ink-light">
            This mobile number matches {review.locumMatch.name}, a locum added to the roster without an account
            ({review.locumMatch.shiftCount} shift{review.locumMatch.shiftCount === 1 ? '' : 's'}).
          </p>
          <label className="mt-2 flex items-start gap-2 text-xs text-ink">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={review.locumMatch.link}
              onChange={e => review.locumMatch.onLinkChange(e.target.checked)}
            />
            <span>Same person: move those shifts onto this account when I approve.</span>
          </label>
        </section>
      )}

      <AccountChecks checks={review.accountChecks} />
    </div>
  )
}
