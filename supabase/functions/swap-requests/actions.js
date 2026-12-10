// What each swap action does, with the database behind an interface.
//
// Everything here is plain JavaScript with no Deno and no Supabase in it:
// index.ts hands in a `store` (store.ts, the real database) and the tests
// hand in a fake one. The rule check is ../_shared/swapRules.js, the same
// file the browser runs; the answer given here, on fresh data, is the one
// that counts.
//
// Every action re-reads state before it acts and is safe to repeat: a
// second "accept" from the winner, a second "cancel", a second "approve"
// answer as the first did and change nothing.
//
// Privacy: a doctor is never told why a colleague is unavailable (leave is
// private). They see the finding only when it is about themselves or their
// own shift. Administrators see every finding.

import {
  checkSwap, endTimeOf, shiftLabel, shiftStartMs, startTimeOf, surnameOf, swapExpiresAt, swapParticipantProblem,
} from '../_shared/swapRules.js'

export const MAX_TARGETS = 20
const OPEN = ['pending', 'awaiting_admin']

export class ActionError extends Error {
  constructor(status, message, extra = {}) {
    super(message)
    this.status = status
    this.extra = extra
  }
}

const fail = (status, message, extra) => { throw new ActionError(status, message, extra) }
const text = value => (typeof value === 'string' ? value.trim() : '')
const isId = value => typeof value === 'string' && value.length > 0

// ── Reading ──────────────────────────────────────────────────────────────
async function requestOr404(store, id) {
  if (!isId(id)) fail(400, 'Which swap request?')
  const request = await store.getRequest(id)
  if (!request) fail(404, 'That swap request no longer exists.')
  return request
}

// Everything checkSwap needs for one request and some of its targets.
async function contextFor(store, { requesterId, requesterEntryId, targets, excludeRequestId = null }) {
  return store.loadContext({
    entryIds: [requesterEntryId, ...targets.map(t => t.target_entry_id)].filter(Boolean),
    profileIds: [...new Set([requesterId, ...targets.map(t => t.target_id)])].filter(Boolean),
    excludeRequestId,
  })
}

function check(ctx, { kind, requesterId, requesterEntryId, target, now }) {
  const requesterEntry = ctx.entriesById[requesterEntryId] || null
  const moved = message => ({ tier: 'blocked', findings: [{ code: 'no_shift', tier: 'blocked', doctorId: null, message }], hours: {} })
  if (requesterEntry && requesterEntry.profile_id !== requesterId) return moved('The shift in this request now belongs to someone else.')
  const targetEntry = target.target_entry_id ? ctx.entriesById[target.target_entry_id] || null : null
  // The row must still belong to the colleague the request names.
  if (kind === 'swap' && targetEntry && targetEntry.profile_id !== target.target_id) {
    return moved('That shift now belongs to someone else.')
  }
  return checkSwap({
    kind, requesterEntry, targetEntry, covererId: kind === 'cover' ? target.target_id : null,
    entries: ctx.entries, shiftTypes: ctx.shiftTypes, rosterMonths: ctx.rosterMonths, leave: ctx.leave,
    profiles: ctx.profiles, constraints: ctx.constraints, publicHolidays: ctx.publicHolidays,
    rotations: ctx.rotations, lockedEntryIds: ctx.lockedEntryIds, now,
  })
}

// The sentence a doctor may see for a refused swap.
function blockedMessageFor(result, viewerId, fallback) {
  const mine = result.findings.find(f => f.tier === 'blocked' && (f.doctorId === viewerId || f.doctorId == null))
  return mine ? mine.message : fallback
}

function cleanTargets(raw, kind) {
  if (!Array.isArray(raw) || raw.length === 0) fail(400, 'Choose at least one colleague to ask.')
  const seen = new Set()
  const targets = []
  for (const t of raw) {
    const target_id = t?.target_id
    const target_entry_id = kind === 'cover' ? null : t?.target_entry_id
    if (!isId(target_id) || (kind === 'swap' && !isId(target_entry_id))) fail(400, 'That list of colleagues could not be read.')
    const key = `${target_id}:${target_entry_id}`
    if (seen.has(key)) continue
    seen.add(key)
    targets.push({ target_id, target_entry_id })
  }
  if (targets.length > MAX_TARGETS) fail(400, `Ask at most ${MAX_TARGETS} colleagues at once.`)
  return targets
}

