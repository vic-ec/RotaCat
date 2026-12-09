import { describe, it, expect, vi, afterEach } from 'vitest'
import { render } from '@testing-library/react'
import { useBodyScrollLock, touchKeepsItsScroll } from './useBodyScrollLock'

function Locked() { useBodyScrollLock(true); return <div data-testid="sheet"><p>text</p></div> }
const touchScreen = on => { window.matchMedia = vi.fn(() => ({ matches: on })) }
const drag = target => {
  const event = new Event('touchmove', { bubbles: true, cancelable: true })
  event.touches = [{}]
  target.dispatchEvent(event)
  return event.defaultPrevented
}

describe('useBodyScrollLock', () => {
  afterEach(() => { delete window.matchMedia; document.body.innerHTML = '' })

  // Regression: restyling <html>/<body> detached the tab bar and + button
  // in the installed iPhone app, so they scrolled with the page.
  it('on a touch screen cancels the drag and restyles nothing', () => {
    touchScreen(true)
    const { getByTestId, unmount } = render(<Locked />)
    expect(document.body.style.overflow).toBe('')
    expect(document.body.style.position).toBe('')
    expect(document.documentElement.style.overflow).toBe('')
    expect(drag(getByTestId('sheet').firstChild)).toBe(true)
    unmount()
    // Released with the sheet.
    const loose = document.body.appendChild(document.createElement('p'))
    expect(drag(loose)).toBe(false)
  })

  it('leaves a scrolling area inside the sheet, and a pinch, alone', () => {
    touchScreen(true)
    const { getByTestId } = render(<Locked />)
    const list = getByTestId('sheet').appendChild(document.createElement('div'))
    list.style.overflowY = 'auto'
    Object.defineProperty(list, 'scrollHeight', { value: 500 })
    Object.defineProperty(list, 'clientHeight', { value: 100 })
    const row = list.appendChild(document.createElement('span'))
    expect(touchKeepsItsScroll(row)).toBe(true)
    expect(drag(row)).toBe(false)

    const pinch = new Event('touchmove', { bubbles: true, cancelable: true })
    pinch.touches = [{}, {}]
    getByTestId('sheet').dispatchEvent(pinch)
    expect(pinch.defaultPrevented).toBe(false)
  })

  it('with a mouse holds the page with overflow on body only, and puts it back', () => {
    touchScreen(false)
    const first = render(<Locked />)
    const second = render(<Locked />)
    expect(document.body.style.overflow).toBe('hidden')
    expect(document.documentElement.style.overflow).toBe('')
    first.unmount()
    // Still one overlay up.
    expect(document.body.style.overflow).toBe('hidden')
    second.unmount()
    expect(document.body.style.overflow).toBe('')
  })
})
