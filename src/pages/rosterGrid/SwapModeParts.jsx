import { ArrowLeftRight, ThumbsUp, TriangleAlert, X } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { ActionSheet, ActionSheetButton } from '../../components/ActionSheet'
import { SwapRuleIcon } from '../../components/swaps/SwapRuleTags'
import { longDate, nameAndCategory, shiftTimes, surname } from '../../lib/swapRequests'
import { shortDate } from '../../lib/reviewLog'

const startOf = entry => shiftTimes(entry).slice(0, 5)

// The legend above the grid while choosing. No new colours: the teal
// outline and dimming only.
export function SwapLegend() {
  const box = 'inline-block h-3.5 w-5 rounded-sm border border-slate-line bg-canvas-raised'
  return (
    <ul className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted print:hidden" data-testid="swap-legend" aria-label="Swap mode key">
      <li className="flex items-center gap-1.5"><span className={`${box} bg-accent-tint ring-2 ring-accent`} aria-hidden="true" />You or chosen</li>
      <li className="flex items-center gap-1.5"><span className={box} aria-hidden="true" />Can swap</li>
      <li className="flex items-center gap-1.5"><span className={`${box} flex items-center justify-center`} aria-hidden="true"><TriangleAlert className="h-2.5 w-2.5" /></span>Needs admin</li>
      <li className="flex items-center gap-1.5"><span className={`${box} opacity-30`} aria-hidden="true" />Not available</li>
    </ul>
  )
}

// Phone: a bar in the Edit bar's place, above the tab bar.
export function SwapPhoneBar({ swap, onReview }) {
  const n = swap.chosen.size
  return (
    <div role="region" aria-label="Swapping" data-testid="swap-phone-bar" className="fixed inset-x-0 bottom-[calc(54px+var(--tabbar-safe))] z-[34] border-t border-slate-line bg-canvas-raised/95 px-3 py-2 backdrop-blur md:hidden">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-ink">Swapping {shortDate(swap.mine.date)} · {startOf(swap.mine)}</p>
          <p className="truncate text-xs text-ink-muted">{swap.loading ? 'Checking the roster…' : `${n} ${n === 1 ? 'shift' : 'shifts'} chosen`}</p>
        </div>
        <button type="button" onClick={swap.cancel} className="btn-secondary tap-44 h-[30px] px-2.5 text-sm">Cancel</button>
        <button type="button" onClick={onReview} disabled={n === 0} className="btn-primary tap-44 h-[30px] px-2.5 text-sm">Review</button>
      </div>
    </div>
  )
}

// Desktop: a bar under the page's toolbar.
export function SwapDesktopBar({ swap }) {
  return (
    <div role="region" aria-label="Swapping" data-testid="swap-desktop-bar" className="sticky top-[56px] z-[34] -mt-2 mb-3 hidden items-center gap-3 rounded-xl border border-slate-line bg-canvas-raised/95 px-3 py-1.5 shadow-raised backdrop-blur md:flex">
      <p className="min-w-0 flex-1 truncate text-sm text-ink">
        <span className="font-semibold">Choosing a shift to swap into</span>
        <span className="text-ink-muted"> — your shift: {shortDate(swap.mine.date)} {shiftTimes(swap.mine)} · click a lit shift, you can choose more than one</span>
      </p>
      <button type="button" onClick={swap.cancel} className="btn-secondary h-[30px] px-3 text-sm">Cancel</button>
    </div>
  )
}

// Desktop: "Your swap request", updated as shifts are chosen. Sends from
// here; there is no separate modal on a desktop.
export function SwapPanel({ swap, onSend }) {
  return (
    <aside aria-label="Your swap request" data-testid="swap-panel" className="fixed bottom-0 right-0 top-0 z-[36] hidden w-[340px] flex-col border-l border-slate-line bg-canvas-raised shadow-[-3px_0_10px_0_rgba(15,23,42,0.18)] md:flex print:hidden">
      <div className="border-b border-slate-line px-4 py-3">
        <h2 className="text-base font-semibold text-ink">Your swap request</h2>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-3">
        <div>
          <p className="label-text">Your shift</p>
          <p className="text-sm font-semibold text-ink">{longDate(swap.mine.date)}</p>
          <p className="text-xs text-ink-muted">{shiftTimes(swap.mine)}</p>
        </div>
        <div>
          <p className="label-text mb-1">Chosen shifts</p>
          {swap.loading && <p className="text-sm text-ink-muted">Checking the roster…</p>}
          {!swap.loading && swap.chosenList.length === 0 && (
            <p className="text-sm text-ink-muted">{swap.list?.candidates.length ? 'Click a lit shift on the roster.' : 'There is no shift you could swap this one for.'}</p>
          )}
          <ul className="space-y-1.5">
            {swap.chosenList.map(c => (
              <li key={c.target_entry_id} className="flex items-center gap-2 rounded-lg bg-canvas-cool px-2.5 py-1.5">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-ink">{shortDate(c.date)} · {shiftTimes(c)}</span>
                  <span className="block truncate text-xs text-ink-muted">{nameAndCategory(swap.people[c.target_id])} · {c.hours}h</span>
                </span>
                {c.tier === 'admin'
                  ? <SwapRuleIcon findings={c.findings} context="ask" who={{ viewerId: swap.mine?.profile_id, people: swap.people }} />
                  : <span role="img" aria-label="Swaps at once, no approval needed" title="Swaps at once" className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-success-bg text-success"><ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" /></span>}
                <button type="button" onClick={() => swap.toggle(c.target_entry_id)} aria-label={`Remove ${surname(swap.people[c.target_id])} ${shortDate(c.date)}`} className="btn-close h-7 w-7 flex-shrink-0 text-ink-muted">
                  <X className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <label htmlFor="swap-panel-reason" className="label-text">
            Reason (seen by the colleagues you ask and by admin)
            {swap.needReason && <span className="ml-1 font-normal text-ink-muted">· required, admin will need to approve</span>}
          </label>
          <textarea id="swap-panel-reason" rows={2} value={swap.reason} onChange={e => swap.setReason(e.target.value)} maxLength={500} className="input-field mt-1" />
        </div>
        <p className="rounded-lg bg-accent-tint px-3 py-2 text-xs text-accent-dark">The first to accept gets the request. The others are told it is filled.</p>
        {swap.error && <p role="alert" className="text-sm text-flagRed">{swap.error}</p>}
      </div>
      <div className="border-t border-slate-line px-4 py-3">
        <button type="button" onClick={onSend} disabled={!swap.canSend} className="btn-primary w-full justify-center">
          {swap.sending ? 'Sending…' : `Send to ${swap.askedPeople} ${swap.askedPeople === 1 ? 'person' : 'people'}`}
        </button>
      </div>
    </aside>
  )
}

// A doctor's tap on their own upcoming shift, outside Edit mode.
export function OwnShiftSheet({ prompt, onClose, onRequestSwap }) {
  const navigate = useNavigate()
  return (
    <ActionSheet title={`${shortDate(prompt.entry.date)} · ${prompt.times}`} onClose={onClose}>
      {prompt.requestId ? (
        <ActionSheetButton icon={<ArrowLeftRight className="h-4 w-4" aria-hidden="true" />} onClick={() => navigate(`/swaps?request=${prompt.requestId}`)}>
          View swap request
        </ActionSheetButton>
      ) : (
        <ActionSheetButton icon={<ArrowLeftRight className="h-4 w-4" aria-hidden="true" />} onClick={onRequestSwap}>
          Request swap
        </ActionSheetButton>
      )}
    </ActionSheet>
  )
}
