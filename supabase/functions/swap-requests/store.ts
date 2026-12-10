// The real database behind actions.js. Everything here runs with the
// service role: actions.js has already decided who may do what.
//
// The three writes that must be all-or-nothing (create, accept, approve)
// are database functions (supabase/migrations/20261209100100_staff_swaps.sql);
// the rest are single guarded updates ("only while still pending").

import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2'
import { swapEntriesWindow, OPEN_REQUEST_STATUSES } from '../_shared/swapRules.js'
import { sendSwapEmail } from './email.ts'

const ENTRY_COLUMNS = 'id, roster_month_id, date, shift_type_id, profile_id, is_locum, locum_name, locum_contact_id, counts_toward_contract_hours, extra_hours, vacated_profile_id, start_time_override, end_time_override, is_manual_override'
const PROFILE_COLUMNS = 'id, name, surname, role, category, contract_type, swap_group, is_active, is_approved, is_admin, weekend_day_saturday_only, scheduled_inactive_date'
const PAGE = 1000

type Row = Record<string, unknown>
type Message = { to: string; type: string; title: string; body: string; email?: boolean; detail?: [string, string][] | null }

function must<T>(result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message)
  return result.data as T
}

// PostgREST returns at most 1000 rows a call; twenty doctors over three
// months is more than that.
// deno-lint-ignore no-explicit-any
async function fetchAll(build: () => any): Promise<Row[]> {
  const rows: Row[] = []
  for (let from = 0; ; from += PAGE) {
    const page = must<Row[]>(await build().range(from, from + PAGE - 1))
    rows.push(...page)
    if (page.length < PAGE) return rows
  }
}