// ── Telling people ───────────────────────────────────────────────────────
// A message: { to, type, title, body, email }. All get an in-app
// notification; those with email: true are also emailed, subject = title.
async function deliver(store, requestId, messages) {
  const list = messages.filter(m => m && m.to)
  if (list.length === 0) return
  try {
    await store.notify(requestId, list)
  } catch (err) {
    store.log?.(`swap-requests: notifications for ${requestId} failed: ${err?.message || err}`)
  }
  try {
    await store.email(requestId, list.filter(m => m.email))
  } catch (err) {
    store.log?.(`swap-requests: emails for ${requestId} failed: ${err?.message || err}`)
  }
}

// "Sarah Naidoo": messages name people in full.
function fullNameOf(profiles, id) {
  const p = profiles?.[id]
  return [p?.name, p?.surname].map(v => String(v || '').trim()).filter(Boolean).join(' ') || 'A colleague'
}

// "Tue 12 Jan 2027 07:30–17:00": an email is read long after it is sent,
// so its dates carry the year.
function datedLabel(entry, shiftTypes) {
  if (!entry) return 'a shift'
  return shiftLabel(entry, shiftTypes).replace(/^(\S+ \d+ \S+)/, `$1 ${String(entry.date).slice(0, 4)}`)
}

function namesFor(ctx, request, target) {
  const mine = datedLabel(ctx.entriesById[request.requester_entry_id], ctx.shiftTypes)
  const theirs = target?.target_entry_id ? datedLabel(ctx.entriesById[target.target_entry_id], ctx.shiftTypes) : null
  return { mine, theirs, requester: fullNameOf(ctx.profiles, request.requester_id), target: target ? fullNameOf(ctx.profiles, target.target_id) : null }
}

// A finding's sentence names people by surname. For the reader it says
// "you" for themselves and gives a colleague's full name.
function personalise(message, profiles, actorId, isAdmin) {
  let out = String(message || '')
  for (const [id, p] of Object.entries(profiles || {})) {
    const sn = surnameOf(profiles, id)
    if (!sn || !out.includes(sn)) continue
    if (!isAdmin && id === actorId) {
      out = out.split(`${sn}'s`).join('your').split(`${sn} is `).join('you are ').split(sn).join('you')
    } else if (p?.name && !out.includes(fullNameOf(profiles, id))) {
      out = out.split(sn).join(fullNameOf(profiles, id))
    }
  }
  return out.replace(/(^|[.!?]\s+)you/g, (m, lead) => `${lead}You`)
}

// What one doctor may read of a check. A rule that sends the swap to an
// administrator is named and explained for both doctors: it comes from the
// roster and the scheduling rules. A finding that blocks the swap is told
// only to the doctor it is about, because it can come from a colleague's
// leave, which is private.
function findingsVisibleTo(findings, actorId, isAdmin = false, profiles = null) {
  const visible = f => isAdmin || f.tier !== 'blocked' || f.doctorId === actorId || f.doctorId == null
  return findings.map(f => (visible(f)
    ? { code: f.code, tier: f.tier, doctorId: f.doctorId, message: f.tier === 'blocked' ? f.message : personalise(f.message, profiles, actorId, isAdmin) }
    : { code: 'other', tier: f.tier, doctorId: null, message: 'This swap is no longer possible.' }))
}

const NO_COVER = 'Cover-only requests are arranged with an administrator. Please speak to them first.'

function askMessage(ctx, request, target) {
  const d = namesFor(ctx, request, target)
  return {
    to: target.target_id, type: 'swap_requested', email: true,
    title: request.kind === 'cover' ? `${d.requester} asks you to cover a shift` : `${d.requester} asks to swap a shift with you`,
    body: request.kind === 'cover'
      ? `${d.requester} asks you to cover their shift on ${d.mine}. Nothing is given back. Open RotaCat to accept or decline this request.`
      : `${d.requester} asks to swap their shift on ${d.mine} for yours on ${d.theirs}. Open RotaCat to accept or decline this request. The first colleague to accept gets the swap.`,
    detail: request.kind === 'cover' ? null : [['You would give', d.theirs], ['You would get', d.mine]],
  }
}

