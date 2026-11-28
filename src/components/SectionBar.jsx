import { ChevronDown } from 'lucide-react'

// Shared section header for wide, horizontally scrolling tables.
//
// The sheen bar spans the full table width and scrolls with it; only the
// label (name, count, chevron) is pinned to the left edge. Pinning the whole
// bar isn't an option: WebKit (Safari and every iPhone browser) draws the
// sheen gradient on a sticky element without its transparency, so bars
// showed as black and white streaks.
//
// The bar's own rounded left end (and its mint edge at night) scrolls off
// with the bar, though, so the pinned label redraws them: `.section-bar-cap`
// paints the rounded corner and the 4px gap around it in the colour behind
// the bar, plus the mint edge in night vision — solid colours only, so the
// WebKit problem doesn't come back. `surround` names that colour: 'canvas'
// for tables on the page ground, 'card' for tables inside a .card.
const SURROUND = {
  canvas: 'rgb(var(--color-canvas))',
  card: 'rgb(var(--color-card))',
}

// The whole bar is the button (as Staff List's group headers): a tap
// anywhere on it folds or opens the section, not only on the label. The
// chevron sits at the bar's right end, pinned to the visible right edge
// when a wide table has the bar's end scrolled off screen, so it stays in
// line with the page. In a table the row around it may carry the click
// instead (no onToggle): the button's click bubbles up to it.
export default function SectionBar({ label, count, collapsed, onToggle, surround = 'canvas', className = '' }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={!collapsed}
      title={collapsed ? 'Expand' : 'Collapse'}
      className={`sheen-divider !items-stretch !p-0 text-left transition-[filter] hover:brightness-110 active:brightness-110 ${className}`}
    >
      <span
        style={{ '--section-bar-surround': SURROUND[surround] ?? SURROUND.canvas }}
        className="section-bar-cap sticky left-1 inline-flex items-center py-1.5 pl-3 pr-2 uppercase"
      >
        <span>{label} <span className="divider-meta ml-1 normal-case font-normal">{count}</span></span>
      </span>
      <span className="sticky right-1 flex items-center pl-2 pr-3">
        <ChevronDown className={`divider-meta h-3 w-3 flex-shrink-0 transition-transform ${collapsed ? 'rotate-180' : ''}`} aria-hidden="true" />
      </span>
    </button>
  )
}
