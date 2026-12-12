import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import YearGlance, { MonthCalendar } from './YearGlance'

function days2026(year = 2026) {
  const out = []
  for (let d = new Date(year, 0, 1); d.getFullYear() === year; d.setDate(d.getDate() + 1)) {
    const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    out.push({ date, weekend: d.getDay() === 0 || d.getDay() === 6, leave: null, leaveGroup: null })
  }
  return out
}

describe('YearGlance on a phone', () => {
  it('a month row opens that month as a calendar to pick a day from, with the planner in its header', async () => {
    window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })
    const onSelect = vi.fn()
    // Another year than this one: January to December, each a row.
    render(<MemoryRouter><YearGlance days={days2026(2024)} year={2024} selectedDate={null} onSelect={onSelect} /></MemoryRouter>)
    expect(screen.queryByTestId('month-calendar')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /^December: no leave/ }))
    const cal = screen.getByTestId('month-calendar')
    expect(within(cal).getByRole('link', { name: /Annual planner/ })).toHaveAttribute('href', '/leave?tab=planners&sub=annual&month=2024-12')
    await userEvent.click(within(cal).getByRole('button', { name: '8 Dec' }))
    expect(onSelect).toHaveBeenCalledWith('2024-12-08')
    // One month at a time.
    await userEvent.click(screen.getByRole('button', { name: /^March: no leave/ }))
    expect(screen.getAllByTestId('month-calendar')).toHaveLength(1)
  })
})

