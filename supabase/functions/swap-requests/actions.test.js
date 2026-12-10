import { describe, it, expect, beforeEach } from 'vitest'
import {
  ActionError, acceptRequest, approveRequest, cancelRequest, createRequest, declineRequest,
  listCandidates, rejectRequest, reviewRequest, systemEmail, updateTargets,
} from './actions.js'

// ── An in-memory stand-in for store.ts ───────────────────────────────────
// It keeps the same promises the database functions make: one open request
// per shift, one winner per request, and a swap applied only while both
// shifts are still held by the people the request names.
const T = (code, start, end, hours, night, rank) => ({ code, start_time: `${start}:00`, end_time: `${end}:00`, duration_hours: hours, is_night_shift: night, shift_rank: rank })
const shiftTypes = {
  WD_08: T('WD_08', '08:00', '18:00', 10, false, 1),
  WD_15: T('WD_15', '15:00', '01:00', 10, false, 3),
  WE_08: T('WE_08', '08:00', '20:00', 12, false, 1),
}
const constraints = {
  post_call_gap_hours: '46', min_days_off_per_month: '9', max_consecutive_day_shifts: '6', night_block_max: '3',
  forward_rotation_enforced: 'true', shift_rank_order: 'WD_08:1,WD_15:3,WE_08:1',
  min_hours_full_time: '0', max_hours_full_time: '246', swap_groups_enforced: 'true',
  registrar_teaching_day: '3', registrar_wednesday_hard_block: 'WD_12', registrar_wednesday_allowed_if_necessary: 'WD_08,WD_15,WD_22',
}
const P = (id, extra = {}) => ({ id, name: 'Dr', surname: id, role: 'doctor', category: 'MO', contract_type: 'full', swap_group: 'senior', is_active: true, is_approved: true, is_admin: false, ...extra })
const NOW = new Date('2026-12-01T08:00:00Z').getTime()

