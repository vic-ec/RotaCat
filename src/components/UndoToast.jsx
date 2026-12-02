// The post-action Undo toast, shared by the Weekend Planner and the roster.
// Dark in both themes (its own --color-toast-* colours), bottom of the screen, one line and an Undo. Clears the phone's
// bottom nav (54px of bar plus the home-indicator inset plus a gap, the
// same offset the FAB uses) and, when the page has its own bar down there
// (the roster's edit bar), sits above that too via `bottomClassName`.
// From md up it sits at the usual 16px, bottom left or centred as the
// page asks.
export default function UndoToast({
  label, onUndo, onDismiss, undoing = false,
  bottomClassName = 'bottom-[calc(70px+env(safe-area-inset-bottom))] md:bottom-4',
  align = 'center',
}) {
  const place = align === 'left'
    ? 'left-1/2 -translate-x-1/2 md:left-4 md:translate-x-0'
    : 'left-1/2 -translate-x-1/2'
  return (
    <div
      role="status"
      data-testid="undo-toast"
      className={`fixed ${bottomClassName} ${place} z-50 flex w-[calc(100vw-2rem)] items-center gap-3 rounded-lg border border-[rgb(var(--color-toast-edge)/0.55)] bg-[rgb(var(--color-toast-bg))] px-4 py-2.5 text-sm text-[rgb(var(--color-toast-ink))] shadow-lg md:w-auto md:max-w-md`}
    >
      <span className="min-w-0 flex-1">{label}</span>
      <button
        type="button"
        onClick={onUndo}
        disabled={undoing}
        className="min-h-[44px] flex-shrink-0 px-1 font-semibold text-[rgb(var(--color-toast-action))] hover:underline disabled:opacity-60 md:min-h-0"
      >
        {undoing ? 'Undoing…' : 'Undo'}
      </button>
      {/* The word, not an ×: a pale × all but disappeared on the toast at night. Muted like the message, beside the bolder Undo. */}
      <button type="button" onClick={onDismiss} className="min-h-[44px] flex-shrink-0 px-1 font-medium text-[rgb(var(--color-toast-muted))] hover:text-[rgb(var(--color-toast-ink))] md:min-h-0">Dismiss</button>
    </div>
  )
}
