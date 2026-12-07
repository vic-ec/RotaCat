import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import PendingApprovalReviewPage from './PendingApprovalReviewPage'

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ isAdmin: true }),
}))

const createNotification = vi.fn().mockResolvedValue({ error: null })
vi.mock('../lib/notifications', () => ({
  createNotification: (...args) => createNotification(...args),
}))

// Locums already on the roster under a name and mobile only.
const fetchOpenLocumContacts = vi.fn().mockResolvedValue([])
const linkLocumContact = vi.fn().mockResolvedValue(undefined)
vi.mock('../lib/locumCover', async () => {
  const actual = await vi.importActual('../lib/locumCover')
  return {
    ...actual,
    fetchOpenLocumContacts: (...a) => fetchOpenLocumContacts(...a),
    fetchContactShiftCounts: () => Promise.resolve(new Map([['c-1', 3]])),
    linkLocumContact: (...a) => linkLocumContact(...a),
  }
})

const { mockResponses, updateCalls, rpcCalls } = vi.hoisted(() => ({ mockResponses: {}, updateCalls: [], rpcCalls: [] }))
vi.mock('../lib/supabase', () => ({
  supabase: {
    auth: { getUser: () => Promise.resolve({ data: { user: { id: 'admin-1' } } }) },
    rpc(name, args) {
      rpcCalls.push({ name, args })
      return Promise.resolve(mockResponses[`rpc:${name}`] || { data: null, error: null })
    },
    from(table) {
      let method = null
      const builder = {
        select() { method = 'select'; return builder },
        update(patch) {
          method = 'update'
          updateCalls.push({ table, patch })
          return builder
        },
        upsert(patch) {
          method = 'upsert'
          updateCalls.push({ table, patch })
          return Promise.resolve({ data: null, error: null })
        },
        eq() { return builder },
        // Approving a Registrar checks intern_rotations for an existing block
        // (.select('id').eq(...).limit(1)) before adding one.
        limit() { return builder },
        insert(rows) {
          method = 'insert'
          updateCalls.push({ table, patch: rows })
          return builder
        },
        single() { return builder },
        then(resolve, reject) {
          const result = mockResponses[`${table}:${method}`] || { data: null, error: null }
          return Promise.resolve(result).then(resolve, reject)
        },
      }
      return builder
    },
  },
}))

const PENDING_PROFILE = {
  id: 'reg-1',
  name: 'Jordan',
  surname: 'Reyes',
  phone: '0821234567',
  role: 'doctor',
  category: '',
  contract_type: 'full',
  psych_subcategory: null,
  is_admin: false,
  is_approved: false,
  is_rejected: false,
  email_verified: true,
  created_at: '2026-07-29T09:29:00.000Z',
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/staff/pending/reg-1']}>
      <Routes>
        <Route path="/staff/pending/:id" element={<PendingApprovalReviewPage />} />
      </Routes>
    </MemoryRouter>
  )
}