// ── candidates: who could take this shift ────────────────────────────────
// The browser cannot see colleagues' leave or unpublished rosters, so the
// list of shifts a doctor could swap into is built here, with the same
// check that runs at acceptance. Nobody who is blocked is listed, and the
// answer never says why: only how many colleagues are not available.
const SAST_MS = 2 * 3600 * 1000
const todayIn = now => new Date(now + SAST_MS).toISOString().slice(0, 10)

export async function listCandidates(store, actor, body, now = Date.now()) {
  const kind = body?.kind === 'cover' ? 'cover' : 'swap'
  // Only an existing cover request may still list who could cover it.
  if (kind === 'cover' && !body?.request_id) fail(422, NO_COVER)
  const entryId = body?.entry_id
  if (!isId(entryId)) fail(400, 'Which of your shifts?')
  const mine = swapParticipantProblem(actor.profile)
  if (mine) fail(422, 'Swaps are for rostered doctors.')

  const pool = (await store.listSwapPool(actor.profile.swap_group)).filter(id => id !== actor.id)
  const through = await store.lastPublishedDate()
  const ctx = await store.loadContext({
    entryIds: [entryId], profileIds: [actor.id, ...pool], excludeRequestId: body?.request_id || null,
    dates: [todayIn(now), through].filter(Boolean), indexAll: true,
  })
  const entry = ctx.entriesById[entryId]
  if (!entry) fail(404, 'That shift is no longer on the roster.')
  if (entry.profile_id !== actor.id) fail(403, 'You can only ask to swap your own shift.')
  const type = ctx.shiftTypes[entry.shift_type_id]
  const out = {
    kind, group: actor.profile.swap_group,
    entry: { id: entry.id, date: entry.date, start: startTimeOf(entry, ctx.shiftTypes), end: endTimeOf(entry, ctx.shiftTypes), hours: Number(type?.duration_hours || 0) },
    candidates: [], unavailable: 0,
  }
  if (pool.length === 0) return out

  // A problem with the requester's own shift stops the whole list.
  const probe = check(ctx, { kind: 'cover', requesterId: actor.id, requesterEntryId: entryId, target: { target_id: pool[0], target_entry_id: null }, now })
  const own = probe.findings.find(f => f.tier === 'blocked' && (f.doctorId === actor.id || (f.doctorId == null && f.code !== 'inside_48_hours')))
  if (own) fail(422, own.message)

  const offered = new Set()
  const sameShift = new Set()
  if (kind === 'cover') {
    for (const id of pool) {
      const result = check(ctx, { kind, requesterId: actor.id, requesterEntryId: entryId, target: { target_id: id, target_entry_id: null }, now })
      if (result.tier === 'blocked') continue
      offered.add(id)
      const h = result.hours[id]?.[0]
      out.candidates.push({ target_id: id, target_entry_id: null, tier: 'admin', hours_before: h?.before ?? null, hours_after: h?.after ?? null })
    }
  } else {
    const poolSet = new Set(pool)
    for (const theirs of ctx.entries) {
      if (!poolSet.has(theirs.profile_id) || shiftStartMs(theirs, ctx.shiftTypes) <= now) continue
      // The very same shift on the same day: swapping would change nothing.
      if (theirs.date === entry.date && startTimeOf(theirs, ctx.shiftTypes) === out.entry.start && endTimeOf(theirs, ctx.shiftTypes) === out.entry.end) {
        sameShift.add(theirs.profile_id)
        continue
      }
      if (through && theirs.date > through) continue
      const result = check(ctx, { kind, requesterId: actor.id, requesterEntryId: entryId, target: { target_id: theirs.profile_id, target_entry_id: theirs.id }, now })
      if (result.tier === 'blocked') continue
      offered.add(theirs.profile_id)
      out.candidates.push({
        target_id: theirs.profile_id, target_entry_id: theirs.id, tier: result.tier,
        findings: result.tier === 'admin' ? findingsVisibleTo(result.findings, actor.id, false, ctx.profiles) : [],
        date: theirs.date, roster_month_id: theirs.roster_month_id,
        start: startTimeOf(theirs, ctx.shiftTypes), end: endTimeOf(theirs, ctx.shiftTypes),
        hours: Number(ctx.shiftTypes[theirs.shift_type_id]?.duration_hours || 0),
      })
    }
  }
  const byName = (a, b) => surnameOf(ctx.profiles, a.target_id).localeCompare(surnameOf(ctx.profiles, b.target_id))
  out.candidates.sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.start || '').localeCompare(b.start || '') || byName(a, b))
  out.unavailable = pool.filter(id => !offered.has(id) && !sameShift.has(id)).length
  return out
}