export function createStore(db: SupabaseClient, opts: { appUrl: string | null; background: (task: Promise<unknown>) => void }) {
  const store = {
    log: (line: string) => console.error(line),

    async getProfile(id: string) {
      return must<Row | null>(await db.from('profiles').select(PROFILE_COLUMNS).eq('id', id).maybeSingle())
    },

    async getRequest(id: string) {
      const request = must<Row | null>(await db.from('swap_requests').select('*').eq('id', id).maybeSingle())
      if (!request) return null
      const targets = must<Row[]>(await db.from('swap_request_targets').select('*').eq('swap_request_id', id).order('created_at'))
      return { ...request, targets }
    },

    // Everyone a doctor could swap with: active, approved seniors and
    // juniors (the rules decide when the two groups may mix). Consultants
    // are out of scope for now.
    async listSwapPool() {
      return must<Row[]>(await db.from('profiles').select('id')
        .eq('role', 'doctor').in('swap_group', ['senior', 'junior']).eq('is_active', true).eq('is_approved', true)
        .neq('category', 'Consultant').neq('category', 'Locum')).map(p => p.id as string)
    },

    // The last day of the last published roster: nothing later is offered.
    async lastPublishedDate() {
      const rows = must<Row[]>(await db.from('roster_months').select('year, month')
        .eq('status', 'published').is('deleted_at', null).order('year', { ascending: false }).order('month', { ascending: false }).limit(1))
      if (rows.length === 0) return null
      const { year, month } = rows[0] as { year: number; month: number }
      return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10)
    },

    // `dates` widens the window beyond the picked shifts; `indexAll` puts
    // every loaded shift in entriesById (the candidate list checks them all).
    async loadContext({ entryIds, profileIds, excludeRequestId, dates = [], indexAll = false }: { entryIds: string[]; profileIds: string[]; excludeRequestId: string | null; dates?: string[]; indexAll?: boolean }) {
      const picked = entryIds.length > 0
        ? must<Row[]>(await db.from('roster_entries').select(ENTRY_COLUMNS).in('id', entryIds))
        : []
      const entriesById = Object.fromEntries(picked.map(e => [e.id as string, e]))

      const [shiftTypeRows, monthRows, constraintRows, profileRows, rotationRows, openRows] = await Promise.all([
        db.from('shift_types').select('id, code, start_time, end_time, duration_hours, is_night_shift, shift_rank, day_type').then(must<Row[]>),
        db.from('roster_months').select('id, status, deleted_at').then(must<Row[]>),
        db.from('constraints').select('key, value').then(must<Row[]>),
        db.from('profiles').select(PROFILE_COLUMNS).in('id', profileIds).then(must<Row[]>),
        db.from('intern_rotations').select('doctor_id, start_date, end_date').in('doctor_id', profileIds).then(must<Row[]>),
        db.from('swap_requests').select('id, status, requester_entry_id, target_entry_id').in('status', OPEN_REQUEST_STATUSES).then(must<Row[]>),
      ])
      const rosterMonths = Object.fromEntries(monthRows.map(m => [m.id as string, m]))

      let entries: Row[] = []
      let leave: Row[] = []
      let publicHolidays: string[] = []
      // Everyone on the roster in the window, for senior cover.
      const cover: { entries: Row[]; seniorIds: string[] } = { entries: [], seniorIds: [] }
      if (picked.length > 0) {
        const { from, to } = swapEntriesWindow([...picked.map(e => e.date as string), ...dates])
        // Only rosters staff can see count toward a doctor's schedule: a
        // draft or binned month is not their roster yet.
        const live = new Set(monthRows.filter(m => !m.deleted_at && (m.status === 'published' || m.status === 'archived')).map(m => m.id))
        entries = (await fetchAll(() => db.from('roster_entries').select(ENTRY_COLUMNS)
          .in('profile_id', profileIds).gte('date', from).lte('date', to).order('date').order('id')))
          .filter(e => live.has(e.roster_month_id))
        leave = await fetchAll(() => db.from('leave_requests').select('profile_id, date_from, date_to')
          .in('profile_id', profileIds).eq('status', 'approved').lte('date_from', to).gte('date_to', from).order('date_from').order('id'))
        cover.entries = (await fetchAll(() => db.from('roster_entries').select('id, roster_month_id, date, shift_type_id, profile_id, is_locum, locum_name, locum_contact_id')
          .gte('date', from).lte('date', to).order('date').order('id')))
          .filter(e => live.has(e.roster_month_id))
        cover.seniorIds = must<Row[]>(await db.from('profiles').select('id')
          .eq('role', 'doctor').eq('swap_group', 'senior').neq('category', 'Consultant').neq('category', 'Locum')).map(p => p.id as string)
        if (indexAll) for (const e of entries) if (!entriesById[e.id as string]) entriesById[e.id as string] = e
        publicHolidays = must<Row[]>(await db.from('public_holidays').select('date').gte('date', from).lte('date', to)).map(h => h.date as string)
      }

      return {
        entriesById,
        entries,
        shiftTypes: Object.fromEntries(shiftTypeRows.map(s => [s.id as string, s])),
        rosterMonths,
        leave,
        profiles: Object.fromEntries(profileRows.map(p => [p.id as string, p])),
        constraints: Object.fromEntries(constraintRows.map(c => [c.key as string, c.value])),
        publicHolidays,
        cover,
        rotations: rotationRows,
        // The requester's shift of any other open request, and both shifts
        // of one that is waiting for an administrator.
        lockedEntryIds: openRows
          .filter(r => r.id !== excludeRequestId)
          .flatMap(r => [r.requester_entry_id, r.status === 'awaiting_admin' ? r.target_entry_id : null])
          .filter(Boolean),
      }
    },

    async createRequest(input: { requesterId: string; entryId: string; kind: string; reason: string; expiresAt: string; targets: Row[] }) {
      const { data, error } = await db.rpc('swap_create', {
        p_requester_id: input.requesterId, p_entry_id: input.entryId, p_kind: input.kind,
        p_reason: input.reason, p_expires_at: input.expiresAt, p_targets: input.targets,
      })
      if (error) {
        if (error.code === '23505') throw Object.assign(new Error('duplicate'), { code: 'duplicate' })
        throw new Error(error.message)
      }
      return data as string
    },

    async addTargets(requestId: string, targets: Row[]) {
      // Someone asked, removed, and asked again goes back to waiting.
      must(await db.from('swap_request_targets').upsert(
        targets.map(t => ({
          swap_request_id: requestId, target_id: t.target_id, target_entry_id: t.target_entry_id ?? null,
          status: 'pending', response_note: null, responded_at: null,
        })),
        { onConflict: 'swap_request_id,target_id,target_entry_id' },
      ).select('id'))
    },

    async commitAccept(input: { requestId: string; targetRowId: string; actorId: string; needsAdmin: boolean; adminReasons: unknown; note: string }) {
      const { data, error } = await db.rpc('swap_commit_accept', {
        p_request_id: input.requestId, p_target_row_id: input.targetRowId, p_actor_id: input.actorId,
        p_needs_admin: input.needsAdmin, p_admin_reasons: input.adminReasons, p_note: input.note,
      })
      if (error) {
        if (error.message.includes('SWAP_STALE')) throw Object.assign(new Error('stale'), { code: 'stale' })
        throw new Error(error.message)
      }
      return data as { result: string; status?: string; batch_id?: string }
    },

    async commitApprove(input: { requestId: string; adminId: string; note: string }) {
      const { data, error } = await db.rpc('swap_commit_approve', {
        p_request_id: input.requestId, p_admin_id: input.adminId, p_note: input.note,
      })
      if (error) {
        if (error.message.includes('SWAP_STALE')) throw Object.assign(new Error('stale'), { code: 'stale' })
        throw new Error(error.message)
      }
      return data as { result: string; status?: string; batch_id?: string }
    },

    // The three guarded updates: true when a row actually changed.
    async updateRequest(id: string, patch: Row, where: { status: string }) {
      return must<Row[]>(await db.from('swap_requests').update(patch).eq('id', id).eq('status', where.status).select('id')).length > 0
    },
    async updateTarget(id: string, patch: Row, where: { status: string }) {
      return must<Row[]>(await db.from('swap_request_targets').update(patch).eq('id', id).eq('status', where.status).select('id')).length > 0
    },
    async updateTargetsOfRequest(requestId: string, patch: Row, where: { status: string }) {
      must(await db.from('swap_request_targets').update(patch).eq('swap_request_id', requestId).eq('status', where.status).select('id'))
    },

    async listAdminIds() {
      return must<Row[]>(await db.from('profiles').select('id').eq('is_admin', true).eq('is_active', true).eq('is_approved', true)).map(p => p.id as string)
    },

    async notify(requestId: string, messages: Message[]) {
      must(await db.from('notifications').insert(messages.map(m => ({
        profile_id: m.to, type: m.type, title: m.title, body: m.body, link: `/swaps?request=${requestId}`,
      }))).select('id'))
    },

    // Sent after the response has gone: a slow mail server must not keep a
    // doctor waiting on "Accept", and a failed email never fails the action.
    async email(requestId: string, messages: Message[]) {
      if (messages.length === 0) return
      opts.background((async () => {
        const names = must<Row[]>(await db.from('profiles').select('id, name').in('id', messages.map(m => m.to)))
        const firstNameOf = Object.fromEntries(names.map(p => [p.id as string, String(p.name ?? '').trim()]))
        for (const m of messages) {
          try {
            const { data, error } = await db.auth.admin.getUserById(m.to)
            const to = data?.user?.email
            if (error || !to) throw new Error(error?.message || 'no email address')
            await sendSwapEmail({ to, firstName: firstNameOf[m.to] || 'there', title: m.title, body: m.body, detail: m.detail ?? null, appUrl: opts.appUrl, requestId })
            console.log(`swap-requests: sent ${m.type} email for ${requestId}`)
          } catch (err) {
            // Recipient id and outcome only, never the body.
            console.error(`swap-requests: ${m.type} email to ${m.to} for ${requestId} failed:`, err instanceof Error ? err.message : err)
          }
        }
      })())
    },
  }
  return store
}
