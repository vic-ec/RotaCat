import { describe, it, expect } from 'vitest'
import { buildSwapHtml, buildSwapText, swapLink } from './email.ts'

const input = {
  firstName: 'Thandi', title: 'Swap request: Sat 19 Dec 08:00–20:00',
  body: 'Dlamini asks to swap their shift on Sat 19 Dec 08:00–20:00 for yours on Sun 20 Dec 08:00–20:00.',
  appUrl: 'https://rotacat.example/', requestId: 'abc-123',
}

describe('swap email', () => {
  it('links to the request on the Swaps page', () => {
    expect(swapLink(input.appUrl, input.requestId)).toBe('https://rotacat.example/swaps?request=abc-123')
    expect(swapLink(null, input.requestId)).toBeNull()
  })
  it('carries the heading, the sentence and the button', () => {
    const html = buildSwapHtml(input)
    expect(html).toContain('Swap request: Sat 19 Dec 08:00–20:00')
    expect(html).toContain('Hi Thandi,')
    expect(html).toContain('Open in RotaCat')
    expect(html).toContain('https://rotacat.example/swaps?request=abc-123')
  })
  it('shows the two shifts in a panel, and no line ends in a space', () => {
    const html = buildSwapHtml({ ...input, detail: [['You would give', 'Sun 20 Dec 2026 08:00–20:00'], ['You would get', 'Sat 19 Dec 2026 08:00–20:00']] })
    expect(html).toContain('You would give')
    expect(html).toContain('Sun 20 Dec 2026 08:00–20:00')
    expect(buildSwapText({ ...input, detail: [['You would give', 'Sun 20 Dec 2026']] })).toContain('You would give: Sun 20 Dec 2026')
    // A trailing space is what a mail app showed as "=20" around the button.
    for (const out of [html, buildSwapHtml(input)]) expect(out).not.toMatch(/[ \t]\n/)
  })
  it('escapes what people typed', () => {
    const html = buildSwapHtml({ ...input, body: 'Suggestion from admin: <b>try Tue</b>' })
    expect(html).not.toContain('<b>try Tue</b>')
  })
  it('has a plain-text twin, and leaves the button out without an app address', () => {
    expect(buildSwapText(input)).toContain('Open in RotaCat: https://rotacat.example/swaps?request=abc-123')
    expect(buildSwapHtml({ ...input, appUrl: null })).not.toContain('Open in RotaCat')
  })
})
