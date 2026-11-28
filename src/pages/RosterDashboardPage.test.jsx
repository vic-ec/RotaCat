import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

let mockAuth = {}
vi.mock('../context/AuthContext', () => ({ useAuth: () => mockAuth }))
vi.mock('./RosterSummaryPage', () => ({ default: () => null }))
vi.mock('../components/GenerationRunsPanel', () => ({ default: () => null }))
vi.mock('../lib/rosterSummary', () => ({ fetchHoursFlags: vi.fn().mockResolvedValue(new Map()) }))

const { tables, calls } = vi.hoisted(() => ({ tables: {}, calls: [] }))
vi.mock('../lib/supabase', () => ({
  supabase: {
    rpc: (name, args) => { calls.push(['rpc', name, args]); return Promise.resolve({ data: null, error: null }) },
    from(table) {
      const builder = {
        select() { return builder },
        order() { return builder },
        in() { return builder },
        insert(rows) { calls.push(['insert', table, rows]); return builder },
        delete() { calls.push(['delete', table]); return builder },
        then(resolve) { return Promise.resolve({ data: tables[table] || [], error: null }).then(resolve) },
      }
      return builder
    },
  },
}))

import RosterDashboardPage from './RosterDashboardPage'

const ROSTERS = [
  { id: 'nov', year: 2026, month: 11, status: 'published', published_at: '2026-11-19T08:00:00Z', updated_at: '2026-11-19T08:00:00Z', deleted_at: null },
  { id: 'oct', year: 2026, month: 10, status: 'published', published_at: '2026-10-20T08:00:00Z', updated_at: '2026-10-20T08:00:00Z', deleted_at: null },
]

function renderPage() {
  return render(<MemoryRouter><RosterDashboardPage /></MemoryRouter>)
}

describe('RosterDashboardPage archive', () => {
  beforeEach(() => {
    calls.length = 0
    for (const k of Object.keys(tables)) delete tables[k]
    tables.roster_months = ROSTERS
  })

  it('a non-admin sees the months they archived in Archive, not Published', async () => {
    mockAuth = { isAdmin: false, isLocum: false }
    tables.roster_month_personal_archives = [{ roster_month_id: 'oct', archived_at: '2026-11-27T10:00:00Z' }]
    renderPage()
    expect((await screen.findAllByText('November 2026')).length).toBeGreaterThan(0)
    expect(screen.queryAllByText('October 2026')).toHaveLength(0)
    await userEvent.click(screen.getAllByRole('button', { name: 'Archive' })[0])
    expect((await screen.findAllByText('October 2026')).length).toBeGreaterThan(0)
  })

  it('a non-admin archives for themselves (personal rows), never through the admin RPC', async () => {
    mockAuth = { isAdmin: false, isLocum: false }
    renderPage()
    await screen.findAllByText('November 2026')
    await userEvent.click(screen.getAllByRole('checkbox', { name: 'Select November 2026' })[0])
    await userEvent.click(screen.getAllByRole('button', { name: /^Archive \(1\)/ })[0])
    expect(calls).toContainEqual(['insert', 'roster_month_personal_archives', [{ roster_month_id: 'nov' }]])
    expect(calls.some(c => c[0] === 'rpc' && c[1] === 'set_roster_months_archived')).toBe(false)
  })
})
