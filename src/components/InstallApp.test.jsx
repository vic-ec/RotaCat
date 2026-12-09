import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { InstallPromptCard } from './InstallApp'

const { state } = vi.hoisted(() => ({ state: { offer: true, dismissed: false, platform: 'ios' } }))
const dismissInstallPrompt = vi.fn(() => { state.dismissed = true })
vi.mock('../lib/installPrompt', async () => {
  const actual = await vi.importActual('../lib/installPrompt')
  return {
    ...actual,
    canOfferInstall: () => state.offer,
    isInstallPromptDismissed: () => state.dismissed,
    dismissInstallPrompt: (...args) => dismissInstallPrompt(...args),
    installPlatform: () => state.platform,
    iosBrowser: () => 'safari',
  }
})

describe('InstallPromptCard', () => {
  beforeEach(() => { state.offer = true; state.dismissed = false; state.platform = 'ios'; dismissInstallPrompt.mockClear() })

  it('offers to install in a phone browser and shows the three taps', async () => {
    const user = userEvent.setup()
    render(<InstallPromptCard />)
    expect(screen.getByTestId('install-prompt')).toHaveTextContent('Install RotaCat')
    await user.click(screen.getByRole('button', { name: 'Show me how' }))
    const dialog = await screen.findByRole('dialog', { name: 'Install RotaCat' })
    expect(dialog).toHaveTextContent('Add to Home Screen')
    expect(screen.getByTestId('install-steps').querySelectorAll('li')).toHaveLength(3)
    // An iPhone cannot be installed by a button.
    expect(screen.queryByRole('button', { name: 'Install' })).not.toBeInTheDocument()
  })

  it('goes away, and is remembered, when closed', async () => {
    const user = userEvent.setup()
    render(<InstallPromptCard />)
    await user.click(screen.getByRole('button', { name: 'Not now' }))
    expect(screen.queryByTestId('install-prompt')).not.toBeInTheDocument()
    expect(dismissInstallPrompt).toHaveBeenCalled()
  })

  it('is not shown once installed, on desktop, or while dismissed', () => {
    state.offer = false
    const { unmount } = render(<InstallPromptCard />)
    expect(screen.queryByTestId('install-prompt')).not.toBeInTheDocument()
    unmount()
    state.offer = true; state.dismissed = true
    render(<InstallPromptCard />)
    expect(screen.queryByTestId('install-prompt')).not.toBeInTheDocument()
  })
})