// ── review: the check as it stands now, for the reply and approval screens ─
// An administrator sees every finding and both doctors' hours. A doctor
// sees their own hours, and the wording of a finding only when it is about
// them. A rule that needs an administrator is explained to both doctors;
// only what blocks the swap on the other doctor's side stays unsaid.
export async function reviewRequest(store, actor, body, now = Date.now()) {
  const request = await requestOr404(store, body?.request_id)
  const isAdmin = actor.profile?.is_admin === true
  const myRows = request.targets.filter(t => t.target_id === actor.id)
  if (!isAdmin && request.requester_id !== actor.id && myRows.length === 0) fail(403, 'This request was not sent to you.')

  const row = request.target_id
    ? { target_id: request.target_id, target_entry_id: request.target_entry_id }
    : (myRows.find(t => t.id === body?.target_row_id) || myRows.find(t => t.status === 'pending') || myRows[0]
      // The requester or an administrator looking at one colleague's offer.
      || (myRows.length === 0 ? request.targets.find(t => t.id === body?.target_row_id) || request.targets.find(t => t.status === 'pending') : null)
      || null)
  const open = OPEN.includes(request.status)
  if (!row || !open) {
    return { request_id: request.id, status: request.status, live: false, tier: null, findings: isAdmin ? request.admin_reasons || [] : [], hours: {}, within_48_hours: false }
  }
  const ctx = await contextFor(store, {
    requesterId: request.requester_id, requesterEntryId: request.requester_entry_id,
    targets: [row], excludeRequestId: request.id,
  })
  const result = check(ctx, { kind: request.kind, requesterId: request.requester_id, requesterEntryId: request.requester_entry_id, target: row, now })
  const findings = findingsVisibleTo(result.findings, actor.id, isAdmin, ctx.profiles)
  const hours = Object.fromEntries(Object.entries(result.hours).filter(([id]) => isAdmin || id === actor.id))
  return {
    request_id: request.id, status: request.status, live: true, tier: result.tier,
    findings: [...new Map(findings.map(f => [`${f.code}:${f.doctorId}:${f.message}`, f])).values()],
    hours, within_48_hours: result.findings.some(f => f.code === 'inside_48_hours'),
  }
}

// ── create ───────────────────────────────────────────────────────────────
export async function createRequest(store, actor, body, now = Date.now()) {
  if (body?.kind === 'cover') fail(422, NO_COVER)
  const kind = 'swap'
  const entryId = body?.entry_id
  if (!isId(entryId)) fail(400, 'Which of your shifts?')
  const targets = cleanTargets(body?.targets, kind)
  const reason = text(body?.reason)
  if (targets.some(t => t.target_id === actor.id)) fail(400, 'You cannot ask yourself.')

  const ctx = await contextFor(store, { requesterId: actor.id, requesterEntryId: entryId, targets })
  const entry = ctx.entriesById[entryId]
  if (!entry) fail(404, 'That shift is no longer on the roster.')
  if (entry.profile_id !== actor.id) fail(403, 'You can only ask to swap your own shift.')

  let needsAdmin = kind === 'cover'
  for (const target of targets) {
    const result = check(ctx, { kind, requesterId: actor.id, requesterEntryId: entryId, target, now })
    if (result.tier === 'blocked') {
      fail(422, blockedMessageFor(result, actor.id, `${fullNameOf(ctx.profiles, target.target_id)} is not available for this swap.`))
    }
    if (result.tier === 'admin') needsAdmin = true
  }
  if (needsAdmin && !reason) fail(422, 'Give a reason. This request will need admin approval.')

  let requestId
  try {
    requestId = await store.createRequest({
      requesterId: actor.id, entryId, kind, reason,
      expiresAt: swapExpiresAt(entry, ctx.shiftTypes, now), targets,
    })
  } catch (err) {
    if (err?.code === 'duplicate') fail(409, 'This shift is already in a swap request.')
    throw err
  }
  const request = { id: requestId, kind, requester_id: actor.id, requester_entry_id: entryId }
  await deliver(store, requestId, targets.map(t => askMessage(ctx, request, t)))
  return { request_id: requestId, status: 'pending', needs_admin: needsAdmin }
}

