import { describe, it, expect, vi } from 'vitest'
import { createAppUpdater } from './appUpdate'

const MINE = { label: 'v1.10', sha: 'aaa', builtAt: '2026-12-01T10:00:00.000Z' }
const NEWER = { label: 'v1.11', sha: 'bbb', builtAt: '2026-12-02T10:00:00.000Z' }

function setup({ latest = NEWER } = {}) {
  let clock = 0
  const doc = new EventTarget()
  doc.visibilityState = 'visible'
  const win = { location: { reload: vi.fn() }, setTimeout: vi.fn(), setInterval: vi.fn() }
  const switchTo = vi.fn()
  const registration = { update: vi.fn() }
  let needRefresh
  const registerSW = opts => {
    needRefresh = opts.onNeedRefresh
    opts.onRegisteredSW('/sw.js', registration)
    return switchTo
  }
  const updater = createAppUpdater({
    win, doc, current: MINE, fetchLatest: async () => latest, now: () => clock,
  })
  updater.start(registerSW)
  return {
    updater, win, doc, switchTo, registration,
    downloaded: () => needRefresh(),
    wait: ms => { clock += ms },
    type: () => doc.dispatchEvent(new Event('input')),
    hide: () => { doc.visibilityState = 'hidden'; doc.dispatchEvent(new Event('visibilitychange')) },
  }
}

describe('createAppUpdater', () => {
  it('switches at once when the update is found just after opening', () => {
    const t = setup()
    t.downloaded()
    expect(t.switchTo).toHaveBeenCalledTimes(1)
  })

  it('waits while the page is in use, then switches on the move to another page', () => {
    const t = setup()
    t.wait(60000)
    t.downloaded()
    expect(t.switchTo).not.toHaveBeenCalled()
    expect(t.updater.getState().available).toBe(true)
    t.updater.noteNavigation()
    expect(t.switchTo).toHaveBeenCalledTimes(1)
  })

  it('switches in the background when nothing has been typed', () => {
    const t = setup()
    t.wait(60000)
    t.downloaded()
    t.hide()
    expect(t.switchTo).toHaveBeenCalledTimes(1)
  })

  it('never switches in the background over something typed', () => {
    const t = setup()
    t.wait(60000)
    t.type()
    t.downloaded()
    t.hide()
    expect(t.switchTo).not.toHaveBeenCalled()
    // ...until the user leaves that page.
    t.updater.noteNavigation()
    expect(t.switchTo).toHaveBeenCalledTimes(1)
  })

  it('does not switch just after opening if something was already typed', () => {
    const t = setup()
    t.type()
    t.downloaded()
    expect(t.switchTo).not.toHaveBeenCalled()
  })

  it('"Update now" switches even over something typed', () => {
    const t = setup()
    t.wait(60000)
    t.type()
    t.downloaded()
    t.updater.applyNow()
    expect(t.switchTo).toHaveBeenCalledTimes(1)
  })

  it('"Update now" before the download has landed fetches it, then switches', async () => {
    const t = setup()
    t.wait(60000)
    await t.updater.applyNow()
    expect(t.registration.update).toHaveBeenCalled()
    expect(t.switchTo).not.toHaveBeenCalled()
    t.downloaded()
    expect(t.switchTo).toHaveBeenCalledTimes(1)
  })

  it('check() reports a newer version on the server', async () => {
    const t = setup()
    const state = await t.updater.check()
    expect(state.available).toBe(true)
    expect(state.latest.label).toBe('v1.11')
    expect(t.registration.update).toHaveBeenCalled()
  })

  it('check() reports up to date when the server has this version', async () => {
    const t = setup({ latest: MINE })
    const state = await t.updater.check()
    expect(state.available).toBe(false)
  })
})
