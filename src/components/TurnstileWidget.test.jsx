import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DARK_THEME, LIGHT_THEME, THEME_STORAGE_KEY } from '../lib/themes'

// The real widget renders a Cloudflare-hosted iframe, so what we hand it is
// the only thing worth asserting. This stands in and reports it back.
const lastProps = { current: null }
vi.mock('@marsidev/react-turnstile', () => ({
  Turnstile: props => (lastProps.current = props,
    <div data-testid="turnstile" data-theme={props.options?.theme} data-size={props.options?.size} data-appearance={props.options?.appearance ?? 'unset'} />
  ),
}))

// Both modules come from the same freshly-reset graph: TurnstileWidget reads
// the theme through ThemeContext, and importing the two separately would hand
// it a different context instance than the provider under test.
async function renderAt(theme, widgetProps = {}) {
  localStorage.setItem(THEME_STORAGE_KEY, theme)
  const [{ ThemeProvider, useTheme }, { default: TurnstileWidget }] = await Promise.all([
    import('../context/ThemeContext'),
    import('./TurnstileWidget'),
  ])
  function Switcher() {
    const { setTheme } = useTheme()
    return <button type="button" onClick={() => setTheme(LIGHT_THEME)}>to light</button>
  }
  render(
    <ThemeProvider>
      <TurnstileWidget onVerify={() => {}} onExpire={() => {}} {...widgetProps} />
      <Switcher />
    </ThemeProvider>
  )
}

describe('TurnstileWidget', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'test-site-key')
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    localStorage.clear()
  })

  it('follows the app into the dark theme', async () => {
    // Turnstile's own "auto" keys off the OS, not the app, so it showed a
    // dark box on the light forms and would show a white one here.
    await renderAt(DARK_THEME)
    expect(screen.getByTestId('turnstile')).toHaveAttribute('data-theme', 'dark')
  })

  it('stays light on the light theme', async () => {
    await renderAt(LIGHT_THEME)
    expect(screen.getByTestId('turnstile')).toHaveAttribute('data-theme', 'light')
  })

  it('follows a theme switched while the form is open', async () => {
    const user = userEvent.setup()
    await renderAt(DARK_THEME)
    expect(screen.getByTestId('turnstile')).toHaveAttribute('data-theme', 'dark')
    await user.click(screen.getByRole('button', { name: 'to light' }))
    expect(screen.getByTestId('turnstile')).toHaveAttribute('data-theme', 'light')
  })

  it('still stretches to the width of the form', async () => {
    await renderAt(DARK_THEME)
    expect(screen.getByTestId('turnstile')).toHaveAttribute('data-size', 'flexible')
  })

  it('leaves the appearance alone unless asked, so the sign-in form shows the widget as before', async () => {
    await renderAt(LIGHT_THEME)
    expect(screen.getByTestId('turnstile')).toHaveAttribute('data-appearance', 'unset')
  })

  it('passes an interaction-only appearance and a compact size through for the auth modals', async () => {
    await renderAt(LIGHT_THEME, { appearance: 'interaction-only', size: 'compact' })
    expect(screen.getByTestId('turnstile')).toHaveAttribute('data-appearance', 'interaction-only')
    expect(screen.getByTestId('turnstile')).toHaveAttribute('data-size', 'compact')
  })

  it('renders nothing without a site key, rather than blocking the form', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '')
    vi.resetModules()
    await renderAt(LIGHT_THEME)
    expect(screen.queryByTestId('turnstile')).not.toBeInTheDocument()
  })

  it('says so when the check fails, and withdraws the notice once a token arrives', async () => {
    const onVerify = vi.fn()
    await renderAt(LIGHT_THEME, { onVerify })
    expect(screen.queryByRole('alert')).toBeNull()

    act(() => lastProps.current.onError('300030'))
    expect(screen.getByRole('alert')).toHaveTextContent(/security check could not finish/)
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()

    act(() => lastProps.current.onSuccess('token'))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(onVerify).toHaveBeenCalledWith('token')
  })

  it("says the check could not load when Cloudflare's script is blocked", async () => {
    await renderAt(LIGHT_THEME)
    act(() => lastProps.current.scriptOptions.onError())
    expect(screen.getByRole('alert')).toHaveTextContent(/security check could not load/)
  })

  it('hands the problem to the caller instead of drawing it when asked', async () => {
    const onProblem = vi.fn()
    await renderAt(LIGHT_THEME, { onProblem, externalNotice: true })
    act(() => lastProps.current.onError('300030'))
    expect(onProblem).toHaveBeenCalledWith('error')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('tells the caller about a problem and still draws the notice by default', async () => {
    const onProblem = vi.fn()
    await renderAt(LIGHT_THEME, { onProblem })
    act(() => lastProps.current.onError('300030'))
    expect(onProblem).toHaveBeenCalledWith('error')
    expect(screen.getByRole('alert')).toBeInTheDocument()
  })

  describe('a check that loads and then never answers', () => {
    beforeEach(() => vi.useFakeTimers())
    afterEach(() => vi.useRealTimers())

    it('gives up after 20 seconds', async () => {
      await renderAt(LIGHT_THEME)
      act(() => lastProps.current.onWidgetLoad('id'))
      act(() => vi.advanceTimersByTime(19000))
      expect(screen.queryByRole('alert')).toBeNull()
      act(() => vi.advanceTimersByTime(1500))
      expect(screen.getByRole('alert')).toHaveTextContent(/taking too long/)
    })

    it('does not give up once a token has arrived', async () => {
      await renderAt(LIGHT_THEME)
      act(() => lastProps.current.onWidgetLoad('id'))
      act(() => lastProps.current.onSuccess('token'))
      act(() => lastProps.current.onAfterInteractive())
      act(() => vi.advanceTimersByTime(60000))
      expect(screen.queryByRole('alert')).toBeNull()
    })

    it('does not give up while Cloudflare is waiting for the person', async () => {
      await renderAt(LIGHT_THEME)
      act(() => lastProps.current.onWidgetLoad('id'))
      act(() => lastProps.current.onBeforeInteractive())
      act(() => vi.advanceTimersByTime(60000))
      expect(screen.queryByRole('alert')).toBeNull()
    })
  })

  it('says the device is offline when it reports no connection', async () => {
    const spy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    await renderAt(LIGHT_THEME)
    act(() => lastProps.current.onError('300030'))
    expect(screen.getByRole('alert')).toHaveTextContent('You appear to be offline. Reconnect, then try again.')
    spy.mockReturnValue(true)
    act(() => { window.dispatchEvent(new Event('online')) })
    expect(screen.getByRole('alert')).toHaveTextContent(/security check could not finish/)
    spy.mockRestore()
  })
})