// ── update_targets ───────────────────────────────────────────────────────
export async function updateTargets(store, actor, body, now = Date.now()) {
  const request = await requestOr404(store, body?.request_id)
  if (request.requester_id !== actor.id) fail(403, 'Only the person who made the request can change who is asked.')
  if (request.status !== 'pending') fail(409, 'This request can no longer be changed.')

  const withdrawIds = Array.isArray(body?.withdraw) ? body.withdraw.filter(isId) : []
  const add = Array.isArray(body?.add) && body.add.length > 0 ? cleanTargets(body.add, request.kind) : []
  const pendingKeys = new Set(request.targets.filter(t => t.status === 'pending').map(t => `${t.target_id}:${t.target_entry_id}`))
  const fresh = add.filter(t => !pendingKeys.has(`${t.target_id}:${t.target_entry_id}`))
  if (fresh.some(t => t.target_id === actor.id)) fail(400, 'You cannot ask yourself.')
  const reason = text(body?.reason) || text(request.requester_notes)
  const messages = []
  const ctx = await contextFor(store, {
    requesterId: actor.id, requesterEntryId: request.requester_entry_id,
    targets: [...fresh, ...request.targets], excludeRequestId: request.id,
  })

  if (fresh.length > 0) {
    const stillAsked = request.targets.filter(t => t.status === 'pending' && !withdrawIds.includes(t.id)).length
    if (stillAsked + fresh.length > MAX_TARGETS) fail(400, `Ask at most ${MAX_TARGETS} colleagues at once.`)
    let needsAdmin = request.kind === 'cover'
    for (const target of fresh) {
      const result = check(ctx, { kind: request.kind, requesterId: request.requester_id, requesterEntryId: request.requester_entry_id, target, now })
      if (result.tier === 'blocked') {
        fail(422, blockedMessageFor(result, actor.id, `${fullNameOf(ctx.profiles, target.target_id)} is not available for this swap.`))
      }
      if (result.tier === 'admin') needsAdmin = true
    }
    if (needsAdmin && !reason) fail(422, 'Give a reason. This request will need admin approval.')
  }
  if (text(body?.reason) && text(body.reason) !== text(request.requester_notes)) {
    await store.updateRequest(request.id, { requester_notes: text(body.reason) }, { status: 'pending' })
  }

  for (const id of withdrawIds) {
    const row = request.targets.find(t => t.id === id)
    if (!row || row.status !== 'pending') continue
    if (await store.updateTarget(id, { status: 'withdrawn' }, { status: 'pending' })) {
      const d = namesFor(ctx, request, row)
      messages.push({ to: row.target_id, type: 'swap_cancelled', title: 'Swap request withdrawn', body: `${d.requester} no longer needs a reply from you about ${d.mine}.` })
    }
  }
  if (fresh.length > 0) {
    await store.addTargets(request.id, fresh)
    for (const t of fresh) messages.push(askMessage(ctx, request, t))
  }
  await deliver(store, request.id, messages)
  return { request_id: request.id, status: 'pending', added: fresh.length }
}

// ── cancel ───────────────────────────────────────────────────────────────
export async function cancelRequest(store, actor, body, now = Date.now()) {
  const request = await requestOr404(store, body?.request_id)
  if (request.requester_id !== actor.id) fail(403, 'Only the person who made the request can cancel it.')
  if (request.status === 'cancelled') return { request_id: request.id, status: 'cancelled' }
  if (request.status !== 'pending') fail(409, 'A colleague has already accepted. Only an administrator can undo this now.')
  const changed = await store.updateRequest(request.id, {
    status: 'cancelled', cancelled_by: actor.id, cancelled_at: new Date(now).toISOString(),
  }, { status: 'pending' })
  if (!changed) fail(409, 'A colleague has just accepted. Only an administrator can undo this now.')
  const pending = request.targets.filter(t => t.status === 'pending')
  await store.updateTargetsOfRequest(request.id, { status: 'withdrawn' }, { status: 'pending' })
  const ctx = await contextFor(store, { requesterId: request.requester_id, requesterEntryId: request.requester_entry_id, targets: pending })
  const d = namesFor(ctx, request, null)
  const people = [...new Set(pending.map(t => t.target_id))]
  await deliver(store, request.id, people.map(to => ({
    to, type: 'swap_cancelled', title: 'Swap request cancelled', body: `${d.requester} cancelled the swap request for ${d.mine}. You do not need to reply.`,
  })))
  return { request_id: request.id, status: 'cancelled' }
}