function makeStore() {
  const db = {
    profiles: {
      Dlamini: P('Dlamini'), Jacobs: P('Jacobs'), Naidoo: P('Naidoo'), Khumalo: P('Khumalo'),
      Intern: P('Intern', { category: 'Intern', swap_group: 'junior' }),
      Cons: P('Cons', { category: 'Consultant' }),
      Locum: P('Locum', { role: 'locum', category: null, swap_group: 'locum' }),
      Clerk: P('Clerk', { role: 'clerk', category: null }),
      Admin: P('Admin', { is_admin: true }),
    },
    months: { dec: { status: 'published' }, jan: { status: 'draft' } },
    entries: {},
    leave: [],
    requests: {},
    targets: {},
    changes: [],
    notifications: [],
    emails: [],
    seq: 0,
  }
  const entry = (id, profile_id, date, code = 'WD_08', extra = {}) => {
    db.entries[id] = { id, profile_id, date, shift_type_id: code, roster_month_id: 'dec', is_locum: false, counts_toward_contract_hours: true, extra_hours: 0, is_manual_override: false, ...extra }
  }
  entry('d15', 'Dlamini', '2026-12-15')
  entry('j17', 'Jacobs', '2026-12-17')
  entry('n18', 'Naidoo', '2026-12-18')
  entry('k21', 'Khumalo', '2026-12-21')
  entry('i17', 'Intern', '2026-12-17')
  entry('c17', 'Cons', '2026-12-17')
  entry('l17', 'Locum', '2026-12-17', 'WD_08', { is_locum: true })
  entry('paid', 'Jacobs', '2026-12-22', 'WD_08', { counts_toward_contract_hours: false })
  entry('draft', 'Jacobs', '2027-01-05', 'WD_08', { roster_month_id: 'jan' })
  entry('past', 'Jacobs', '2026-11-30')

  const withTargets = r => r && ({ ...r, targets: Object.values(db.targets).filter(t => t.swap_request_id === r.id).map(t => ({ ...t })) })
  const apply = (r, changedBy) => {
    const re = db.entries[r.requester_entry_id]
    const te = r.kind === 'swap' ? db.entries[r.target_entry_id] : null
    if (!re || re.profile_id !== r.requester_id || (r.kind === 'swap' && (!te || te.profile_id !== r.target_id))) {
      throw Object.assign(new Error('SWAP_STALE'), { code: 'stale' })
    }
    const batch = `batch${++db.seq}`
    for (const [e, to] of [[re, r.target_id], ...(te ? [[te, r.requester_id]] : [])]) {
      db.changes.push({ batch_id: batch, roster_entry_id: e.id, action: 'assign', reason: 'swap', note: 'Staff swap request', changed_by: changedBy, profile_id_before: e.profile_id, profile_id_after: to })
      e.profile_id = to
      e.is_manual_override = true
    }
    Object.assign(r, { status: 'completed', applied_batch_id: batch, applied_at: 'now' })
    return batch
  }
  const store = {
    db,
    log: () => {},
    async getRequest(id) { return withTargets(db.requests[id]) || null },
    async listSwapPool() {
      return Object.values(db.profiles).filter(p => p.role === 'doctor' && ['senior', 'junior'].includes(p.swap_group) && p.is_active && p.is_approved && p.category !== 'Consultant').map(p => p.id)
    },
    async lastPublishedDate() { return '2026-12-31' },
    async loadContext({ entryIds, profileIds, excludeRequestId, indexAll = false }) {
      const open = Object.values(db.requests).filter(r => r.id !== excludeRequestId && ['pending', 'awaiting_admin'].includes(r.status))
      return {
        entriesById: Object.fromEntries((indexAll ? Object.keys(db.entries).filter(id => entryIds.includes(id) || (profileIds.includes(db.entries[id].profile_id) && db.months[db.entries[id].roster_month_id]?.status === 'published')) : entryIds.filter(id => db.entries[id])).map(id => [id, { ...db.entries[id] }])),
        entries: Object.values(db.entries).filter(e => profileIds.includes(e.profile_id) && db.months[e.roster_month_id]?.status === 'published').map(e => ({ ...e })),
        shiftTypes, rosterMonths: db.months, leave: db.leave, profiles: db.profiles, constraints,
        publicHolidays: [], rotations: [],
        cover: {
          entries: Object.values(db.entries).filter(e => db.months[e.roster_month_id]?.status === 'published').map(e => ({ ...e })),
          seniorIds: Object.values(db.profiles).filter(p => p.role === 'doctor' && p.swap_group === 'senior' && p.category !== 'Consultant').map(p => p.id),
        },
        lockedEntryIds: open.flatMap(r => [r.requester_entry_id, r.status === 'awaiting_admin' ? r.target_entry_id : null]).filter(Boolean),
      }
    },
    async createRequest({ requesterId, entryId, kind, reason, expiresAt, targets }) {
      if (Object.values(db.requests).some(r => r.requester_entry_id === entryId && ['pending', 'awaiting_admin'].includes(r.status))) {
        throw Object.assign(new Error('duplicate'), { code: 'duplicate' })
      }
      const id = `r${++db.seq}`
      db.requests[id] = { id, requester_id: requesterId, requester_entry_id: entryId, kind, requester_notes: reason || null, expires_at: expiresAt, status: 'pending', target_id: null, target_entry_id: null, needs_admin: false }
      await store.addTargets(id, targets)
      return id
    },
    async addTargets(requestId, targets) {
      for (const t of targets) {
        const existing = Object.values(db.targets).find(x => x.swap_request_id === requestId && x.target_id === t.target_id && x.target_entry_id === t.target_entry_id)
        if (existing) { existing.status = 'pending'; continue }
        const id = `t${++db.seq}`
        db.targets[id] = { id, swap_request_id: requestId, target_id: t.target_id, target_entry_id: t.target_entry_id, status: 'pending', response_note: null }
      }
    },
    async commitAccept({ requestId, targetRowId, actorId, needsAdmin, adminReasons, note }) {
      const r = db.requests[requestId]
      const t = db.targets[targetRowId]
      if (!r) return { result: 'not_found' }
      if (!t || t.target_id !== actorId) return { result: 'not_yours' }
      if (t.status === 'accepted') return { result: 'already', status: r.status }
      if (r.status !== 'pending' || t.status !== 'pending') return { result: r.status === 'pending' ? 'closed' : 'filled', status: r.status }
      const snapshot = JSON.stringify([db.requests, db.targets])
      t.status = 'accepted'
      t.response_note = note || null
      for (const o of Object.values(db.targets)) if (o.swap_request_id === r.id && o.id !== t.id && o.status === 'pending') o.status = 'filled'
      Object.assign(r, { target_id: t.target_id, target_entry_id: t.target_entry_id, target_response_notes: note || null, needs_admin: needsAdmin, admin_reasons: adminReasons, status: needsAdmin ? 'awaiting_admin' : 'pending' })
      if (needsAdmin) return { result: 'awaiting_admin' }
      try {
        return { result: 'completed', batch_id: apply(r, actorId) }
      } catch (err) {
        // The database function rolls the whole accept back.
        const [requests, targets] = JSON.parse(snapshot)
        db.requests = requests
        db.targets = targets
        throw err
      }
    },
    async commitApprove({ requestId, adminId, note }) {
      const r = db.requests[requestId]
      if (!r) return { result: 'not_found' }
      if (r.status === 'completed') return { result: 'already', status: r.status }
      if (r.status !== 'awaiting_admin') return { result: 'closed', status: r.status }
      const batch = apply(r, adminId)
      Object.assign(r, { admin_approved_by: adminId, admin_notes: note || null })
      return { result: 'completed', batch_id: batch }
    },
    async updateRequest(id, patch, where) {
      const r = db.requests[id]
      if (!r || (where?.status && r.status !== where.status)) return false
      Object.assign(r, patch)
      return true
    },
    async updateTarget(id, patch, where) {
      const t = db.targets[id]
      if (!t || (where?.status && t.status !== where.status)) return false
      Object.assign(t, patch)
      return true
    },
    async updateTargetsOfRequest(requestId, patch, where) {
      for (const t of Object.values(db.targets)) if (t.swap_request_id === requestId && (!where?.status || t.status === where.status)) Object.assign(t, patch)
    },
    async listAdminIds() { return Object.values(db.profiles).filter(p => p.is_admin).map(p => p.id) },
    async notify(requestId, messages) { db.notifications.push(...messages.map(m => ({ ...m, requestId }))) },
    async email(requestId, messages) { db.emails.push(...messages.map(m => ({ ...m, requestId }))) },
  }
  return store
}