describe('PendingApprovalReviewPage', () => {
  beforeEach(() => {
    createNotification.mockClear()
    updateCalls.length = 0
    rpcCalls.length = 0
    for (const key of Object.keys(mockResponses)) delete mockResponses[key]
    mockResponses['profiles:select'] = { data: PENDING_PROFILE, error: null }
    mockResponses['rpc:get_staff_emails'] = { data: [{ id: 'reg-1', email: 'jordan.reyes@rotacat-test.local' }], error: null }
    mockResponses['profiles:update'] = { data: null, error: null }
    fetchOpenLocumContacts.mockReset().mockResolvedValue([])
    linkLocumContact.mockReset().mockResolvedValue(undefined)
  })

  describe('a locum registering who is already on the roster by name and mobile', () => {
    const CONTACT = { id: 'c-1', name: 'Jordan', surname: 'Reyes', phone: '+27 82 123 4567' }
    beforeEach(() => {
      mockResponses['profiles:select'] = { data: { ...PENDING_PROFILE, role: 'locum' }, error: null }
      fetchOpenLocumContacts.mockResolvedValue([CONTACT])
    })

    it('the match on mobile is shown, and approving moves their shifts onto the account', async () => {
      const user = userEvent.setup()
      renderPage()
      expect(await screen.findByTestId('locum-match')).toHaveTextContent('matches Jordan Reyes')
      expect(screen.getByTestId('locum-match')).toHaveTextContent('3 shifts')
      await user.click(screen.getByRole('button', { name: 'Approve' }))
      await waitFor(() => expect(linkLocumContact).toHaveBeenCalledWith({ contactId: 'c-1', profileId: 'reg-1' }))
    })

    it('unticking "same person" approves without touching the roster', async () => {
      const user = userEvent.setup()
      renderPage()
      await user.click(await screen.findByRole('checkbox', { name: /Same person/ }))
      await user.click(screen.getByRole('button', { name: 'Approve' }))
      await waitFor(() => expect(updateCalls.some(c => c.table === 'profiles' && c.patch.is_approved === true)).toBe(true))
      expect(linkLocumContact).not.toHaveBeenCalled()
    })

    it('a different mobile number is no match', async () => {
      fetchOpenLocumContacts.mockResolvedValue([{ ...CONTACT, phone: '0839998888' }])
      renderPage()
      await screen.findByRole('button', { name: 'Approve' })
      expect(screen.queryByTestId('locum-match')).not.toBeInTheDocument()
    })
  })

  // A doctor with a staff account set up before they had a login registers
  // an account of their own (migration 20261203100000_merge_staff_account).
  describe('a registrant who already has a never-used staff account', () => {
    const EXISTING = { id: 'old-1', name: 'Jordan', surname: 'Reyes', role: 'doctor', category: 'MO', email: 'jordan.placeholder@rotacat-test.local', shift_count: 42, leave_count: 3 }
    const merges = () => rpcCalls.filter(c => c.name === 'merge_staff_account')

    it('an exact name match is pre-picked, and approving merges instead of approving afresh', async () => {
      mockResponses['rpc:staff_merge_candidates'] = { data: [EXISTING], error: null }
      const user = userEvent.setup()
      renderPage()
      const section = await screen.findByTestId('account-merge')
      expect(section).toHaveTextContent('Same person as Jordan Reyes (Medical Officer)')
      expect(section).toHaveTextContent('42 roster entries · 3 leave requests')
      expect(screen.getByRole('radio', { name: /Same person as Jordan Reyes/ })).toBeChecked()
      // The role/category form is replaced: those come from the existing account.
      expect(screen.getByTestId('merge-access-note')).toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: 'Approve' }))
      await waitFor(() => expect(merges()).toEqual([{ name: 'merge_staff_account', args: { p_from: 'old-1', p_into: 'reg-1' } }]))
      // The merge approves; the ordinary approval write must not also run.
      expect(updateCalls.some(c => c.patch.is_approved === true)).toBe(false)
      expect(updateCalls.some(c => c.table === 'annual_leave_balances')).toBe(false)
    })

    it('a shared surname alone is offered but never pre-picked', async () => {
      mockResponses['rpc:staff_merge_candidates'] = { data: [{ ...EXISTING, name: 'Philippa' }], error: null }
      renderPage()
      await screen.findByTestId('account-merge')
      expect(screen.getByRole('radio', { name: /A different person/ })).toBeChecked()
      expect(screen.queryByTestId('merge-access-note')).not.toBeInTheDocument()
    })

    it('choosing "a different person" approves as a new account, without merging', async () => {
      mockResponses['rpc:staff_merge_candidates'] = { data: [EXISTING], error: null }
      mockResponses['profiles:select'] = { data: { ...PENDING_PROFILE, category: 'MO' }, error: null }
      const user = userEvent.setup()
      renderPage()
      await user.click(await screen.findByRole('radio', { name: /A different person/ }))
      await user.click(screen.getByRole('button', { name: 'Approve' }))
      await waitFor(() => expect(updateCalls.some(c => c.table === 'profiles' && c.patch.is_approved === true)).toBe(true))
      expect(merges()).toEqual([])
    })

    it('a failed merge says nothing was changed and leaves the review open', async () => {
      mockResponses['rpc:staff_merge_candidates'] = { data: [EXISTING], error: null }
      mockResponses['rpc:merge_staff_account'] = { data: null, error: { message: 'boom' } }
      const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {})
      const user = userEvent.setup()
      renderPage()
      await screen.findByTestId('account-merge')
      await user.click(screen.getByRole('button', { name: 'Approve' }))
      await waitFor(() => expect(alertSpy).toHaveBeenCalledWith(expect.stringContaining('nothing was changed')))
      expect(updateCalls).toEqual([])
      alertSpy.mockRestore()
    })

    it('no matching account shows nothing', async () => {
      renderPage()
      await screen.findByRole('button', { name: 'Approve' })
      expect(screen.queryByTestId('account-merge')).not.toBeInTheDocument()
    })
  })

  it('a doctor registration is never matched to a roster locum, even on the same mobile', async () => {
    fetchOpenLocumContacts.mockResolvedValue([{ id: 'c-1', name: 'Jordan', surname: 'Reyes', phone: '0821234567' }])
    renderPage()
    await screen.findByRole('button', { name: 'Approve' })
    expect(screen.queryByTestId('locum-match')).not.toBeInTheDocument()
  })

  it('shows a status-led header, identity, and read-only submitted details by default', async () => {
    renderPage()

    expect(await screen.findByRole('heading', { name: 'Review account registration' })).toBeInTheDocument()
    expect(screen.getByText('Pending review')).toBeInTheDocument()
    expect(screen.getByText('Submitted 29-07-2026 · 09:29')).toBeInTheDocument()
    expect(screen.queryByText(/Back to Requests/)).not.toBeInTheDocument()

    // Identity: full name + assignment tag, no editable name inputs visible.
    expect(screen.getAllByText('Jordan Reyes').length).toBeGreaterThan(0)
    expect(screen.queryByLabelText('First name')).not.toBeInTheDocument()

    // Submitted details read-only rows.
    expect(screen.getByText('Full name')).toBeInTheDocument()
    expect(screen.getByText('Mobile')).toBeInTheDocument()
    expect(screen.getByText('Email')).toBeInTheDocument()
    expect(screen.getByText('jordan.reyes@rotacat-test.local')).toBeInTheDocument()
  })

  it('"Edit submitted details" reveals separate first-name/surname/mobile inputs', async () => {
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: 'Edit submitted details' }))
    expect(screen.getByLabelText('First name')).toHaveValue('Jordan')
    expect(screen.getByLabelText('Surname')).toHaveValue('Reyes')
    // Email always stays read-only, even in edit mode.
    expect(screen.queryByLabelText('Email')).not.toBeInTheDocument()
    expect(screen.getByText('jordan.reyes@rotacat-test.local')).toBeInTheDocument()
  })

  it('Cancel puts the submitted details back as they were', async () => {
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: 'Edit submitted details' }))
    await user.clear(screen.getByLabelText('First name'))
    await user.type(screen.getByLabelText('First name'), 'Jord')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByLabelText('First name')).not.toBeInTheDocument()
    expect(screen.getAllByText('Jordan Reyes').length).toBeGreaterThan(0)
    expect(screen.queryByText('Jord Reyes')).not.toBeInTheDocument()
  })

  it('disables Approve with a stated reason until role and category are both set', async () => {
    renderPage()

    const approveBtn = await screen.findByRole('button', { name: 'Approve' })
    expect(approveBtn).toBeDisabled()
    expect(screen.getByText('Select a role and clinical category to approve.')).toBeInTheDocument()
  })

  it('approves with the currently-selected role/category once complete, in a single mutation', async () => {
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: 'Clinical category' }))
    await user.click(await screen.findByRole('option', { name: 'Medical Officer' }))

    const approveBtn = screen.getByRole('button', { name: 'Approve' })
    expect(approveBtn).toBeEnabled()
    await user.click(approveBtn)

    await waitFor(() => expect(updateCalls.some(c => c.table === 'profiles' && c.patch.is_approved === true)).toBe(true))
    const approvalCall = updateCalls.find(c => c.table === 'profiles' && c.patch.is_approved === true)
    expect(approvalCall.patch).toMatchObject({
      role: 'doctor',
      category: 'MO',
      is_active: true,
      is_admin: false,
      approved_by: 'admin-1',
    })
  })

  it('shows both Active from/until for Intern, but only Active from for MO', async () => {
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: 'Clinical category' }))
    await user.click(await screen.findByRole('option', { name: 'Intern' }))
    expect(screen.getByLabelText('Active from')).toBeInTheDocument()
    expect(screen.getByLabelText('Active until')).toBeInTheDocument()

    // MO doesn't have the Rotations-page lifecycle a scheduled deactivation
    // is meant for, but a new MO hire can still start on a future date —
    // so Active from stays, only Active until drops away.
    await user.click(screen.getByRole('button', { name: 'Clinical category' }))
    await user.click(await screen.findByRole('option', { name: 'Medical Officer' }))
    expect(screen.getByLabelText('Active from')).toBeInTheDocument()
    expect(screen.queryByLabelText('Active until')).not.toBeInTheDocument()
  })

  it('a blank Active from approves immediately, same as today\'s behavior', async () => {
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: 'Clinical category' }))
    await user.click(await screen.findByRole('option', { name: 'Registrar' }))
    await user.click(screen.getByRole('button', { name: 'Approve' }))

    await waitFor(() => expect(updateCalls.some(c => c.patch?.is_approved === true)).toBe(true))
    const approvalCall = updateCalls.find(c => c.patch?.is_approved === true)
    expect(approvalCall.patch).toMatchObject({
      is_active: true, scheduled_active_date: null, scheduled_inactive_date: null,
    })
  })

  it('a future Active from starts the account inactive-but-scheduled', async () => {
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: 'Clinical category' }))
    await user.click(await screen.findByRole('option', { name: 'Registrar' }))
    await user.type(screen.getByLabelText('Active from'), '2099-01-15')
    await user.click(screen.getByRole('button', { name: 'Approve' }))

    await waitFor(() => expect(updateCalls.some(c => c.patch?.is_approved === true)).toBe(true))
    const approvalCall = updateCalls.find(c => c.patch?.is_approved === true)
    expect(approvalCall.patch).toMatchObject({
      is_active: false, scheduled_active_date: '2099-01-15', scheduled_inactive_date: null,
    })
  })

  it('Active until sets scheduled_inactive_date independently of Active from', async () => {
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: 'Clinical category' }))
    await user.click(await screen.findByRole('option', { name: 'Registrar' }))
    await user.type(screen.getByLabelText('Active until'), '2099-06-30')
    await user.click(screen.getByRole('button', { name: 'Approve' }))

    await waitFor(() => expect(updateCalls.some(c => c.patch?.is_approved === true)).toBe(true))
    const approvalCall = updateCalls.find(c => c.patch?.is_approved === true)
    expect(approvalCall.patch).toMatchObject({
      is_active: true, scheduled_active_date: null, scheduled_inactive_date: '2099-06-30',
    })
  })

  it('requires a confirmation step before approving with newly-granted admin access', async () => {
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: 'Clinical category' }))
    await user.click(await screen.findByRole('option', { name: 'Medical Officer' }))
    await user.click(screen.getByRole('checkbox', { name: 'Grant admin permissions' }))

    await user.click(screen.getByRole('button', { name: 'Approve' }))

    // Routine approval doesn't fire yet — the confirmation step must appear first.
    expect(updateCalls.some(c => c.patch?.is_approved === true)).toBe(false)
    expect(await screen.findByText(/Jordan Reyes.*administrator access/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(updateCalls.some(c => c.patch?.is_admin === true)).toBe(true))
  })

  it('flags a possible duplicate account using the already-fetched staff email list, with a link to review it', async () => {
    mockResponses['rpc:get_staff_emails'] = {
      data: [
        { id: 'reg-1', email: 'jordan.reyes@rotacat-test.local' },
        { id: 'existing-1', email: 'jordan.reyes@rotacat-test.local' },
      ],
      error: null,
    }
    renderPage()

    expect(await screen.findByText(/Possible duplicate/)).toBeInTheDocument()
    const link = screen.getByRole('link', { name: /Review existing account/ })
    expect(link).toHaveAttribute('href', '/account/existing-1')
  })

  it('shows a passing check when the email is unique and verified', async () => {
    renderPage()

    expect(await screen.findByText('Email address is verified')).toBeInTheDocument()
    expect(screen.getByText('Email address is not used by another account')).toBeInTheDocument()
  })

  it('rejecting opens a reason step, then rejects and notifies without touching roster/leave tables', async () => {
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: 'Reject…' }))
    await user.type(screen.getByLabelText(/Reason/), 'Could not verify registrar credentials')
    await user.click(screen.getByRole('button', { name: 'Reject' }))

    await waitFor(() => expect(updateCalls.some(c => c.patch?.is_rejected === true)).toBe(true))
    expect(createNotification).toHaveBeenCalledWith(expect.objectContaining({
      profileId: 'reg-1',
      type: 'account_rejected',
      body: expect.stringContaining('Could not verify registrar credentials'),
    }))
  })

  it('the back link navigates away without approving or rejecting', async () => {
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: /Pending approvals/ }))
    expect(updateCalls.length).toBe(0)
  })
})
