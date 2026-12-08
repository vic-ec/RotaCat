import { describe, it, expect } from 'vitest'
import {
  canOfferInstall, dismissInstallPrompt, installPlatform, iosBrowser, iosSteps, isInstallPromptDismissed, isStandalone, DISMISS_DAYS,
} from './installPrompt'

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
const win = (ua, { standalone = false, displayStandalone = false, touch = 0 } = {}) => ({
  navigator: { userAgent: ua, standalone, maxTouchPoints: touch },
  matchMedia: () => ({ matches: displayStandalone }),
})
const memory = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) } }

describe('installPrompt', () => {
  it('knows a phone browser from a desktop one', () => {
    expect(installPlatform({ userAgent: IPHONE })).toBe('ios')
    expect(installPlatform({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/126 Mobile' })).toBe('android')
    expect(installPlatform({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126' })).toBeNull()
    // An iPad that calls itself a Mac still has a touch screen.
    expect(installPlatform({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605', maxTouchPoints: 5 })).toBe('ios')
    expect(installPlatform({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605', maxTouchPoints: 0 })).toBeNull()
  })

  it('never offers to an app already on the home screen, or to a desktop', () => {
    expect(canOfferInstall(win(IPHONE))).toBe(true)
    expect(isStandalone(win(IPHONE, { standalone: true }))).toBe(true)
    expect(canOfferInstall(win(IPHONE, { standalone: true }))).toBe(false)
    expect(canOfferInstall(win(IPHONE, { displayStandalone: true }))).toBe(false)
    expect(canOfferInstall(win('Mozilla/5.0 (Windows NT 10.0) Chrome/126'))).toBe(false)
  })

  it('words the first step for the iPhone browser in use', () => {
    expect(iosBrowser(IPHONE)).toBe('safari')
    expect(iosBrowser(IPHONE.replace('Version/18.0', 'EdgiOS/126.0'))).toBe('edge')
    expect(iosBrowser(IPHONE.replace('Version/18.0', 'CriOS/126.0'))).toBe('chrome')
    expect(iosSteps('edge')[0]).toMatch(/menu button/)
    expect(iosSteps('safari')).toHaveLength(3)
    expect(iosSteps('safari')[1]).toBe('Choose “Add to Home Screen”.')
  })

  it('stays dismissed for a month, then comes back', () => {
    const storage = memory()
    const day = 24 * 60 * 60 * 1000
    expect(isInstallPromptDismissed(1000, storage)).toBe(false)
    dismissInstallPrompt(1000, storage)
    expect(isInstallPromptDismissed(1000 + (DISMISS_DAYS - 1) * day, storage)).toBe(true)
    expect(isInstallPromptDismissed(1000 + (DISMISS_DAYS + 1) * day, storage)).toBe(false)
  })
})