// ── decline ──────────────────────────────────────────────────────────────
function rowsOf(request, actorId, targetRowId) {
  const rows = request.targets.filter(t => t.target_id === actorId && (!targetRowId || t.id === targetRowId))
  if (rows.length === 0) fail(403, 'This request was not sent to you.')
  return rows
}

export async function declineRequest(store, actor, body, now = Date.now()) {
  const request = await requestOr404(store, body?.request_id)
  const rows = rowsOf(request, actor.id, body?.target_row_id)
  const pending = rows.filter(t => t.status === 'pending')
  if (pending.length === 0) {
    if (rows.some(t => t.status === 'declined')) return { request_id: request.id, status: request.status, declined: 0 }
    fail(409, 'This request is no longer waiting for your reply.')
  }
  let declined = 0
  for (const row of pending) {
    if (await store.updateTarget(row.id, {
      status: 'declined', response_note: text(body?.note) || null, responded_at: new Date(now).toISOString(),
    }, { status: 'pending' })) declined += 1
  }
  if (declined > 0) {
    const ctx = await contextFor(store, { requesterId: request.requester_id, requesterEntryId: request.requester_entry_id, targets: pending })
    const d = namesFor(ctx, request, pending[0])
    await deliver(store, request.id, [{
      to: request.requester_id, type: 'swap_declined', title: 'Swap request declined', body: `${d.target} declined your swap request for ${d.mine}.`,
    }])
  }
  // The request stays pending even with nobody left, so the requester can ask others.
  return { request_id: request.id, status: request.status, declined }
}

// ── accept ───────────────────────────────────────────────────────────────
const FILLED = 'This swap has just been filled.'

