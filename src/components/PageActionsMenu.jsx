import { useCallback, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronRight } from 'lucide-react'
import { ActionSheet, ActionSheetButton } from './ActionSheet'
import { useIsDesktop } from '../lib/useIsDesktop'
import { useDismissablePopover } from '../lib/useDismissablePopover'
import { useHoverOpen } from '../lib/useHoverOpen'
import { computeAnchoredPosition, computeFlyoutBesidePosition } from '../lib/popoverPosition'

// Shared, optional "More actions" kebab — renders nothing at all when the
// caller has no items (Annual/Special have no bulk actions today, so they
// simply don't render this rather than getting an empty menu with nowhere
// to click). `items` is a flat list of either action descriptors
// ({ key, icon, label, danger, disabled, onClick }), a submenu descriptor
// ({ key, icon, label, value, options: [{ key, label }], onSelect }), or the
// string 'divider', which starts a new visually-separated group (e.g. Weekend's
// bulk Copy/Clear actions vs. its single Review log item) — a divider
// entry is a genuine `>` group break, not just another item boundary
// (every item already gets ActionSheet's own between-item line).
// `trigger` is a render-prop (`(onClick, open) => ReactNode`), same
// open-onClick convention as LegendSheet plus the open flag itself so a
// caller can reflect "this menu is currently open" in the trigger's own
// styling (e.g. an icon-only kebab button's selected/active state) —
// trigger content/styling stays fully caller-owned either way.
//
// A submenu item is one row showing its current value, which swaps the
// sheet's body for that item's options rather than opening a second sheet
// over the first — same move DateStepper's jump sheet makes when it swaps
// months for years, and on a phone a stacked sheet just buries the one
// underneath. Use it for a setting with three or four values (roster text
// size) instead of spending a row of the parent list on each: those rows
// read as actions, and a list of them says nothing about what they have in
// common. Picking a value closes the sheet, like every other row here.
//
// Two bodies, one menu: below md this is the bottom sheet above, with a
// submenu swapping the sheet's body. From md up (where the kebab sits on a
// toolbar row and the FAB is gone) it is a desktop menu instead — a
// dropdown anchored under the trigger, no scrim, closed by an outside
// click or Escape — and a submenu row flies out beside the row on hover
// (a mouse resting on it) or on click, as every desktop menu's submenu
// does. Same `items`, same callbacks; only the chrome follows the device.
// `presentation="sheet"` pins the bottom sheet whatever the width — for a
// trigger that only ever exists on a phone (FloatingActionMenu's More).
export default function PageActionsMenu({ title = 'More actions', items, trigger, presentation = 'auto' }) {
  const [open, setOpen] = useState(false)
  // The submenu item whose options are showing, if any. Cleared on close so
  // reopening the kebab always lands on the parent list.
  const [submenu, setSubmenu] = useState(null)
  const isDesktop = useIsDesktop(768) && presentation !== 'sheet'
  if (!items || items.length === 0) return null

  const groups = items.reduce((acc, item) => {
    if (item === 'divider') { acc.push([]); return acc }
    acc[acc.length - 1].push(item)
    return acc
  }, [[]])

  if (isDesktop) {
    return <DesktopMenu title={title} groups={groups} trigger={trigger} open={open} setOpen={setOpen} />
  }

  function close() {
    setOpen(false)
    setSubmenu(null)
  }

  return (
    <>
      {trigger(() => setOpen(true), open)}
      {open && submenu && (
        <ActionSheet title={submenu.label} onBack={() => setSubmenu(null)} onClose={close}>
          <div className="divide-y divide-slate-line">
            {submenu.options.map(option => (
              <ActionSheetButton
                key={option.key}
                icon={<Check className={`h-4 w-4 ${option.key === submenu.value ? 'text-accent' : 'invisible'}`} />}
                onClick={() => { submenu.onSelect(option.key); close() }}
              >
                {option.label}
              </ActionSheetButton>
            ))}
          </div>
        </ActionSheet>
      )}
      {open && !submenu && (
        <ActionSheet title={title} onClose={close}>
          {groups.map((group, i) => (
            <div key={i} className="divide-y divide-slate-line">
              {group.map(item => item.options ? (
                <ActionSheetButton
                  key={item.key}
                  icon={item.icon}
                  onClick={() => setSubmenu(item)}
                  trailing={
                    <span className="flex flex-shrink-0 items-center gap-1 text-ink-muted">
                      <span className="text-sm font-normal">{item.options.find(o => o.key === item.value)?.label}</span>
                      <ChevronRight className="h-4 w-4" />
                    </span>
                  }
                >
                  {item.label}
                </ActionSheetButton>
              ) : (
                <ActionSheetButton
                  key={item.key}
                  icon={item.icon}
                  danger={item.danger}
                  disabled={item.disabled}
                  onClick={() => { item.onClick(); close() }}
                >
                  {item.label}
                </ActionSheetButton>
              ))}
            </div>
          ))}
        </ActionSheet>
      )}
    </>
  )
}

