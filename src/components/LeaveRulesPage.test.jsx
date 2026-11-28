import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import LeaveRulesPage from './LeaveRulesPage'

describe('LeaveRulesPage', () => {
  it('each section header folds and opens its section', async () => {
    render(<LeaveRulesPage />)
    const header = screen.getByRole('button', { name: 'Annual Leave' })
    expect(header).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText(/22 days/)).toBeInTheDocument()
    await userEvent.click(header)
    expect(header).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText(/22 days/)).not.toBeInTheDocument()
    await userEvent.click(header)
    expect(screen.getByText(/22 days/)).toBeInTheDocument()
  })
})
