// The one footer for the roster's shift menu and the steps it opens: two
// buttons of the same size, the action on the left and the way out (Cancel
// on the first menu, Back on every step after it) on the right, the same
// distance from the foot of the sheet on every step. A step with no action
// of its own keeps the right-hand button where it always is.
//
// `actionType="submit"` for a step that is a <form>; `actionVariant` picks
// the fill (primary, or danger for a step that takes someone off a shift).
const BUTTON = 'min-h-[44px] min-w-0 flex-1 basis-0 truncate whitespace-nowrap px-2 text-sm md:min-h-[36px]'

export default function SheetFooter({
  actionLabel = null, onAction, actionType = 'button', actionDisabled = false, actionVariant = 'primary',
  backLabel = 'Back', onBack, backDisabled = false,
}) {
  return (
    <div className="flex flex-shrink-0 flex-nowrap gap-2 border-t border-slate-line px-3 pb-1 pt-3" data-testid="sheet-footer">
      {actionLabel ? (
        <button
          type={actionType}
          onClick={actionType === 'submit' ? undefined : onAction}
          disabled={actionDisabled}
          className={`${actionVariant === 'danger' ? 'btn-danger' : 'btn-primary'} ${BUTTON}`}
        >
          {actionLabel}
        </button>
      ) : <span className="flex-1 basis-0" aria-hidden="true" />}
      <button type="button" onClick={onBack} disabled={backDisabled} className={`btn-secondary ${BUTTON}`}>{backLabel}</button>
    </div>
  )
}