export async function acceptRequest(store, actor, body, now = Date.now()) {
  const request = await requestOr404(store, body?.request_id)
  const rows = rowsOf(request, actor.id, body?.target_row_id)
  if (rows.length > 1 && !isId(body?.target_row_id)) fail(400, 'Which of your shifts are you accepting for?')
  const row = rows[0]
  if (row.status === 'accepted') return { request_id: request.id, status: request.status, result: 'already' }
  if (request.status !== 'pending') {
    fail(409, OPEN.includes(request.status) || request.status === 'completed' ? FILLED : 'This request is no longer open.')
  }
  if (row.status !== 'pending') fail(409, row.status === 'filled' ? FILLED : 'This request is no longer waiting for your reply.')
  if (request.expires_at && new Date(request.expires_at).getTime() <= now) fail(409, 'This request has expired.')

  const ctx = await contextFor(store, {
    requesterId: request.requester_id, requesterEntryId: request.requester_entry_id,
    targets: request.targets, excludeRequestId: request.id,
  })
  const d = namesFor(ctx, request, row)
  const result = check(ctx, { kind: request.kind, requesterId: request.requester_id, requesterEntryId: request.requester_entry_id, target: row, now })

  if (result.tier === 'blocked') {
    await store.updateTarget(row.id, {
      status: 'declined', response_note: 'Could not be accepted: the roster has changed.', responded_at: new Date(now).toISOString(),
    }, { status: 'pending' })
    const mine = blockedMessageFor(result, actor.id, 'This swap is no longer possible.')
    await deliver(store, request.id, [
      { to: request.requester_id, type: 'swap_declined', title: 'Swap could not be accepted', body: `${d.target} tried to accept your swap request for ${d.mine}, but it is no longer possible. ${blockedMessageFor(result, request.requester_id, '')}`.trim() },
      { to: actor.id, type: 'swap_declined', title: 'Swap could not be accepted', body: mine },
    ])
    fail(422, mine, { blocked: true })
  }

  const needsAdmin = result.tier === 'admin'
  const others = [...new Set(request.targets.filter(t => t.status === 'pending' && t.target_id !== actor.id).map(t => t.target_id))]
  let commit
  try {
    commit = await store.commitAccept({
      requestId: request.id, targetRowId: row.id, actorId: actor.id,
      needsAdmin, adminReasons: needsAdmin ? result.findings : null, note: text(body?.note),
    })
  } catch (err) {
    if (err?.code === 'stale') fail(409, 'The roster changed while you were accepting. Open the request again.')
    throw err
  }
  if (commit.result === 'already') return { request_id: request.id, status: commit.status, result: 'already' }
  if (commit.result === 'filled') fail(409, FILLED)
  if (commit.result === 'expired') fail(409, 'This request has expired.')
  if (commit.result !== 'completed' && commit.result !== 'awaiting_admin') fail(409, 'This request is no longer open.')

  const filled = others.map(to => ({
    to, type: 'swap_filled', email: true, title: `Swap filled: ${d.mine}`,
    body: `${d.requester}'s swap request for ${d.mine} has been filled by someone else. You do not need to reply.`,
  }))
  const admins = (await store.listAdminIds()).filter(id => id !== actor.id)
  const what = request.kind === 'cover' ? `${d.target} covers ${d.requester}'s shift on ${d.mine}` : `${d.target} now works ${d.mine} and ${d.requester} works ${d.theirs}`

  if (commit.result === 'completed') {
    await deliver(store, request.id, [
      { to: request.requester_id, type: 'swap_applied', email: true, title: `Swapped: ${d.mine}`, body: `${d.target} accepted. The roster is updated: you now work ${d.theirs}, and ${d.target} works ${d.mine}.` },
      { to: actor.id, type: 'swap_applied', email: true, title: `Swapped: ${d.mine}`, body: `You accepted ${d.requester}'s request. The roster is updated: you now work ${d.mine}, and ${d.requester} works ${d.theirs}.` },
      ...filled,
      ...admins.map(to => ({ to, type: 'swap_applied', title: 'Swap applied', body: `No rules broken, so the roster was updated: ${what}.` })),
    ])
    return { request_id: request.id, status: 'completed', result: 'completed', batch_id: commit.batch_id || null }
  }
  await deliver(store, request.id, [
    { to: request.requester_id, type: 'swap_accepted', email: true, title: `Waiting for admin: ${d.mine}`, body: `${d.target} accepted your request for ${d.mine}. An administrator now decides. The roster does not change until then.` },
    ...filled,
    ...admins.map(to => ({ to, type: 'swap_needs_admin', email: true, title: `Swap needs approval: ${d.mine}`, body: `${d.requester} and ${d.target} have agreed a ${request.kind === 'cover' ? 'cover' : 'swap'} for ${d.mine} that needs your decision.` })),
  ])
  return { request_id: request.id, status: 'awaiting_admin', result: 'awaiting_admin', findings: result.findings }
}

// ── approve / reject (administrators) ────────────────────────────────────
function adminOnly(actor) {
  if (actor.profile?.is_admin !== true) fail(403, 'Administrators only.')
}

export async function approveRequest(store, actor, body, now = Date.now()) {
  adminOnly(actor)
  const request = await requestOr404(store, body?.request_id)
  if (request.status === 'completed') return { request_id: request.id, status: 'completed', result: 'already' }
  if (request.status !== 'awaiting_admin') fail(409, 'This request is not waiting for approval.')
  const winner = { target_id: request.target_id, target_entry_id: request.target_entry_id }
  const ctx = await contextFor(store, {
    requesterId: request.requester_id, requesterEntryId: request.requester_entry_id,
    targets: [winner], excludeRequestId: request.id,
  })
  const result = check(ctx, { kind: request.kind, requesterId: request.requester_id, requesterEntryId: request.requester_entry_id, target: winner, now })
  if (result.tier === 'blocked') {
    const blocked = result.findings.filter(f => f.tier === 'blocked')
    fail(422, `This swap can no longer be applied. ${blocked.map(f => f.message).join(' ')}`, { blocked: true, findings: blocked })
  }
  let commit
  try {
    commit = await store.commitApprove({ requestId: request.id, adminId: actor.id, note: text(body?.note) })
  } catch (err) {
    if (err?.code === 'stale') fail(422, 'This swap can no longer be applied. The roster has changed since it was accepted.', { blocked: true, findings: [] })
    throw err
  }
  if (commit.result === 'already') return { request_id: request.id, status: 'completed', result: 'already' }
  if (commit.result !== 'completed') fail(409, 'This request is not waiting for approval.')
  const d = namesFor(ctx, request, winner)
  const note = text(body?.note) ? ` Note from admin: ${text(body.note)}` : ''
  await deliver(store, request.id, [
    { to: request.requester_id, type: 'swap_approved', email: true, title: `Swap approved: ${d.mine}`, body: request.kind === 'cover' ? `An administrator approved it. ${d.target} now covers your shift on ${d.mine}.${note}` : `An administrator approved it. You now work ${d.theirs}, and ${d.target} works ${d.mine}.${note}` },
    { to: request.target_id, type: 'swap_approved', email: true, title: `Swap approved: ${d.mine}`, body: request.kind === 'cover' ? `An administrator approved it. You now cover ${d.requester}'s shift on ${d.mine}.${note}` : `An administrator approved it. You now work ${d.mine}, and ${d.requester} works ${d.theirs}.${note}` },
  ])
  return { request_id: request.id, status: 'completed', result: 'completed', batch_id: commit.batch_id || null }
}

