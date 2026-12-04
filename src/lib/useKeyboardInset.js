import { useEffect, useState } from 'react'

// The part of the screen left above a phone's on-screen keyboard, as a style
// for a `fixed inset-0` overlay — or undefined while no keyboard is up.
// A bottom sheet is anchored to the bottom of the page, which is exactly
// where the keyboard opens: without this the sheet sits behind the keys and
// the browser shifts the whole page to bring the focused field into view.
// With it the overlay shrinks to the visible area, so the sheet rests on top
// of the keyboard and nothing behind it moves.
export function useKeyboardInset() {
  const [box, setBox] = useState(null)
  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null
    if (!vv) return undefined
    const update = () => {
      const covered = window.innerHeight - vv.height
      setBox(covered > 80 ? { top: vv.offsetTop, height: vv.height } : null)
    }
    update()
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    return () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
    }
  }, [])
  return box ? { top: box.top, height: box.height, bottom: 'auto' } : undefined
}
