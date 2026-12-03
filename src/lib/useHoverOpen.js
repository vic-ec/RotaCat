import { useEffect, useRef } from 'react'

// Opens something when a mouse rests on its trigger — the desktop half of
// "open on hover and/or click" for rows that lead to a submenu (the roster
// ⋮ menu's Font size / Show / Layout, the contact menus' Message / Call).
// Mouse only: a finger has no hover, and a pen's hover is too twitchy to
// be a request. The delay keeps a pointer crossing the row on its way to
// another from opening it, and leaving the row before the delay is up
// cancels the open. Click still works everywhere, so this is only ever a
// shortcut, never the only way in.
//
// Returns the two pointer handlers to spread onto the row. `onOpen` gets
// the row's element so a caller can anchor the submenu to it. Pass
// `onOpen` as null to turn hover off (a row with nothing to open).
export const HOVER_OPEN_MS = 150

export function useHoverOpen(onOpen, delay = HOVER_OPEN_MS) {
  const timer = useRef(null)
  const cancel = () => { if (timer.current) { clearTimeout(timer.current); timer.current = null } }
  useEffect(() => cancel, [])
  if (!onOpen) return {}
  return {
    onPointerEnter: e => {
      if (e.pointerType !== 'mouse') return
      const el = e.currentTarget
      cancel()
      timer.current = setTimeout(() => { timer.current = null; onOpen(el) }, delay)
    },
    onPointerLeave: cancel,
  }
}
