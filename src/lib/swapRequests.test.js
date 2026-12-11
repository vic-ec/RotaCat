import { describe, it, expect } from 'vitest'
import {
  canRequestSwap, swapChipState, swappedHint,
  askedSummary, checkList, findingTags, longDate, pendingRowsFor, reasonAndReplies, reasonRequired, requestStatus,
  rosterLinkFor, shiftKindLabel, shiftLine, shiftTimes, showsNotesInFull, splitAdminSwaps, splitMySwaps,
  statusForViewer, targetStatus,
} from './swapRequests'

const st = (start, end, night = false, hours = 10) => ({ start_time: `${start}:00`, end_time: `${end}:00`, is_night_shift: night, duration_hours: hours })
const entry = (id, date, type) => ({ id, date, roster_month_id: 'dec', shift_type: type })
const person = (id, extra = {}) => ({ id, name: 'Sam', surname: id, category: 'MO', swap_group: 'senior', ...extra })
const row = (id, who, status, extra = {}) => ({ id, target_id: who, status, person: person(who), entry: entry(`e-${who}`, '2026-12-17', st('08:00', '18:00')), ...extra })
const req = (id, extra = {}) => ({
  id, kind: 'swap', status: 'pending', requester_id: 'me', requester: person('me'), target_id: null, winner: null,
  requester_entry: entry('mine', '2026-12-15', st('15:00', '01:00')), target_entry: null, targets: [], created_at: `2026-12-0${id.length}`, ...extra,
})

describe('formatting', () => {
  it('writes dates and times as plain text', () => {
    expect(longDate('2026-12-17')).toBe('Thursday 17 December')
    expect(shiftTimes(entry('a', '2026-12-17', st('15:00', '01:00')))).toBe('15:00–01:00')
    expect(shiftTimes({ start_time_override: '10:00:00', end_time_override: '18:00:00', shift_type: st('08:00', '18:00') })).toBe('10:00–18:00')
    expect(shiftLine(entry('a', '2026-12-17', st('15:00', '01:00')))).toBe('Thu 17 Dec · 15:00–01:00')
    expect(shiftLine(null)).toBe('Shift no longer on the roster')
  })
  it('names the kind of shift', () => {
    expect(shiftKindLabel(entry('a', '2026-12-17', st('08:00', '18:00')))).toBe('Day')
    expect(shiftKindLabel(entry('a', '2026-12-17', st('12:00', '22:00')))).toBe('Midday')
    expect(shiftKindLabel(entry('a', '2026-12-17', st('13:00', '23:00')))).toBe('Midday')
    expect(shiftKindLabel(entry('a', '2026-12-17', st('15:00', '01:00')))).toBe('Late')
    expect(shiftKindLabel(entry('a', '2026-12-17', st('20:00', '08:00')))).toBe('Night')
    expect(shiftKindLabel(entry('a', '2026-12-17', st('22:00', '10:00', true)))).toBe('Night')
  })
  it('links a shift to its day on the roster', () => {
    expect(rosterLinkFor(entry('a', '2026-12-17', st('08:00', '18:00')), 'doc')).toBe('/roster/dec?date=2026-12-17&doctor=doc')
    expect(rosterLinkFor(null, 'doc')).toBeNull()
  })
})

