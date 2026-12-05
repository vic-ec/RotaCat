import Modal from './Modal'

export default function WeekendDriftDetailsModal({ drift, profileMap, driftMuted, onToggleMute, onClose, plannerChanged = true }) {
  return (
    <Modal
      title={plannerChanged ? 'Weekend Planner changes' : 'Differences from the Weekend Planner'}
      onClose={onClose}
      maxWidthClassName="md:max-w-lg"
      footer={
        <>
          <span className="flex-1 basis-0" aria-hidden="true" />
          <button type="button" onClick={onClose} className="btn-secondary btn-sheet">Close</button>
        </>
      }
    >
      <ul className="space-y-3 text-sm text-flagAmber">
        {drift.map(({ saturday, added, removed }) => (
          <li key={saturday}>
            <span className="font-medium">{saturday}:</span>{' '}
            {added.length > 0 && (
              <span>{plannerChanged ? 'now planned' : 'planned, not rostered'}: {added.map(pid => profileMap[pid]?.surname || pid).join(', ')}</span>
            )}
            {added.length > 0 && removed.length > 0 && ' — '}
            {removed.length > 0 && (
              <span>{plannerChanged ? 'no longer planned' : 'rostered, not planned'}: {removed.map(pid => profileMap[pid]?.surname || pid).join(', ')}</span>
            )}
          </li>
        ))}
      </ul>
      <label className="mt-4 flex min-h-[44px] items-center gap-1.5 border-t border-slate-line pt-3 text-xs text-ink-muted md:min-h-0">
        <input type="checkbox" checked={driftMuted} onChange={e => onToggleMute(e.target.checked)} />
        Don&apos;t show this message again
      </label>
    </Modal>
  )
}