const as = (store, id) => ({ id, profile: store.db.profiles[id] })
const swapWith = (...pairs) => pairs.map(([target_id, target_entry_id]) => ({ target_id, target_entry_id }))
async function refusal(promise) {
  try {
    await promise
  } catch (err) {
    if (err instanceof ActionError) return err
    throw err
  }
  throw new Error('expected the action to be refused')
}
const sentTo = (list, type) => list.filter(m => m.type === type).map(m => m.to).sort()

let store
beforeEach(() => { store = makeStore() })

async function open(targets = swapWith(['Jacobs', 'j17']), extra = {}) {
  const { request_id } = await createRequest(store, as(store, 'Dlamini'), { entry_id: 'd15', kind: 'swap', targets, ...extra }, NOW)
  const rowOf = who => Object.values(store.db.targets).find(t => t.swap_request_id === request_id && t.target_id === who)
  return { id: request_id, rowOf }
}

// Cover-only requests can no longer be made, but older ones still exist:
// seeded straight into the store, as they were stored.
async function oldCover(store, targetIds) {
  const id = await store.createRequest({ requesterId: 'Dlamini', entryId: 'd15', kind: 'cover', reason: 'Family', expiresAt: null, targets: targetIds.map(t => ({ target_id: t, target_entry_id: null })) })
  return { request_id: id }
}

describe('create', () => {
  it('records the request, sets the expiry and tells each colleague in the app and by email', async () => {
    const { id } = await open(swapWith(['Jacobs', 'j17'], ['Naidoo', 'n18']))
    const r = store.db.requests[id]
    expect(r).toMatchObject({ status: 'pending', kind: 'swap', requester_id: 'Dlamini', requester_notes: null })
    expect(r.expires_at).toBe('2026-12-13T06:00:00.000Z')
    expect(sentTo(store.db.notifications, 'swap_requested')).toEqual(['Jacobs', 'Naidoo'])
    expect(sentTo(store.db.emails, 'swap_requested')).toEqual(['Jacobs', 'Naidoo'])
    expect(store.db.emails[0].title).toBe('Dr Dlamini asks to swap a shift with you')
    expect(store.db.notifications[0].body).toBe('Dr Dlamini asks to swap their shift on Tue 15 Dec 2026 08:00–18:00 for yours on Thu 17 Dec 2026 08:00–18:00. Open RotaCat to accept or decline this request. The first colleague to accept gets the swap.')
    expect(store.db.notifications[0].detail ?? store.db.emails[0].detail).toEqual([['You would give', 'Thu 17 Dec 2026 08:00–18:00'], ['You would get', 'Tue 15 Dec 2026 08:00–18:00']])
  })
  it('refuses a junior when the shift would be left without senior cover, and says so', async () => {
    const err = await refusal(open(swapWith(['Intern', 'i17'])))
    expect(err.status).toBe(422)
    expect(err.message).toBe('The shift on Tue 15 Dec (08:00) would be left without senior cover.')
    expect(Object.keys(store.db.requests)).toHaveLength(0)
  })
  it('lets a senior ask a junior when both shifts keep senior cover, and sends it to an administrator', async () => {
    store.db.entries.k15 = { ...store.db.entries.d15, id: 'k15', profile_id: 'Khumalo' }
    const list = await listCandidates(store, as(store, 'Dlamini'), { entry_id: 'd15', kind: 'swap' }, NOW)
    const row = list.candidates.find(c => c.target_entry_id === 'i17')
    expect(row).toMatchObject({ target_id: 'Intern', tier: 'admin' })
    expect(row.findings).toEqual([{ code: 'cross_group', tier: 'admin', doctorId: null, message: '' }])
    const res = await createRequest(store, as(store, 'Dlamini'), { entry_id: 'd15', kind: 'swap', targets: swapWith(['Intern', 'i17']), reason: 'Nobody else is free' }, NOW)
    expect(res.needs_admin).toBe(true)
  })
  it.each([
    ['a consultant', 'Cons', 'c17'],
    ['a locum', 'Locum', 'l17'],
  ])('refuses %s even when asked for directly, without saying why', async (_l, who, entryId) => {
    const err = await refusal(open(swapWith([who, entryId])))
    expect(err.status).toBe(422)
    expect(err.message).toBe(`Dr ${who} is not available for this swap.`)
    expect(Object.keys(store.db.requests)).toHaveLength(0)
  })
  it('refuses a draft month, a started shift and a paid locum shift', async () => {
    for (const entryId of ['draft', 'past', 'paid']) {
      expect((await refusal(open(swapWith(['Jacobs', entryId])))).status).toBe(422)
    }
  })
  it('refuses someone else\'s shift, a clerk, and a colleague who does not hold the shift named', async () => {
    expect((await refusal(createRequest(store, as(store, 'Jacobs'), { entry_id: 'd15', targets: swapWith(['Naidoo', 'n18']) }, NOW))).status).toBe(403)
    store.db.entries.cl = { ...store.db.entries.d15, id: 'cl', profile_id: 'Clerk' }
    const clerk = await refusal(createRequest(store, as(store, 'Clerk'), { entry_id: 'cl', targets: swapWith(['Jacobs', 'j17']) }, NOW))
    expect(clerk.message).toBe('Clerk is a clerk and cannot swap shifts.')
    expect((await refusal(open(swapWith(['Jacobs', 'n18'])))).status).toBe(422)
  })
  it('does not reveal a colleague\'s leave', async () => {
    store.db.leave.push({ profile_id: 'Jacobs', date_from: '2026-12-15', date_to: '2026-12-15' })
    expect((await refusal(open())).message).toBe('Dr Jacobs is not available for this swap.')
  })
  it('tells the requester when the problem is their own', async () => {
    store.db.leave.push({ profile_id: 'Dlamini', date_from: '2026-12-17', date_to: '2026-12-17' })
    expect((await refusal(open())).message).toBe('Dlamini is on approved leave on Thu 17 Dec.')
  })
  it('refuses cover only, and needs a reason for a needs-admin choice, not otherwise', async () => {
    const cover = { entry_id: 'd15', kind: 'cover', reason: 'Family event', targets: [{ target_id: 'Jacobs' }] }
    const refused = await refusal(createRequest(store, as(store, 'Dlamini'), cover, NOW))
    expect(refused.status).toBe(422)
    expect(refused.message).toMatch(/arranged with an administrator/)
    expect(Object.keys(store.db.requests)).toHaveLength(0)

    store = makeStore()
    // Jacobs would go late (Wed 16, 15:00) to early (Thu 17... they give that up) — use Khumalo: late on Mon 14, takes Tue 15 early.
    store.db.entries.k14 = { ...store.db.entries.k21, id: 'k14', date: '2026-12-14', shift_type_id: 'WD_15' }
    expect((await refusal(open(swapWith(['Khumalo', 'k21'])))).message).toMatch(/Give a reason/)
    expect((await open(swapWith(['Khumalo', 'k21']), { reason: 'Course' })).id).toBeTruthy()
  })
  it('allows one open request per shift', async () => {
    await open()
    expect((await refusal(open(swapWith(['Naidoo', 'n18'])))).message).toMatch(/already part of another swap request/)
    // And the database's own guard, should two requests race past the check.
    store.loadContext = (real => async args => ({ ...(await real(args)), lockedEntryIds: [] }))(store.loadContext)
    expect((await refusal(open(swapWith(['Naidoo', 'n18'])))).status).toBe(409)
  })
  it('refuses an empty or oversized list and asking oneself', async () => {
    expect((await refusal(open([]))).status).toBe(400)
    expect((await refusal(open(swapWith(['Dlamini', 'd15'])))).status).toBe(400)
    expect((await refusal(open(Array.from({ length: 21 }, (_, i) => ({ target_id: `x${i}`, target_entry_id: `e${i}` }))))).status).toBe(400)
  })
})