describe('status tags', () => {
  it('gives each request status its tone and icon', () => {
    expect(requestStatus({ status: 'pending' })).toEqual({ label: 'Waiting for a reply', tone: 'warning', icon: 'MessageCircleMore' })
    expect(requestStatus({ status: 'awaiting_admin' })).toEqual({ label: 'Waiting for admin', tone: 'warning', icon: 'Clock' })
    expect(requestStatus({ status: 'completed' })).toEqual({ label: 'Swapped', tone: 'success', icon: 'MessageCircleCheck' })
    expect(requestStatus({ status: 'admin_rejected' })).toMatchObject({ tone: 'danger', icon: 'MessageCircleX' })
    expect(requestStatus({ status: 'expired' })).toEqual({ label: 'Expired', tone: 'neutral', icon: 'Hourglass' })
    expect(requestStatus({ status: 'cancelled' })).toEqual({ label: 'Cancelled', tone: 'neutral', icon: null })
  })
  it('gives each colleague\'s reply its tone and icon', () => {
    expect(targetStatus({ status: 'pending' })).toEqual({ label: 'Waiting', tone: 'warning', icon: 'MessageCircleMore' })
    expect(targetStatus({ status: 'declined' })).toEqual({ label: 'Declined', tone: 'danger', icon: 'MessageCircleX' })
    expect(targetStatus({ status: 'filled' })).toEqual({ label: 'Filled by someone else', tone: 'neutral', icon: null })
  })
  it('shows someone who lost out their own outcome, not the request\'s', () => {
    const r = req('a', { requester_id: 'other', status: 'completed', target_id: 'winner', targets: [row('1', 'me', 'filled'), row('2', 'winner', 'accepted')] })
    expect(statusForViewer(r, 'me').label).toBe('Filled by someone else')
    expect(statusForViewer(r, 'winner').label).toBe('Swapped')
    expect(statusForViewer(r, 'other').label).toBe('Swapped')
  })
})

describe('splitMySwaps', () => {
  const asked = req('a', { requester_id: 'other', targets: [row('1', 'me', 'pending')] })
  const mineOpen = req('bb', { targets: [row('2', 'x', 'pending')] })
  const mineWaiting = req('ccc', { status: 'awaiting_admin', target_id: 'x' })
  const done = req('dddd', { status: 'completed', updated_at: '2026-12-09' })
  const declinedByMe = req('eeeee', { requester_id: 'other', targets: [row('3', 'me', 'declined')], updated_at: '2026-12-10' })
  const notMine = req('ffffff', { requester_id: 'other', targets: [row('4', 'x', 'pending')] })
  const out = splitMySwaps([asked, mineOpen, mineWaiting, done, declinedByMe, notMine], 'me')
  it('puts requests waiting on me under Needs your reply', () => {
    expect(out.needsReply).toEqual([asked])
    expect(pendingRowsFor(asked, 'me')).toHaveLength(1)
  })
  it('puts my open requests under My requests', () => {
    expect(out.mine).toEqual([mineOpen, mineWaiting])
  })
  it('puts everything finished under History, most recent first, and leaves out other people\'s', () => {
    expect(out.history).toEqual([declinedByMe, done])
  })
})

describe('admin tabs', () => {
  it('splits by what needs a decision', () => {
    const list = [req('a', { status: 'awaiting_admin' }), req('b'), req('c', { status: 'completed' })]
    const tabs = splitAdminSwaps(list)
    expect(tabs.approval).toHaveLength(1)
    expect(tabs.progress).toHaveLength(1)
    expect(tabs.all).toHaveLength(3)
  })
})

describe('summaries', () => {
  it('says who was asked and how many declined', () => {
    expect(askedSummary(req('a', { targets: [row('1', 'Jacobs', 'pending'), row('2', 'Naidoo', 'declined'), row('3', 'Old', 'withdrawn')] }))).toBe('Asked Sam Jacobs (MO), Sam Naidoo (MO) · 1 declined')
    expect(askedSummary(req('a'))).toBe('Nobody is being asked')
  })
  it('names the winner and their shift once accepted', () => {
    const r = req('a', { target_id: 'Jacobs', winner: person('Jacobs'), target_entry: entry('j', '2026-12-17', st('08:00', '18:00')) })
    expect(askedSummary(r)).toBe('With Sam Jacobs (MO) · Thu 17 Dec · 08:00–18:00')
    expect(askedSummary({ ...r, kind: 'cover', target_entry: null })).toBe('With Sam Jacobs (MO) · cover only')
  })
})

describe('reason and replies', () => {
  const r = req('a', { requester_notes: 'Course', targets: [row('1', 'Jacobs', 'accepted', { response_note: 'Happy to' }), row('2', 'Naidoo', 'declined')] })
  it('collects the reason and every reply', () => {
    expect(reasonAndReplies(r).map(n => `${n.who}: ${n.text}`)).toEqual(['Sam me: Course', 'Sam Jacobs: Happy to'])
    expect(reasonAndReplies(r)[1].label).toBe('reply on accepting')
  })
  it('is hidden behind a row for a clean swap and shown in full when admin is needed', () => {
    expect(showsNotesInFull(r)).toBe(false)
    expect(showsNotesInFull({ ...r, status: 'awaiting_admin' })).toBe(true)
    expect(showsNotesInFull({ ...r, kind: 'cover' })).toBe(true)
    expect(showsNotesInFull({ ...r, status: 'completed', needs_admin: true })).toBe(true)
  })
})

