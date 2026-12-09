import { useEffect } from 'react'

// Stops the page behind a modal/sheet from scrolling while it's open.
//
// Without this, a touch drag that starts inside the sheet but over a
// non-scrolling child (a paragraph, a bordered info panel) scroll-chains
// straight through to the page underneath, so the list behind the Add
// staff form scrolled away under the finger. `overscroll-contain` on the
// sheet's own scroll container handles the "scrolled to the end, keep
// pulling" half of that; this handles the "this element never scrolls at
// all, so the gesture goes to the document" half.
//
// On a touch screen nothing on the page is restyled: a touchmove that did
// not start inside something scrollable is cancelled, and that is all.
// Both earlier ways moved or re-laid-out the document and an installed
// iPhone app paid for it each time:
//   - position:fixed on <body> shrank the screen by the home indicator's
//     strip (sheets at two heights, the tab bar coming back higher);
//   - overflow:hidden on <html> and <body> left the tab bar and the +
//     button detached afterwards, scrolling with the page instead of
//     staying put.
// With a mouse or trackpad there is no gesture to cancel, so the page is
// held with overflow:hidden on <body> alone, which desktop browsers
// handle without side effects.
//
// Ref-counted: two overlapping overlays (a modal opened from a slide-over)
// would otherwise have the inner one's unlock re-enable scrolling while
// the outer one is still up.
let lockCount = 0
let release = null

const isTouchScreen = () => {
  try { return Boolean(window.matchMedia?.('(pointer: coarse)').matches) } catch { return false }
}

// True when the touch began in something that scrolls by itself (a sheet's
// body, a dropdown's list, a wide table) or is dragged (a slider): those
// keep their gesture. Walks up to, not including, <body>.
export function touchKeepsItsScroll(target) {
  for (let el = target; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
    if (el.nodeType !== 1) continue
    if (el.matches?.('input[type="range"]')) return true
    const style = window.getComputedStyle(el)
    const scrollsY = (style.overflowY === 'auto' || style.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 1
    const scrollsX = (style.overflowX === 'auto' || style.overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 1
    if (scrollsY || scrollsX) return true
  }
  return false
}

function onTouchMove(event) {
  // Two fingers is a pinch-zoom, which is the reader's to keep.
  if (event.touches && event.touches.length > 1) return
  if (!touchKeepsItsScroll(event.target) && event.cancelable) event.preventDefault()
}

function lock() {
  if (lockCount++ > 0) return
  if (isTouchScreen()) {
    document.addEventListener('touchmove', onTouchMove, { passive: false })
    release = () => document.removeEventListener('touchmove', onTouchMove)
  } else {
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    release = () => { document.body.style.overflow = previous }
  }
}

function unlock() {
  if (--lockCount > 0) return
  lockCount = 0
  release?.()
  release = null
}

export function useBodyScrollLock(active = true) {
  useEffect(() => {
    if (!active) return undefined
    lock()
    return unlock
  }, [active])
}