describe('accept', () => {
  it('clean: swaps both shifts at once, logs two rows under one batch, tells both doctors and admins', async () => {
    const { id, rowOf } = await open()
    store.db.notifications.length = 0
    store.db.emails.length = 0
    const res = await acceptRequest(store, as(store, 'Jacobs'), { request_id: id, note: 'Happy to' }, NOW)
    expect(res).toMatchObject({ status: 'completed', result: 'completed' })
    expect(store.db.entries.d15).toMatchObject({ profile_id: 'Jacobs', is_manual_override: true })
    expect(store.db.entries.j17.profile_id).toBe('Dlamini')
    expect(store.db.changes).toHaveLength(2)
    expect(new Set(store.db.changes.map(c => c.batch_id)).size).toBe(1)
    expect(store.db.changes.every(c => c.changed_by === 'Jacobs' && c.reason === 'swap' && c.action === 'assign')).toBe(true)
    expect(store.db.requests[id]).toMatchObject({ status: 'completed', target_id: 'Jacobs', target_entry_id: 'j17', target_response_notes: 'Happy to', needs_admin: false })
    expect(rowOf('Jacobs').status).toBe('accepted')
    expect(sentTo(store.db.notifications, 'swap_applied')).toEqual(['Admin', 'Dlamini', 'Jacobs'])
    // Admins are told in the app only.
    expect(sentTo(store.db.emails, 'swap_applied')).toEqual(['Dlamini', 'Jacobs'])
  })
  it('sent to three: the first acceptance wins, the other two are marked filled and told, a second acceptance is refused', async () => {
    const { id, rowOf } = await open(swapWith(['Jacobs', 'j17'], ['Naidoo', 'n18'], ['Khumalo', 'k21']))
    store.db.emails.length = 0
    await acceptRequest(store, as(store, 'Naidoo'), { request_id: id }, NOW)
    expect(rowOf('Jacobs').status).toBe('filled')
    expect(rowOf('Khumalo').status).toBe('filled')
    expect(sentTo(store.db.emails, 'swap_filled')).toEqual(['Jacobs', 'Khumalo'])
    const second = await refusal(acceptRequest(store, as(store, 'Jacobs'), { request_id: id }, NOW))
    expect(second).toMatchObject({ status: 409, message: 'This swap has just been filled.' })
    expect(store.db.entries.j17.profile_id).toBe('Jacobs')
    expect(store.db.changes).toHaveLength(2)
  })
  it('two accepting at the same moment: exactly one wins', async () => {
    const { id } = await open(swapWith(['Jacobs', 'j17'], ['Naidoo', 'n18']))
    const results = await Promise.allSettled([
      acceptRequest(store, as(store, 'Jacobs'), { request_id: id }, NOW),
      acceptRequest(store, as(store, 'Naidoo'), { request_id: id }, NOW),
    ])
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1)
    const lost = results.find(r => r.status === 'rejected').reason
    expect(lost.message).toBe('This swap has just been filled.')
    expect(store.db.changes).toHaveLength(2)
  })
  it('is safe to repeat for the winner', async () => {
    const { id } = await open()
    await acceptRequest(store, as(store, 'Jacobs'), { request_id: id }, NOW)
    const again = await acceptRequest(store, as(store, 'Jacobs'), { request_id: id }, NOW)
    expect(again.result).toBe('already')
    expect(store.db.changes).toHaveLength(2)
  })
  it('cover only stops at waiting for admin and leaves the roster alone', async () => {
    const { request_id: id } = await oldCover(store, ['Jacobs', 'Naidoo'])
    store.db.notifications.length = 0
    store.db.emails.length = 0
    const res = await acceptRequest(store, as(store, 'Jacobs'), { request_id: id }, NOW)
    expect(res.status).toBe('awaiting_admin')
    expect(res.findings.map(f => f.code)).toContain('cover_only')
    expect(store.db.entries.d15.profile_id).toBe('Dlamini')
    expect(store.db.changes).toHaveLength(0)
    expect(store.db.requests[id]).toMatchObject({ status: 'awaiting_admin', needs_admin: true, target_id: 'Jacobs', target_entry_id: null })
    expect(store.db.requests[id].admin_reasons.map(f => f.code)).toContain('cover_only')
    expect(sentTo(store.db.emails, 'swap_needs_admin')).toEqual(['Admin'])
    expect(sentTo(store.db.emails, 'swap_accepted')).toEqual(['Dlamini'])
    expect(sentTo(store.db.notifications, 'swap_filled')).toEqual(['Naidoo'])
  })
  it('inside 48 hours at the moment of acceptance needs admin, though it was clean when asked', async () => {
    const { id } = await open()
    const late = new Date('2026-12-14T07:00:00Z').getTime()
    store.db.requests[id].expires_at = '2026-12-15T06:00:00.000Z'
    const res = await acceptRequest(store, as(store, 'Jacobs'), { request_id: id }, late)
    expect(res.status).toBe('awaiting_admin')
    expect(res.findings.map(f => f.code)).toEqual(['inside_48_hours'])
    expect(store.db.entries.d15.profile_id).toBe('Dlamini')
  })
  it('re-checks on fresh data: a rule finding that appeared since goes to admin', async () => {
    const { id } = await open(swapWith(['Khumalo', 'k21']))
    store.db.entries.k14 = { ...store.db.entries.k21, id: 'k14', date: '2026-12-14', shift_type_id: 'WD_15' }
    const res = await acceptRequest(store, as(store, 'Khumalo'), { request_id: id }, NOW)
    expect(res.status).toBe('awaiting_admin')
    expect(res.findings[0].code).toBe('backward_rotation')
  })
  it('re-checks on fresh data: now blocked is refused, that colleague is marked declined and both are told', async () => {
    const { id, rowOf } = await open(swapWith(['Jacobs', 'j17'], ['Naidoo', 'n18']))
    store.db.leave.push({ profile_id: 'Jacobs', date_from: '2026-12-15', date_to: '2026-12-15' })
    store.db.notifications.length = 0
    const err = await refusal(acceptRequest(store, as(store, 'Jacobs'), { request_id: id }, NOW))
    expect(err.status).toBe(422)
    expect(err.message).toBe('Jacobs is on approved leave on Tue 15 Dec.')
    expect(rowOf('Jacobs').status).toBe('declined')
    expect(rowOf('Naidoo').status).toBe('pending')
    expect(store.db.requests[id].status).toBe('pending')
    expect(sentTo(store.db.notifications, 'swap_declined')).toEqual(['Dlamini', 'Jacobs'])
    // The requester is not told about the colleague's leave.
    expect(store.db.notifications.find(n => n.to === 'Dlamini').body).not.toMatch(/leave/)
  })
  it('refuses when the requester no longer holds the shift', async () => {
    const { id } = await open()
    store.db.entries.d15.profile_id = 'Khumalo'
    expect((await refusal(acceptRequest(store, as(store, 'Jacobs'), { request_id: id }, NOW))).status).toBe(422)
    expect(store.db.changes).toHaveLength(0)
  })
  it('rolls back when the roster changes between the check and the commit', async () => {
    const { id, rowOf } = await open()
    const realCommit = store.commitAccept
    store.commitAccept = async args => {
      store.db.entries.j17.profile_id = 'Khumalo'
      return realCommit(args)
    }
    const err = await refusal(acceptRequest(store, as(store, 'Jacobs'), { request_id: id }, NOW))
    expect(err.status).toBe(409)
    expect(store.db.requests[id].status).toBe('pending')
    expect(rowOf('Jacobs').status).toBe('pending')
    expect(store.db.entries.d15.profile_id).toBe('Dlamini')
  })
  it('refuses someone the request was not sent to, an expired request and a cancelled one', async () => {
    const { id } = await open()
    expect((await refusal(acceptRequest(store, as(store, 'Naidoo'), { request_id: id }, NOW))).status).toBe(403)
    const after = new Date('2026-12-13T07:00:00Z').getTime()
    expect((await refusal(acceptRequest(store, as(store, 'Jacobs'), { request_id: id }, after))).message).toBe('This request has expired.')
    await cancelRequest(store, as(store, 'Dlamini'), { request_id: id }, NOW)
    expect((await refusal(acceptRequest(store, as(store, 'Jacobs'), { request_id: id }, NOW))).message).toBe('This request is no longer open.')
  })
  it('a shift that is the requester\'s shift in another open request cannot be taken', async () => {
    const { id } = await open()
    await createRequest(store, as(store, 'Jacobs'), { entry_id: 'j17', targets: swapWith(['Naidoo', 'n18']) }, NOW)
    const err = await refusal(acceptRequest(store, as(store, 'Jacobs'), { request_id: id }, NOW))
    expect(err.message).toMatch(/already part of another swap request/)
  })
})

