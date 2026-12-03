import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import RequestReviewDrawer from './RequestReviewDrawer'

let mockDesktop = false
vi.mock('../lib/useIsDesktop', () => ({ useIsDesktop: () => mockDesktop }))

describe('RequestReviewDrawer', () => {
  beforeEach(() => { mockDesktop = false })

  it('phone: a bottom sheet over a dimmed page', () => {
    render(<RequestReviewDrawer title="Annual leave request" onClose={() => {}}>Body</RequestReviewDrawer>)
    const dialog = screen.getByRole('dialog', { name: 'Annual leave request' })
    expect(dialog).toHaveClass('bottom-0', 'rounded-t-xl', 'max-h-[85vh]')
    expect(document.body.querySelector('.scrim')).not.toBeNull()
  })

  it('desktop: the right-hand panel, with no dimming', () => {
    mockDesktop = true
    render(<RequestReviewDrawer title="Annual leave request" onClose={() => {}}>Body</RequestReviewDrawer>)
    expect(screen.getByRole('dialog')).toHaveClass('right-0', 'w-[520px]')
    expect(document.body.querySelector('.scrim')).toBeNull()
  })
})
