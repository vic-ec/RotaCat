import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import SectionBar from './SectionBar'

describe('SectionBar', () => {
  it('is one button across the whole bar, with the chevron after the label', async () => {
    const onToggle = vi.fn()
    render(<SectionBar label="Coming months" count={3} collapsed={false} onToggle={onToggle} />)
    const bar = screen.getByRole('button', { name: /Coming months/ })
    expect(bar).toHaveAttribute('aria-expanded', 'true')
    expect(bar).toHaveClass('sheen-divider')
    // The chevron is the bar's last child, at its right end.
    expect(bar.lastElementChild.querySelector('svg')).not.toBeNull()
    await userEvent.click(bar.lastElementChild)
    expect(onToggle).toHaveBeenCalledTimes(1)
  })
})