describe('decline', () => {
  it('marks the colleague declined, saves the note, tells the requester in the app only, and keeps the request open', async () => {
    const { id, rowOf } = await open()
    store.db.notifications.length = 0
    store.db.emails.length = 0
    await declineRequest(store, as(store, 'Jacobs'), { request_id: id, note: 'Away that day' }, NOW)
    expect(rowOf('Jacobs')).toMatchObject({ status: 'declined', response_note: 'Away that day' })
    expect(store.db.requests[id].status).toBe('pending')
    expect(sentTo(store.db.notifications, 'swap_declined')).toEqual(['Dlamini'])
    expect(store.db.emails).toHaveLength(0)
    // Repeating it changes nothing.
    expect((await declineRequest(store, as(store, 'Jacobs'), { request_id: id }, NOW)).declined).toBe(0)
    expect((await refusal(declineRequest(store, as(store, 'Naidoo'), { request_id: id }, NOW))).status).toBe(403)
  })
})

describe('cancel and change people', () => {
  it('the requester cancels while pending; every pending colleague is told; repeat is harmless', async () => {
    const { id, rowOf } = await open(swapWith(['Jacobs', 'j17'], ['Naidoo', 'n18']))
    await declineRequest(store, as(store, 'Naidoo'), { request_id: id }, NOW)
    store.db.notifications.length = 0
    await cancelRequest(store, as(store, 'Dlamini'), { request_id: id }, NOW)
    expect(store.db.requests[id]).toMatchObject({ status: 'cancelled', cancelled_by: 'Dlamini' })
    expect(rowOf('Jacobs').status).toBe('withdrawn')
    expect(rowOf('Naidoo').status).toBe('declined')
    expect(sentTo(store.db.notifications, 'swap_cancelled')).toEqual(['Jacobs'])
    expect((await cancelRequest(store, as(store, 'Dlamini'), { request_id: id }, NOW)).status).toBe('cancelled')
  })
  it('nobody else can cancel, and the requester cannot after acceptance', async () => {
    const { id } = await open()
    expect((await refusal(cancelRequest(store, as(store, 'Jacobs'), { request_id: id }, NOW))).status).toBe(403)
    await acceptRequest(store, as(store, 'Jacobs'), { request_id: id }, NOW)
    expect((await refusal(cancelRequest(store, as(store, 'Dlamini'), { request_id: id }, NOW))).status).toBe(409)
    expect((await refusal(updateTargets(store, as(store, 'Dlamini'), { request_id: id, add: swapWith(['Naidoo', 'n18']) }, NOW))).status).toBe(409)
  })
  it('adds and removes colleagues while pending and tells those added or removed', async () => {
    const { id, rowOf } = await open()
    store.db.notifications.length = 0
    await updateTargets(store, as(store, 'Dlamini'), { request_id: id, add: swapWith(['Naidoo', 'n18'], ['Jacobs', 'j17']), withdraw: [rowOf('Jacobs').id] }, NOW)
    expect(rowOf('Naidoo').status).toBe('pending')
    expect(rowOf('Jacobs').status).toBe('withdrawn')
    expect(sentTo(store.db.notifications, 'swap_requested')).toEqual(['Naidoo'])
    expect(sentTo(store.db.notifications, 'swap_cancelled')).toEqual(['Jacobs'])
    // Asked again later: the same row goes back to pending.
    await updateTargets(store, as(store, 'Dlamini'), { request_id: id, add: swapWith(['Jacobs', 'j17']) }, NOW)
    expect(rowOf('Jacobs').status).toBe('pending')
  })
  it('refuses a blocked colleague, and asks for a reason when the one added needs admin', async () => {
    const { id } = await open()
    expect((await refusal(updateTargets(store, as(store, 'Dlamini'), { request_id: id, add: swapWith(['Intern', 'i17']) }, NOW))).status).toBe(422)
    store.db.entries.k14 = { ...store.db.entries.k21, id: 'k14', date: '2026-12-14', shift_type_id: 'WD_15' }
    const add = swapWith(['Khumalo', 'k21'])
    expect((await refusal(updateTargets(store, as(store, 'Dlamini'), { request_id: id, add }, NOW))).message).toMatch(/Give a reason/)
    await updateTargets(store, as(store, 'Dlamini'), { request_id: id, add, reason: 'Course' }, NOW)
    expect(store.db.requests[id].requester_notes).toBe('Course')
    expect((await refusal(updateTargets(store, as(store, 'Jacobs'), { request_id: id, add }, NOW))).status).toBe(403)
  })
})