// The desktop body. The trigger's `onClick` records the trigger's position
// (read from the click's own target — the render-prop gives us no ref) so
// the dropdown hangs under it with the shared anchored-popover math.
function DesktopMenu({ title, groups, trigger, open, setOpen }) {
  const [anchor, setAnchor] = useState(null)
  // The submenu item whose flyout is open, and the row it hangs off.
  const [flyout, setFlyout] = useState(null) // { item, rect } | null
  const menuRef = useRef(null)
  const flyoutRef = useRef(null)
  const close = useCallback(() => { setOpen(false); setFlyout(null) }, [setOpen])
  useDismissablePopover(open, close, menuRef, [flyoutRef])

  function onTriggerClick(e) {
    if (open) { close(); return }
    const el = e?.currentTarget ?? e?.target
    setAnchor(el?.getBoundingClientRect ? el.getBoundingClientRect() : null)
    setOpen(true)
  }

  const width = 240
  const positionStyle = anchor ? computeAnchoredPosition(anchor, width) : null

  return (
    <>
      {trigger(onTriggerClick, open)}
      {open && createPortal(
        <div
          ref={menuRef}
          role="menu"
          aria-label={title}
          style={{ ...(positionStyle || { top: 64, right: 16 }), width }}
          className="fixed z-50 overflow-hidden rounded-xl border border-edge bg-canvas-raised py-1 shadow-raised"
        >
          {groups.map((group, i) => (
            <div key={i} className={i > 0 ? 'mt-1 border-t border-slate-line pt-1' : ''}>
              {group.map(item => item.options ? (
                <SubmenuRow
                  key={item.key}
                  item={item}
                  expanded={flyout?.item.key === item.key}
                  onOpen={el => setFlyout({ item, rect: el.getBoundingClientRect() })}
                  onToggle={el => setFlyout(f => (f?.item.key === item.key ? null : { item, rect: el.getBoundingClientRect() }))}
                />
              ) : (
                <PlainRow key={item.key} item={item} onPick={() => { item.onClick(); close() }} onHover={() => setFlyout(null)} />
              ))}
            </div>
          ))}
        </div>,
        document.body
      )}
      {open && flyout && createPortal(
        <div
          ref={flyoutRef}
          role="menu"
          aria-label={flyout.item.label}
          style={{ ...computeFlyoutBesidePosition(flyout.rect, 200, flyout.item.options.length * 40 + 8), width: 200 }}
          className="fixed z-[55] overflow-hidden rounded-xl border border-edge bg-canvas-raised py-1 shadow-raised"
        >
          {flyout.item.options.map(option => (
            <button
              key={option.key}
              type="button"
              role="menuitemradio"
              aria-checked={option.key === flyout.item.value}
              onClick={() => { flyout.item.onSelect(option.key); close() }}
              className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm font-medium text-ink transition-colors hover:bg-canvas-sunken"
            >
              <Check className={`h-4 w-4 ${option.key === flyout.item.value ? 'text-accent' : 'invisible'}`} />
              {option.label}
            </button>
          ))}
        </div>,
        document.body
      )}
    </>
  )
}

// A row that leads to a flyout: shows the current value and a chevron,
// opens on hover (mouse, after a short rest) or on click (which also
// closes it again).
function SubmenuRow({ item, expanded, onOpen, onToggle }) {
  const hover = useHoverOpen(expanded ? null : onOpen)
  return (
    <button
      type="button"
      role="menuitem"
      aria-haspopup="menu"
      aria-expanded={expanded}
      onClick={e => onToggle(e.currentTarget)}
      {...hover}
      className={`flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm font-medium text-ink transition-colors hover:bg-canvas-sunken ${expanded ? 'bg-canvas-sunken' : ''}`}
    >
      {item.icon}
      <span className="min-w-0 flex-1 truncate">{item.label}</span>
      <span className="flex flex-shrink-0 items-center gap-1 text-ink-muted">
        <span className="text-sm font-normal">{item.options.find(o => o.key === item.value)?.label}</span>
        <ChevronRight className="h-4 w-4" />
      </span>
    </button>
  )
}

// A plain action row. Resting the mouse on it closes any open flyout, so
// moving down the list from Font size to Review log takes the flyout away
// the way a native menu would.
function PlainRow({ item, onPick, onHover }) {
  const hover = useHoverOpen(onHover)
  return (
    <button
      type="button"
      role="menuitem"
      disabled={item.disabled}
      onClick={onPick}
      {...hover}
      className={`flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
        item.danger ? 'text-flagRed hover:bg-flagRed-bg' : 'text-ink hover:bg-canvas-sunken'
      }`}
    >
      {item.icon}
      {item.label}
    </button>
  )
}
