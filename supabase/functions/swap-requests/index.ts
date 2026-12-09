// swap-requests — every state change of a staff swap.
//
// A doctor cannot write to roster_entries, swap_requests or
// swap_request_targets, and cannot notify another user, so the browser
// never updates those tables for a swap. It calls this function, which
// checks the caller, re-reads state, runs the rule check on fresh data
// (../_shared/swapRules.js, the same file the browser runs for display)
// and only then writes, with the service role.
//
// Two kinds of caller:
//
//   A signed-in user        Authorization: Bearer <their JWT>
//     { action: 'create',         entry_id, kind: 'swap' | 'cover', reason?, targets: [{ target_id, target_entry_id? }] }
//     { action: 'update_targets', request_id, add?: [...], withdraw?: [target row ids], reason? }
//     { action: 'cancel',         request_id }
//     { action: 'decline',        request_id, target_row_id?, note? }
//     { action: 'accept',         request_id, target_row_id?, note? }
//     { action: 'approve',        request_id, note? }      administrators
//     { action: 'reject',         request_id, note? }      administrators
//
//   The database            x-rotacat-webhook-secret: <SWAP_REQUESTS_SECRET>
//     { action: 'system_email', event, request_id, recipients }
//     sent through pg_net by the roster trigger and the hourly job, which
//     have already written the in-app notices and only need the emails.
//
// verify_jwt is OFF (deploy with --no-verify-jwt) because the database has
// no user session; the JWT is checked here instead, exactly as
// admin-staff-credentials does. What each action does is in actions.js.

import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { ActionError, USER_ACTIONS, systemEmail } from './actions.js'
import { createStore } from './store.ts'

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } })

// Constant-time, so the secret cannot be guessed from response timing.
function secretsMatch(a: string, b: string): boolean {
  const enc = new TextEncoder()
  const x = enc.encode(a), y = enc.encode(b)
  if (x.length !== y.length) return false
  let diff = 0
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i]
  return diff === 0
}

function background(task: Promise<unknown>) {
  const quiet = task.catch(err => console.error('swap-requests: background task failed:', err instanceof Error ? err.message : err))
  // deno-lint-ignore no-explicit-any
  const runtime = (globalThis as any).EdgeRuntime
  if (runtime?.waitUntil) runtime.waitUntil(quiet)
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS })
  if (req.method !== 'POST') return json(405, { error: 'POST only' })

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return json(400, { error: 'Body must be JSON.' })
  }

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const store = createStore(admin, { appUrl: Deno.env.get('APP_URL') ?? null, background })

  try {
    // ── The database ────────────────────────────────────────────────────
    const presented = req.headers.get('x-rotacat-webhook-secret')
    if (presented !== null) {
      const expected = Deno.env.get('SWAP_REQUESTS_SECRET')
      if (!expected) {
        console.error('SWAP_REQUESTS_SECRET is not set; refusing every database call.')
        return json(500, { error: 'Function is not configured.' })
      }
      if (!secretsMatch(presented, expected)) return json(401, { error: 'Unauthorized' })
      if (body.action !== 'system_email') return json(400, { error: 'Unknown action.' })
      return json(200, await systemEmail(store, body))
    }

    // ── A signed-in user ────────────────────────────────────────────────
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
    if (!jwt) return json(401, { error: 'Sign in first.' })
    const { data: caller, error: callerError } = await admin.auth.getUser(jwt)
    if (callerError || !caller?.user) return json(401, { error: 'Sign in again.' })
    const profile = await store.getProfile(caller.user.id)
    if (!profile || profile.is_approved !== true) return json(403, { error: 'Your account is not approved.' })

    const action = USER_ACTIONS[body.action as keyof typeof USER_ACTIONS]
    if (!action) return json(400, { error: 'Unknown action.' })
    return json(200, await action(store, { id: caller.user.id, profile }, body, Date.now()))
  } catch (err) {
    if (err instanceof ActionError) return json(err.status, { error: err.message, ...err.extra })
    console.error(`swap-requests: ${String(body.action)} failed:`, err instanceof Error ? err.message : err)
    return json(500, { error: 'Something went wrong. Please try again.' })
  }
})