describe('admin approve and reject', () => {
  async function awaiting() {
    const { request_id: id } = await oldCover(store, ['Jacobs'])
    await acceptRequest(store, as(store, 'Jacobs'), { request_id: id, note: 'Can do' }, NOW)
    store.db.notifications.length = 0
    store.db.emails.length = 0
    return id
  }
  it('only an administrator may approve or reject', async () => {
    const id = await awaiting()
    expect((await refusal(approveRequest(store, as(store, 'Dlamini'), { request_id: id }, NOW))).status).toBe(403)
    expect((await refusal(rejectRequest(store, as(store, 'Jacobs'), { request_id: id }, NOW))).status).toBe(403)
  })
  it('approve applies the swap, logged in the admin\'s name, and tells both doctors', async () => {
    const id = await awaiting()
    const res = await approveRequest(store, as(store, 'Admin'), { request_id: id, note: 'Make up the hours in January' }, NOW)
    expect(res.status).toBe('completed')
    expect(store.db.entries.d15.profile_id).toBe('Jacobs')
    expect(store.db.changes).toHaveLength(1)
    expect(store.db.changes[0].changed_by).toBe('Admin')
    expect(store.db.requests[id]).toMatchObject({ status: 'completed', admin_notes: 'Make up the hours in January', admin_approved_by: 'Admin' })
    expect(sentTo(store.db.emails, 'swap_approved')).toEqual(['Dlamini', 'Jacobs'])
    expect((await approveRequest(store, as(store, 'Admin'), { request_id: id }, NOW)).result).toBe('already')
    expect(store.db.changes).toHaveLength(1)
  })
  it('approve runs the check again and refuses a swap that is now blocked, with the reason', async () => {
    const id = await awaiting()
    store.db.leave.push({ profile_id: 'Jacobs', date_from: '2026-12-15', date_to: '2026-12-15' })
    const err = await refusal(approveRequest(store, as(store, 'Admin'), { request_id: id }, NOW))
    expect(err.status).toBe(422)
    expect(err.extra.blocked).toBe(true)
    expect(err.message).toMatch(/Jacobs is on approved leave on Tue 15 Dec/)
    expect(store.db.entries.d15.profile_id).toBe('Dlamini')
    expect(store.db.requests[id].status).toBe('awaiting_admin')
  })
  it('reject changes nothing on the roster and sends the suggestion to both doctors', async () => {
    const id = await awaiting()
    await rejectRequest(store, as(store, 'Admin'), { request_id: id, note: 'Try Tue 22 Dec instead' }, NOW)
    expect(store.db.requests[id]).toMatchObject({ status: 'admin_rejected', admin_notes: 'Try Tue 22 Dec instead' })
    expect(store.db.entries.d15.profile_id).toBe('Dlamini')
    expect(store.db.changes).toHaveLength(0)
    expect(sentTo(store.db.emails, 'swap_rejected')).toEqual(['Dlamini', 'Jacobs'])
    expect(store.db.emails[0].body).toMatch(/Try Tue 22 Dec instead/)
    expect((await rejectRequest(store, as(store, 'Admin'), { request_id: id }, NOW)).status).toBe('admin_rejected')
    expect((await refusal(approveRequest(store, as(store, 'Admin'), { request_id: id }, NOW))).status).toBe(409)
  })
  it('cannot approve a request nobody has accepted', async () => {
    const { id } = await open()
    expect((await refusal(approveRequest(store, as(store, 'Admin'), { request_id: id }, NOW))).status).toBe(409)
  })
})

