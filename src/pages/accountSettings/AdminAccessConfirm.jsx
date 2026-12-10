// What an administrator can do, as shown before admin status is given or
// taken away. Keep it short and in a doctor's words.
const ADMIN_POWERS = [
  'Add, edit, approve and deactivate staff accounts',
  'Approve, reject and capture leave',
  'Build, generate and publish rosters',
  'Edit the planners and rotations',
  'Change settings and give or remove admin status',
]

// The question asked, inline under the "Grant admin permissions" tick,
// before admin status changes. Nothing is saved until the confirm button;
// Cancel puts the tick back. Laid out like the Account page's other inline
// confirmations (see AdminDeleteAccountSection): action on the left,
// Cancel on the right, the pair sharing the width.
export default function AdminAccessConfirm({ name, granting, saving, error, onConfirm, onCancel }) {
  return (
    <div
      role="group"
      aria-label={granting ? `Make ${name} an admin?` : `Remove ${name} as an admin?`}
      className={`mt-3 rounded-lg border p-4 text-sm text-ink ${granting ? 'border-accent/30 bg-accent/10' : 'border-danger/30 bg-danger/10'}`}
    >
      <p className="font-semibold">{granting ? `Make ${name} an admin?` : `Remove ${name} as an admin?`}</p>
      <p className="mt-1">
        {granting
          ? <>You are giving <span className="font-semibold">{name}</span> administrator status. They will be able to:</>
          : <>You are removing <span className="font-semibold">{name}</span>&rsquo;s administrator status. They will no longer be able to:</>}
      </p>
      <ul className="mt-2 list-disc space-y-0.5 pl-5">
        {ADMIN_POWERS.map(power => <li key={power}>{power}</li>)}
      </ul>
      <p className="mt-2">Do you want to continue?</p>
      {error && <p className="mt-2 text-sm text-danger" role="alert">{error}</p>}
      <div className="mt-3 flex w-full items-center gap-2 md:max-w-sm">
        <button type="button" onClick={onConfirm} disabled={saving} className={`${granting ? 'btn-primary' : 'btn-danger'} btn-sheet`}>
          {saving ? 'Saving…' : granting ? 'Yes, make admin' : 'Yes, remove as admin'}
        </button>
        <button type="button" onClick={onCancel} disabled={saving} className="btn-secondary btn-sheet">
          Cancel
        </button>
      </div>
    </div>
  )
}
