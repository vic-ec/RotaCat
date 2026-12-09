import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AboutSection from './AboutSection'

const { state } = vi.hoisted(() => ({ state: { standalone: false, platform: null } }))
vi.mock('../../lib/installPrompt', async () => {
  const actual = await vi.importActual('../../lib/installPrompt')
  return { ...actual, isStandalone: () => state.standalone, installPlatform: () => state.platform }
})
// One stable updater and state object, as the real one hands out.
vi.mock('../../lib/appUpdate', () => {
  const snapshot = { checking: false, available: false, applying: false, checkedAt: 1, latest: 'x' }
  const updater = { subscribe: () => () => {}, getState: () => snapshot, check: () => {}, applyNow: () => {} }
  return { appUpdater: () => updater }
})
vi.mock('../../lib/whatsNew', () => ({ UPDATES_PAGE_URL: 'https://example.test', fetchUpdates: () => Promise.resolve([]) }))

describe('AboutSection — Install the app', () => {
  beforeEach(() => { state.standalone = false; state.platform = null })

  it('is there on a computer too, with steps for a desktop browser', async () => {
    const user = userEvent.setup()
    render(<AboutSection />)
    await user.click(screen.getByRole('button', { name: 'Install the app' }))
    const dialog = await screen.findByRole('dialog', { name: 'Install RotaCat' })
    expect(dialog).toHaveTextContent('In Chrome or Edge')
    expect(dialog).toHaveTextContent('its own window')
  })

  it('shows the phone steps in a phone browser', async () => {
    state.platform = 'ios'
    const user = userEvent.setup()
    render(<AboutSection />)
    await user.click(screen.getByRole('button', { name: 'Install the app' }))
    expect(await screen.findByRole('dialog', { name: 'Install RotaCat' })).toHaveTextContent('Add to Home Screen')
  })

  it('says so, with nothing to press, in the installed app', () => {
    state.standalone = true
    render(<AboutSection />)
    expect(screen.getByTestId('install-row')).toHaveTextContent('Installed on this device')
    expect(screen.queryByRole('button', { name: 'Install the app' })).not.toBeInTheDocument()
  })
})