describe('system emails', () => {
  it('emails only people who are part of the request', async () => {
    const { id } = await open()
    store.db.requests[id].status = 'cancelled'
    store.db.requests[id].cancel_reason = 'The shift was changed on the roster.'
    store.db.emails.length = 0
    const res = await systemEmail(store, { event: 'roster_changed', request_id: id, recipients: ['Dlamini', 'Jacobs', 'Khumalo'] })
    expect(res.sent).toBe(2)
    expect(store.db.emails.map(m => m.to).sort()).toEqual(['Dlamini', 'Jacobs'])
    expect(store.db.emails[0].body).toMatch(/The shift was changed on the roster/)
    expect((await refusal(systemEmail(store, { event: 'nonsense', request_id: id }))).status).toBe(400)
  })
  it('the reminder may go to administrators', async () => {
    const { id } = await open()
    store.db.emails.length = 0
    await systemEmail(store, { event: 'admin_reminder', request_id: id, recipients: ['Admin'] })
    expect(store.db.emails.map(m => m.to)).toEqual(['Admin'])
  })
})

describe('a failing notification never undoes the action', () => {
  it('still completes the swap', async () => {
    const { id } = await open()
    store.notify = async () => { throw new Error('down') }
    store.email = async () => { throw new Error('down') }
    expect((await acceptRequest(store, as(store, 'Jacobs'), { request_id: id }, NOW)).status).toBe('completed')
  })
})

