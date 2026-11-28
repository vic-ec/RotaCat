import { describe, it, expect } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import CapacityLegend from './CapacityLegend'

describe('CapacityLegend', () => {
  it('names the month labels a doctor sees on the cards, then the day colours', () => {
    render(<CapacityLegend />)
    const legend = screen.getByTestId('capacity-legend')
    for (const label of ['Available', 'Limited', 'Some days full', 'Fully booked']) {
      expect(within(legend).getByText(label)).toBeInTheDocument()
    }
    expect(within(legend).getByText('At least one day full')).toBeInTheDocument()
    expect(within(legend).getByText('Nearly full')).toBeInTheDocument()
    expect(within(legend).queryByText('Capacity exceeded')).not.toBeInTheDocument()
  })

  it('Special adds "Capacity exceeded" and counts each day colour', () => {
    render(<CapacityLegend special softCap={3} />)
    expect(screen.getByText('Capacity exceeded')).toBeInTheDocument()
    expect(screen.getByText('A day with more than 3 on leave')).toBeInTheDocument()
    expect(screen.getByText('0 on leave')).toBeInTheDocument()
    expect(screen.getByText('3 or more on leave')).toBeInTheDocument()
  })

  it('leaves the month labels out where no month chips show (admin, a month view)', () => {
    render(<CapacityLegend showMonths={false} />)
    expect(screen.queryByText('Fully booked')).not.toBeInTheDocument()
    expect(screen.getByText('Public holiday')).toBeInTheDocument()
  })
})