describe('reasonRequired', () => {
  it('is required for cover only and for any needs-admin choice, optional otherwise', () => {
    expect(reasonRequired({ kind: 'cover', selected: [] })).toBe(true)
    expect(reasonRequired({ kind: 'swap', selected: [{ tier: 'clean' }, { tier: 'admin' }] })).toBe(true)
    expect(reasonRequired({ kind: 'swap', selected: [{ tier: 'clean' }] })).toBe(false)
    expect(reasonRequired({ kind: 'swap', selected: [] })).toBe(false)
  })
})

describe('findings', () => {
  it('turns findings into short warning tags, once each', () => {
    expect(findingTags([{ code: 'cover_only', tier: 'admin' }, { code: 'inside_48_hours', tier: 'admin' }, { code: 'cover_only', tier: 'admin' }, { code: 'other', tier: 'admin' }]))
      .toEqual(['Cover only', 'Inside 48 hours', 'Needs admin'])
  })
  it('builds the check list in plain words', () => {
    const request = req('a')
    const clean = checkList({ request, viewerId: 'me', review: { findings: [], hours: { me: [{ month: '2026-12', before: 224, after: 224 }] } } })
    expect(clean.map(l => l.text)).toEqual([
      'Same group: both seniors',
      'No leave, post-call or same-day clash for either of you',
      'Your hours in December stay at 224',
      'More than 48 hours before both shifts',
    ])
    expect(clean.every(l => l.ok)).toBe(true)
    const warn = checkList({
      request, viewerId: 'admin', people: { me: person('Dlamini') },
      review: { findings: [{ code: 'inside_48_hours', tier: 'admin' }, { code: 'hours_over', tier: 'admin', doctorId: 'me' }], hours: { me: [{ month: '2026-12', before: 240, after: 250 }] } },
    })
    expect(warn[2]).toEqual({ ok: false, text: 'Sam Dlamini\'s hours in December go from 240 to 250' })
    expect(warn[3]).toEqual({ ok: false, text: 'Less than 48 hours before a shift' })
  })
})

describe('on the roster', () => {
  const me = { id: 'me' }
  const mine = { id: 'e', profile_id: 'me' }
  it('offers a swap only on my own upcoming shift on a published roster', () => {
    const ok = { entry: mine, profile: me, rosterStatus: 'published', startMs: 2000, now: 1000 }
    expect(canRequestSwap(ok)).toBe(true)
    expect(canRequestSwap({ ...ok, entry: { ...mine, profile_id: 'x' } })).toBe(false)
    expect(canRequestSwap({ ...ok, rosterStatus: 'draft' })).toBe(false)
    expect(canRequestSwap({ ...ok, startMs: 500 })).toBe(false)
    expect(canRequestSwap({ ...ok, entry: { ...mine, is_locum: true } })).toBe(false)
    expect(canRequestSwap({ ...ok, entry: { ...mine, counts_toward_contract_hours: false } })).toBe(false)
  })
  it('gives each chip its swap-mode state', () => {
    const args = { myEntryId: 'mine', tiers: new Map([['a', 'clean'], ['b', 'admin'], ['c', 'clean']]), chosen: new Set(['c']) }
    const of = entryId => swapChipState({ ...args, entryId })
    expect([of('mine'), of('a'), of('b'), of('c'), of('other')]).toEqual(['mine', 'can', 'admin', 'chosen', 'off'])
  })
  it('words the swapped marker', () => {
    expect(swappedHint({ other_surname: 'Jacobs', other_date: '2026-12-17', kind: 'swap' })).toBe('Swapped with Jacobs on Thu 17 Dec')
    expect(swappedHint({ other_surname: 'Jacobs', other_date: null, kind: 'cover' })).toBe('Covering for Jacobs')
  })
})
