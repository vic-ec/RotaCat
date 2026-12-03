import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import BackToRequestLink from './BackToRequestLink'

function Probe() {
  const location = useLocation()
  return <p data-testid="probe">{location.pathname}{location.search}</p>
}

function renderAt(url) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/leave" element={<><BackToRequestLink /><Probe /></>} />
      </Routes>
    </MemoryRouter>
  )
}

describe('BackToRequestLink', () => {
  it('renders nothing on a visit that did not come from a request', () => {
    renderAt('/leave?tab=planners&sub=special')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('names the doctor and returns to Requests with that request open', async () => {
    const user = userEvent.setup()
    renderAt('/leave?tab=planners&sub=special&fromRequest=req-1&fromRequestName=Tayla')
    await user.click(screen.getByRole('button', { name: 'Back to Tayla’s request' }))
    expect(screen.getByTestId('probe')).toHaveTextContent('/leave?tab=requests&request=req-1')
  })

  it('falls back to "Back to request" without a name', () => {
    renderAt('/leave?tab=planners&fromRequest=req-1')
    expect(screen.getByRole('button', { name: 'Back to request' })).toBeInTheDocument()
  })
})