describe('candidates', () => {
  it('lists only shifts that could be swapped, with a tier and no reasons', async () => {
    store.db.leave.push({ profile_id: 'Naidoo', date_from: '2026-12-15', date_to: '2026-12-15' })
    store.db.entries.k14 = { ...store.db.entries.k21, id: 'k14', date: '2026-12-14', shift_type_id: 'WD_15' }
    const res = await listCandidates(store, as(store, 'Dlamini'), { entry_id: 'd15', kind: 'swap' }, NOW)
    expect(res.entry).toMatchObject({ date: '2026-12-15', start: '08:00', end: '18:00', hours: 10 })
    const rows = res.candidates.map(c => `${c.target_id}:${c.target_entry_id}:${c.tier}`)
    // Jacobs is clean; Khumalo's late shift the day before makes both of theirs "needs admin" or clean by date.
    expect(rows).toContain('Jacobs:j17:clean')
    expect(rows).toContain('Khumalo:k21:admin')
    // Never a junior whose swap would cost senior cover, a consultant, a locum, a draft month, a started shift or a paid locum shift.
    expect(res.candidates.some(c => ['Intern', 'Cons', 'Locum'].includes(c.target_id))).toBe(false)
    expect(res.candidates.some(c => ['draft', 'past', 'paid'].includes(c.target_entry_id))).toBe(false)
    // Naidoo is on leave that day: not listed, only counted, and no finding text anywhere.
    expect(res.candidates.some(c => c.target_id === 'Naidoo')).toBe(false)
    expect(res.unavailable).toBe(3)
    expect(JSON.stringify(res)).not.toMatch(/leave/)
    // Sorted by date.
    expect(res.candidates.map(c => c.date)).toEqual([...res.candidates.map(c => c.date)].sort())
  })
  it('cover: refused for a new request; an older one still lists every available colleague', async () => {
    expect((await refusal(listCandidates(store, as(store, 'Dlamini'), { entry_id: 'd15', kind: 'cover' }, NOW))).message).toMatch(/arranged with an administrator/)
    const { request_id } = await oldCover(store, ['Jacobs'])
    const res = await listCandidates(store, as(store, 'Dlamini'), { entry_id: 'd15', kind: 'cover', request_id }, NOW)
    expect(res.candidates.map(c => c.target_id).sort()).toEqual(['Admin', 'Jacobs', 'Khumalo', 'Naidoo'])
    expect(res.candidates.every(c => c.tier === 'admin' && c.target_entry_id === null)).toBe(true)
    expect(res.candidates.find(c => c.target_id === 'Jacobs')).toMatchObject({ hours_before: 10, hours_after: 20 })
  })
  it('refuses someone else\'s shift, a clerk, and says when the problem is the requester\'s own shift', async () => {
    expect((await refusal(listCandidates(store, as(store, 'Jacobs'), { entry_id: 'd15' }, NOW))).status).toBe(403)
    expect((await refusal(listCandidates(store, as(store, 'Clerk'), { entry_id: 'd15' }, NOW))).status).toBe(422)
    const err = await refusal(listCandidates(store, as(store, 'Jacobs'), { entry_id: 'past' }, NOW))
    expect(err.message).toMatch(/already started/)
  })
})

describe('review', () => {
  it('a colleague sees a clean check and only their own hours', async () => {
    const { id } = await open()
    const res = await reviewRequest(store, as(store, 'Jacobs'), { request_id: id }, NOW)
    expect(res).toMatchObject({ live: true, tier: 'clean', findings: [], within_48_hours: false })
    expect(Object.keys(res.hours)).toEqual(['Jacobs'])
  })
  it('both doctors are told which rule needs an administrator, without its figures', async () => {
    const { id } = await open(swapWith(['Jacobs', 'j17']))
    // Dlamini (the requester) now has a late shift the day before the one they would take.
    store.db.entries.d16 = { ...store.db.entries.d15, id: 'd16', date: '2026-12-16', shift_type_id: 'WD_15' }
    const res = await reviewRequest(store, as(store, 'Jacobs'), { request_id: id }, NOW)
    expect(res.tier).toBe('admin')
    expect(res.findings).toHaveLength(1)
    expect(res.findings[0]).toMatchObject({ code: 'backward_rotation', tier: 'admin', doctorId: 'Dlamini' })
    // The rule and who it is about, never the sentence with its figures.
    expect(res.findings[0].message).toBe('')
    const own = await reviewRequest(store, as(store, 'Dlamini'), { request_id: id }, NOW)
    expect(own.findings[0]).toMatchObject({ code: 'backward_rotation', doctorId: 'Dlamini', message: '' })
    const admin = await reviewRequest(store, as(store, 'Admin'), { request_id: id }, NOW)
    expect(admin.findings[0].message).toMatch(/Dlamini would go from a later shift/)
    expect(Object.keys(admin.hours).sort()).toEqual(['Dlamini', 'Jacobs'])
  })
  it('does not list a colleague on the very same shift as the one being swapped', async () => {
    store.db.entries.same = { ...store.db.entries.d15, id: 'same', profile_id: 'Naidoo' }
    const res = await listCandidates(store, as(store, 'Dlamini'), { entry_id: 'd15' }, NOW)
    expect(res.candidates.map(c => c.target_entry_id)).not.toContain('same')
    expect(res.candidates.some(c => c.date === '2026-12-15' && c.start === res.entry.start && c.end === res.entry.end)).toBe(false)
  })
  it('refuses a stranger, and returns the stored findings for a closed request', async () => {
    const { id } = await open()
    expect((await refusal(reviewRequest(store, as(store, 'Naidoo'), { request_id: id }, NOW))).status).toBe(403)
    await acceptRequest(store, as(store, 'Jacobs'), { request_id: id }, NOW)
    expect(await reviewRequest(store, as(store, 'Admin'), { request_id: id }, NOW)).toMatchObject({ live: false, status: 'completed' })
  })
})