export async function rejectRequest(store, actor, body, now = Date.now()) {
  adminOnly(actor)
  const request = await requestOr404(store, body?.request_id)
  if (request.status === 'admin_rejected') return { request_id: request.id, status: 'admin_rejected' }
  if (request.status !== 'awaiting_admin') fail(409, 'This request is not waiting for approval.')
  // admin_approved_by / _at record who decided and when, whichever way.
  const changed = await store.updateRequest(request.id, {
    status: 'admin_rejected', admin_notes: text(body?.note) || null,
    admin_approved_by: actor.id, admin_approved_at: new Date(now).toISOString(),
  }, { status: 'awaiting_admin' })
  if (!changed) fail(409, 'This request is not waiting for approval.')
  const winner = { target_id: request.target_id, target_entry_id: request.target_entry_id }
  const ctx = await contextFor(store, { requesterId: request.requester_id, requesterEntryId: request.requester_entry_id, targets: [winner] })
  const d = namesFor(ctx, request, winner)
  const note = text(body?.note) ? ` Suggestion from admin: ${text(body.note)}` : ''
  await deliver(store, request.id, [request.requester_id, request.target_id].map(to => ({
    to, type: 'swap_rejected', email: true, title: `Swap not approved: ${d.mine}`,
    body: `An administrator did not approve the ${request.kind === 'cover' ? 'cover' : 'swap'} for ${d.mine}. The roster has not changed.${note}`,
  })))
  return { request_id: request.id, status: 'admin_rejected' }
}

// ── system_email (the database's trigger and hourly job) ─────────────────
// The in-app notices were already written by the database; this only
// sends the matching emails, and only to people who are part of the request.
const SYSTEM_EVENTS = {
  roster_changed: (d, r) => ({ title: `Swap request cancelled: ${d.mine}`, body: `The swap request for ${d.mine} was cancelled. ${r.cancel_reason || 'The roster changed.'}` }),
  undone: d => ({ title: `Swap undone: ${d.mine}`, body: `An administrator undid the swap for ${d.mine}. The roster is back as it was.` }),
  admin_reminder: d => ({ title: `Swap still needs a decision: ${d.mine}`, body: `A swap for ${d.mine} is waiting for approval and a shift in it starts within 24 hours.` }),
}

export async function systemEmail(store, body) {
  const build = SYSTEM_EVENTS[body?.event]
  if (!build) fail(400, 'Unknown event.')
  const request = await requestOr404(store, body?.request_id)
  const admins = body.event === 'admin_reminder' ? await store.listAdminIds() : []
  const allowed = new Set([request.requester_id, request.target_id, ...request.targets.map(t => t.target_id), ...admins].filter(Boolean))
  const recipients = [...new Set(Array.isArray(body?.recipients) ? body.recipients : [])].filter(id => allowed.has(id))
  const ctx = await contextFor(store, { requesterId: request.requester_id, requesterEntryId: request.requester_entry_id, targets: [] })
  const mail = build(namesFor(ctx, request, null), request)
  await store.email(request.id, recipients.map(to => ({ to, ...mail, email: true })))
  return { sent: recipients.length }
}

export const USER_ACTIONS = {
  candidates: listCandidates,
  review: reviewRequest,
  create: createRequest,
  update_targets: updateTargets,
  cancel: cancelRequest,
  decline: declineRequest,
  accept: acceptRequest,
  approve: approveRequest,
  reject: rejectRequest,
}
