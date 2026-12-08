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
// overflow:hidden on both <html> and <body>, which iOS has honoured since
// 16. The page used to be pinned with position:fixed on <body> instead, but
// in the installed app on an iPhone that shrank the screen by the home
// indicator's strip: sheets with this lock stopped short of the bottom
// (those without it didn't, so sheets sat at two heights) and the tab bar
// came back higher than it left. Nothing is moved now, so there is no
// scroll offset to put back either.
//
// Ref-counted: two overlapping overlays (a modal opened from a slide-over)
// would otherwise have the inner one's unlock re-enable scrolling while
// the outer one is still up.
let lockCount = 0
let restore = null

function lock() {
  if (lockCount++ > 0) return
  const { body, documentElement: html } = document
  restore = { body: body.style.overflow, html: html.style.overflow }
  body.style.overflow = 'hidden'
  html.style.overflow = 'hidden'
}

function unlock() {
  if (--lockCount > 0) return
  lockCount = 0
  if (!restore) return
  document.body.style.overflow = restore.body
  document.documentElement.style.overflow = restore.html
  restore = null
}

export function useBodyScrollLock(active = true) {
  useEffect(() => {
    if (!active) return undefined
    lock()
    return unlock
  }, [active])
}
