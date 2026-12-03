import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within, fireEvent, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PageActionsMenu from './PageActionsMenu'
import { HOVER_OPEN_MS } from '../lib/useHoverOpen'

function renderMenu(items, overrides = {}) {
  return render(
    <PageActionsMenu
      items={items}
      trigger={onClick => <button type="button" onClick={onClick}>More</button>}
      {...overrides}
    />
  )
}

const SIZE_ITEMS = [
  { key: 'size', label: 'Font size', value: 'md', onSelect: vi.fn(),
    options: [{ key: 'sm', label: 'Small' }, { key: 'md', label: 'Medium' }, { key: 'lg', label: 'Large' }] },
  { key: 'log', label: 'Review log', onClick: vi.fn() },
]

// jsdom has no matchMedia, so useIsDesktop reports desktop: this block is
// the dropdown. The phone block below mocks matchMedia to narrow.
describe('PageActionsMenu (desktop dropdown)', () => {
  it('renders nothing at all when items is empty', () => {
    const { container } = renderMenu([])
    expect(container).toBeEmptyDOMElement()
  })

  it('renders nothing at all when items is not passed', () => {
    const { container } = render(<PageActionsMenu trigger={onClick => <button onClick={onClick}>More</button>} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('opens a dropdown menu on click (no dialog), runs an item and closes', async () => {
    const onCopy = vi.fn()
    const user = userEvent.setup()
    renderMenu([{ key: 'copy', label: 'Copy month', onClick: onCopy }])

    await user.click(screen.getByRole('button', { name: 'More' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    const menu = screen.getByRole('menu', { name: 'More actions' })
    await user.click(within(menu).getByRole('menuitem', { name: 'Copy month' }))

    expect(onCopy).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('clicking the trigger again, clicking outside, or Escape closes it', async () => {
    const user = userEvent.setup()
    renderMenu([{ key: 'a', label: 'A', onClick: vi.fn() }])
    const trigger = screen.getByRole('button', { name: 'More' })

    await user.click(trigger)
    expect(screen.getByRole('menu')).toBeInTheDocument()
    await user.click(trigger)
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()

    await user.click(trigger)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()

    await user.click(trigger)
    await user.click(document.body)
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('a submenu row flies out beside the menu on click, ticks the current value, and picking closes everything', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    renderMenu([{ ...SIZE_ITEMS[0], onSelect }, SIZE_ITEMS[1]])

    await user.click(screen.getByRole('button', { name: 'More' }))
    const menu = screen.getByRole('menu', { name: 'More actions' })
    const row = within(menu).getByRole('menuitem', { name: /Font size/ })
    expect(row).toHaveTextContent('Medium')
    expect(row).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('menu', { name: 'Font size' })).toBeNull()

    await user.click(row)
    // The parent list stays put; the options appear in a second menu beside it.
    expect(screen.getAllByRole('menu')).toHaveLength(2)
    expect(within(menu).getByRole('menuitem', { name: 'Review log' })).toBeInTheDocument()
    const sub = screen.getByRole('menu', { name: 'Font size' })
    expect(within(sub).getByRole('menuitemradio', { name: 'Medium' })).toHaveAttribute('aria-checked', 'true')
    expect(within(sub).getByRole('menuitemradio', { name: 'Large' })).toHaveAttribute('aria-checked', 'false')

    // Clicking the row again folds the flyout away without choosing.
    await user.click(row)
    expect(screen.queryByRole('menu', { name: 'Font size' })).toBeNull()
    expect(onSelect).not.toHaveBeenCalled()

    await user.click(row)
    await user.click(within(screen.getByRole('menu', { name: 'Font size' })).getByRole('menuitemradio', { name: 'Large' }))
    expect(onSelect).toHaveBeenCalledWith('lg')
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  })

  it('a mouse resting on a submenu row opens its flyout after a short delay; resting on a plain row closes it', async () => {
    vi.useFakeTimers()
    try {
      renderMenu(SIZE_ITEMS)
      fireEvent.click(screen.getByRole('button', { name: 'More' }))
      const row = screen.getByRole('menuitem', { name: /Font size/ })

      fireEvent.pointerEnter(row, { pointerType: 'mouse' })
      expect(screen.queryByRole('menu', { name: 'Font size' })).toBeNull()
      act(() => { vi.advanceTimersByTime(HOVER_OPEN_MS) })
      expect(screen.getByRole('menu', { name: 'Font size' })).toBeInTheDocument()

      fireEvent.pointerEnter(screen.getByRole('menuitem', { name: 'Review log' }), { pointerType: 'mouse' })
      act(() => { vi.advanceTimersByTime(HOVER_OPEN_MS) })
      expect(screen.queryByRole('menu', { name: 'Font size' })).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('leaving a submenu row before the delay cancels the hover open, and a touch never hovers', () => {
    vi.useFakeTimers()
    try {
      renderMenu(SIZE_ITEMS)
      fireEvent.click(screen.getByRole('button', { name: 'More' }))
      const row = screen.getByRole('menuitem', { name: /Font size/ })

      fireEvent.pointerEnter(row, { pointerType: 'mouse' })
      fireEvent.pointerLeave(row, { pointerType: 'mouse' })
      act(() => { vi.advanceTimersByTime(HOVER_OPEN_MS * 2) })
      expect(screen.queryByRole('menu', { name: 'Font size' })).toBeNull()

      fireEvent.pointerEnter(row, { pointerType: 'touch' })
      act(() => { vi.advanceTimersByTime(HOVER_OPEN_MS * 2) })
      expect(screen.queryByRole('menu', { name: 'Font size' })).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('disables an item per its own disabled flag, without disabling the rest', async () => {
    const user = userEvent.setup()
    renderMenu([
      { key: 'a', label: 'Item A', disabled: true, onClick: vi.fn() },
      { key: 'b', label: 'Item B', onClick: vi.fn() },
    ])
    await user.click(screen.getByRole('button', { name: 'More' }))
    expect(screen.getByRole('menuitem', { name: 'Item A' })).toBeDisabled()
    expect(screen.getByRole('menuitem', { name: 'Item B' })).not.toBeDisabled()
  })

  it('splits items into separate groups at a \'divider\' entry', async () => {
    const user = userEvent.setup()
    renderMenu([
      { key: 'a', label: 'Item A', onClick: vi.fn() },
      'divider',
      { key: 'c', label: 'Item C', onClick: vi.fn() },
    ])
    await user.click(screen.getByRole('button', { name: 'More' }))
    const groups = screen.getByRole('menu').children
    expect(groups).toHaveLength(2)
    expect(within(groups[0]).getByRole('menuitem', { name: 'Item A' })).toBeInTheDocument()
    expect(within(groups[1]).getByRole('menuitem', { name: 'Item C' })).toBeInTheDocument()
    expect(groups[1]).toHaveClass('border-t')
  })

  it('presentation="sheet" keeps the bottom sheet even at desktop width', async () => {
    const user = userEvent.setup()
    renderMenu([{ key: 'a', label: 'A', onClick: vi.fn() }], { presentation: 'sheet' })
    await user.click(screen.getByRole('button', { name: 'More' }))
    expect(screen.getByRole('dialog', { name: 'More actions' })).toBeInTheDocument()
  })
})

describe('PageActionsMenu (phone sheet)', () => {
  beforeEach(() => {
    window.matchMedia = vi.fn().mockImplementation(query => ({
      matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(),
    }))
  })
  afterEach(() => { delete window.matchMedia })

  it('opens a sheet listing every item, and calls its onClick then closes on tap', async () => {
    const onCopy = vi.fn()
    const user = userEvent.setup()
    renderMenu([{ key: 'copy', label: 'Copy month', onClick: onCopy }])

    await user.click(screen.getByRole('button', { name: 'More' }))
    const menu = screen.getByRole('dialog', { name: 'More actions' })
    await user.click(within(menu).getByRole('button', { name: 'Copy month' }))

    expect(onCopy).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('opens a submenu item in place, ticks the current value, and picks from it', async () => {
    const onSelect = vi.fn()
    const user = userEvent.setup()
    renderMenu([{ ...SIZE_ITEMS[0], onSelect }, SIZE_ITEMS[1]])

    await user.click(screen.getByRole('button', { name: 'More' }))
    const menu = screen.getByRole('dialog', { name: 'More actions' })
    expect(within(menu).getByRole('button', { name: /Font size/ })).toHaveTextContent('Medium')
    expect(within(menu).queryByRole('button', { name: 'Small' })).toBeNull()

    // Opening it swaps this sheet's body rather than stacking a second one.
    await user.click(within(menu).getByRole('button', { name: /Font size/ }))
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    const sub = screen.getByRole('dialog', { name: 'Font size' })
    expect(within(sub).queryByRole('button', { name: 'Review log' })).toBeNull()

    await user.click(within(sub).getByRole('button', { name: 'Back' }))
    expect(onSelect).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: 'More actions' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Font size/ }))
    await user.click(within(screen.getByRole('dialog', { name: 'Font size' })).getByRole('button', { name: 'Large' }))
    expect(onSelect).toHaveBeenCalledWith('lg')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'More' }))
    expect(screen.getByRole('dialog', { name: 'More actions' })).toBeInTheDocument()
  })

  it('uses a custom title when given', async () => {
    const user = userEvent.setup()
    renderMenu([{ key: 'x', label: 'Do X', onClick: vi.fn() }], { title: 'Custom actions' })
    await user.click(screen.getByRole('button', { name: 'More' }))
    expect(screen.getByRole('dialog', { name: 'Custom actions' })).toBeInTheDocument()
  })

  it('splits items into separate groups at a \'divider\' entry, rather than one flat list', async () => {
    const user = userEvent.setup()
    renderMenu([
      { key: 'a', label: 'Item A', onClick: vi.fn() },
      { key: 'b', label: 'Item B', onClick: vi.fn() },
      'divider',
      { key: 'c', label: 'Item C', onClick: vi.fn() },
    ])
    await user.click(screen.getByRole('button', { name: 'More' }))
    const menu = screen.getByRole('dialog')
    const groups = menu.querySelector('.divide-y').children
    expect(groups).toHaveLength(2)
    expect(within(groups[0]).getByRole('button', { name: 'Item A' })).toBeInTheDocument()
    expect(within(groups[1]).getByRole('button', { name: 'Item C' })).toBeInTheDocument()
  })
})
