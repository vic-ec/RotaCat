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

describe('LeaveRulesPage expand all', () => {
  it('offers Expand all once every section is folded, and it opens them all', async () => {
    render(<LeaveRulesPage />)
    const headers = screen.getAllByRole('button', { expanded: true })
    for (const h of headers) await userEvent.click(h)
    const expandAll = screen.getByRole('button', { name: /Expand all/ })
    await userEvent.click(expandAll)
    expect(screen.getAllByRole('button', { expanded: true })).toHaveLength(headers.length)
    expect(screen.queryByRole('button', { name: /Expand all/ })).not.toBeInTheDocument()
  })
})