describe('YearGlance: the current month', () => {
  it('names the current month in the accent', () => {
    window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })
    const now = new Date()
    const year = now.getFullYear()
    const days = []
    for (let d = new Date(year, 0, 1); d.getFullYear() === year; d.setDate(d.getDate() + 1)) {
      days.push({ date: `${year}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, weekend: false, leave: null, leaveGroup: null })
    }
    const { container } = render(<MemoryRouter><YearGlance days={days} year={year} selectedDate={null} onSelect={vi.fn()} /></MemoryRouter>)
    const marked = container.querySelectorAll('[data-current-month]')
    expect(marked).toHaveLength(1)
    // This year on a phone: the "This month" bar; another layout: the accent name.
    expect(marked[0].className).toMatch(/text-accent|sheen-divider/)
  })
})

describe('YearGlance on a phone, this year', () => {
  it('this month first (its calendar open), then Coming months, then Previous months folded', async () => {
    window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })
    const year = new Date().getFullYear()
    const month = new Date().getMonth()
    render(<MemoryRouter><YearGlance days={days2026(year)} year={year} selectedDate={null} onSelect={vi.fn()} /></MemoryRouter>)
    expect(within(screen.getByTestId('year-glance-this-month')).getByTestId('month-calendar')).toBeInTheDocument()
    if (month > 0) {
      const previous = screen.getByRole('region', { name: 'Previous months' })
      // Folded: no month rows until the bar is tapped; then newest first.
      expect(within(previous).queryAllByRole('button', { name: /no leave/ })).toHaveLength(0)
      await userEvent.click(within(previous).getByRole('button', { expanded: false }))
      const rows = within(previous).getAllByRole('button', { name: /no leave/ })
      expect(rows[0].getAttribute('aria-label')).toMatch(new RegExp(`^${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][month - 1]}:`))
    }
  })
})

describe('MonthCalendar: plain cells with one pill each', () => {
  const ST = c => ({ code: c, start_time: { WD_08: '08:00:00', WD_22: '22:00:00', WE_13: '13:00:00', WD_15: '15:00:00' }[c] })
  const dec = () => days2026(2026).filter(d => d.date.startsWith('2026-12'))
  it('shows Mo–Su, the shift start, a changed start with *, the leave code, OC, and nothing on a day off', () => {
    vi.setSystemTime(new Date(2026, 11, 8, 12, 0))
    const days = dec().map(d => {
      if (d.date === '2026-12-01') return { ...d, shift: { profile_id: 'me', shift_types: ST('WD_08') } }
      if (d.date === '2026-12-08') return { ...d, shift: { profile_id: 'me', shift_types: ST('WD_22') } }
      if (d.date === '2026-12-22') return { ...d, shift: { profile_id: 'me', start_time_override: '10:00:00', shift_types: ST('WD_15') } }
      // A shift they came off (held by someone else) shows nothing for them.
      if (d.date === '2026-12-02') return { ...d, shift: { profile_id: 'other', vacated_profile_id: 'me', shift_types: ST('WD_08') } }
      if (d.date === '2026-12-11') return { ...d, leave: { leave_type: 'annual' }, leaveGroup: 'annual', shift: { profile_id: 'me', shift_types: ST('WD_08') } }
      if (d.date === '2026-12-05') return { ...d, onCall: true }
      return d
    })
    render(<MemoryRouter><MonthCalendar year={2026} monthIndex={11} monthDays={days} onSelect={() => {}} profileId="me" /></MemoryRouter>)
    const cal = screen.getByTestId('month-calendar')
    expect(cal.textContent).toMatch(/MoTuWeThFrSaSu/)
    const cell = date => cal.querySelector(`[data-date="${date}"]`)
    expect(cell('2026-12-01').textContent).toBe('108h')
    expect(cell('2026-12-22').textContent).toBe('2210h*')
    expect(cell('2026-12-02').textContent).toBe('2')
    expect(cell('2026-12-11').textContent).toBe('11AL')
    expect(cell('2026-12-05').textContent).toBe('5OC')
    expect(cell('2026-12-03').textContent).toBe('3')
    // Today: the whole cell filled; other days plain.
    expect(cell('2026-12-08').className).toMatch(/bg-accent/)
    expect(cell('2026-12-08')).toHaveAttribute('aria-label', '8 Dec, 22h shift (today)')
    expect(cell('2026-12-09').className).toMatch(/bg-canvas-raised/)
    vi.useRealTimers()
  })
})

describe('YearGlance on a desktop: a row per month', () => {
  it('shows 12 rows of squares, the four totals as buttons ("–" for none), and every day off as an empty outlined square', async () => {
    window.matchMedia = vi.fn().mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })
    const totals = Array.from({ length: 12 }, (_, i) => ({ shifts: i === 2 ? 25 : 0, nights: i === 2 ? 10 : 0, leave: 0, sick: i === 2 ? 2 : 0 }))
    const onBreakdown = vi.fn()
    render(<MemoryRouter><YearGlance days={days2026(2024)} year={2024} selectedDate={null} onSelect={vi.fn()} totals={totals} onBreakdown={onBreakdown} /></MemoryRouter>)
    const rows = screen.getAllByTestId('month-row')
    expect(rows).toHaveLength(12)
    // February 2024: 29 squares.
    expect(rows[1].querySelectorAll('[data-date]')).toHaveLength(29)
    const march = rows[2]
    expect(within(march).getByRole('button', { name: 'March shifts breakdown' })).toHaveTextContent('25')
    expect(within(march).getByRole('button', { name: 'March leave breakdown' })).toHaveTextContent('–')
    await userEvent.click(within(march).getByRole('button', { name: 'March sick leave breakdown' }))
    expect(onBreakdown).toHaveBeenCalledWith(2, 'leave', expect.anything())
    // A free Saturday and a free Friday look the same: empty, outlined.
    const sat = march.querySelector('[data-date="2024-03-02"]').style
    const fri = march.querySelector('[data-date="2024-03-01"]').style
    expect(sat.cssText).toBe(fri.cssText)
    expect(fri.boxShadow).toContain('--square-off-line')
    // Another year: no month open until one is clicked; then its strip.
    expect(screen.queryByTestId('month-strip')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /^March: open/ }))
    expect(screen.getByTestId('month-strip-totals')).toHaveTextContent('25 shifts · 10 nights · 0 leave · 2 sick')
  })
})
