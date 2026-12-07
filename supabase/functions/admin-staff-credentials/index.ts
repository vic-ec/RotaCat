// Admin-initiated staff account creation and password regeneration.
//
// Both actions live in one function because they are the same operation
// with different starting points: generate a policy-compliant password
// server-side, attach it to an auth user, flag the profile as
// must_change_password, and email the person their credentials. Splitting
// them would mean two deployed bundles duplicating the generator, the
// email template and the admin check.
//
//   POST { action: 'create',     ...form fields }  → new auth user + profile
//   POST { action: 'regenerate', profileId }       → new password for an existing one
//   POST { action: 'change_email', profileId, email, sendCredentials }
//                                                  → new login email (super-admin only),
//                                                    optionally with a new password sent to it
//   POST { action: 'delete',     profileId }       → remove the auth user (profile cascades)
//
// This runs with the service role key and is therefore the only place in
// the system that can mint credentials. Every request is authenticated as
// a real signed-in user (verify_jwt is on) AND checked against
// profiles.is_admin before anything is created — the JWT alone only proves
// "some logged-in account", which is not enough to create staff.
// `change_email` is narrower still: profiles.is_super_admin only.
//
// The generated password is never logged, never stored, and never returned
// to the caller except in the single case where the email failed to send,
// so the admin can relay it by hand. See email.ts.
import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { generatePassword, meetsPasswordPolicy } from './password.ts'
import { sendWelcomeEmail } from './email.ts'
import {
  EMAIL_PATTERN, DUPLICATE_EMAIL_MESSAGE,
  checkChangeEmailRequest, isSameEmail, isDuplicateEmailError, isResetFor,
} from './changeEmail.ts'
import {
  defaultHoursForCategory,
  defaultSwapGroupForCategory,
  annualLeaveDaysForCategory,
  STAFF_CATEGORIES,
  USER_ROLES,
  CONTRACT_TYPES,
  ROTATION_CATEGORIES,
} from './defaults.ts'

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  })
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

function trimmed(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

// Admin-typed dates arrive as plain YYYY-MM-DD from <input type="date">;
// anything else is a malformed payload rather than a date this function
// should try to coerce.
function optionalDate(value: unknown, field: string): string | null {
  const v = trimmed(value)
  if (!v) return null
  if (!DATE_PATTERN.test(v)) throw new ValidationError(`${field} must be a YYYY-MM-DD date.`)
  return v
}

class ValidationError extends Error {}

// A refusal that carries its own status (403 for a permission refusal).
class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS })
  if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceRoleKey) {
    return json({ error: 'Server is misconfigured: service role credentials are unavailable.' }, 500)
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  // ── Caller must be a signed-in admin ────────────────────────────
  const authHeader = req.headers.get('Authorization') ?? ''
  const jwt = authHeader.replace(/^Bearer\s+/i, '')
  if (!jwt) return json({ error: 'Not signed in.' }, 401)

  const { data: caller, error: callerError } = await admin.auth.getUser(jwt)
  if (callerError || !caller?.user) return json({ error: 'Not signed in.' }, 401)

  const { data: callerProfile, error: callerProfileError } = await admin
    .from('profiles')
    .select('is_admin, is_super_admin')
    .eq('id', caller.user.id)
    .single()
  if (callerProfileError || callerProfile?.is_admin !== true) {
    return json({ error: 'Only an admin can manage staff accounts.' }, 403)
  }

  let payload: Record<string, unknown>
  try {
    payload = await req.json()
  } catch {
    return json({ error: 'Request body must be JSON.' }, 400)
  }

  // APP_URL wins when set (a stable, canonical login link); otherwise the
  // admin's own origin is the app they are standing in, which is the right
  // link for the person they are inviting.
  const appUrl = Deno.env.get('APP_URL') ?? req.headers.get('origin') ?? null

  try {
    if (payload.action === 'create') return await handleCreate(admin, payload, caller.user.id, appUrl)
    if (payload.action === 'regenerate') return await handleRegenerate(admin, payload, appUrl)
    if (payload.action === 'change_email') {
      return await handleChangeEmail(
        admin, payload, { id: caller.user.id, isSuperAdmin: callerProfile.is_super_admin === true }, appUrl,
      )
    }
    if (payload.action === 'delete') return await handleDelete(admin, payload, caller.user.id)
    return json({ error: 'Unknown action.' }, 400)
  } catch (err) {
    if (err instanceof ValidationError) return json({ error: err.message }, 400)
    if (err instanceof HttpError) return json({ error: err.message }, err.status)
    console.error('admin-staff-credentials failed:', err instanceof Error ? err.message : String(err))
    return json({ error: 'Something went wrong. Nothing was changed.' }, 500)
  }
})

// Sends the credentials email and reports whether it went out, rather than
// throwing — creating the account and delivering the password are two
// steps that fail independently, and a delivery failure must not read as
// "the account wasn't created". The caller surfaces the password to the
// admin in that case so they can relay it by hand.
async function deliver(input: { to: string; firstName: string; password: string; appUrl: string | null; isReset: boolean }) {
  try {
    await sendWelcomeEmail(input)
    return { emailSent: true as const }
  } catch (err) {
    // Recipient and outcome only — never the body, never the password.
    console.error(`Credentials email to ${input.to} failed:`, err instanceof Error ? err.message : String(err))
    return {
      emailSent: false as const,
      emailError: err instanceof Error ? err.message : 'Unknown email error.',
    }
  }
}

async function handleCreate(
  admin: ReturnType<typeof createClient>,
  payload: Record<string, unknown>,
  actorId: string,
  appUrl: string | null,
) {
  const email = trimmed(payload.email).toLowerCase()
  const name = trimmed(payload.name)
  const surname = trimmed(payload.surname)
  const phone = trimmed(payload.phone)
  const role = trimmed(payload.role) || 'doctor'
  const rawCategory = trimmed(payload.category)
  const contractType = trimmed(payload.contractType) || 'full'
  const subtype = trimmed(payload.subtype) || null

  if (!EMAIL_PATTERN.test(email)) throw new ValidationError('Enter a valid email address.')
  if (!name) throw new ValidationError('First name is required.')
  if (!surname) throw new ValidationError('Surname is required.')
  if (!phone) throw new ValidationError('Mobile number is required.')
  if (!USER_ROLES.includes(role)) throw new ValidationError('Role must be doctor, locum or clerk.')
  if (!CONTRACT_TYPES.includes(contractType)) throw new ValidationError('Unrecognised contract type.')

  // Same role/category rule the approval flow applies (see approveOne in
  // StaffListPage.jsx), and the same one the profiles category_role_rules
  // CHECK constraint enforces: a clerk has no doctor category at all, and a
  // locum only carries one when it is MO or Registrar.
  const category =
    role === 'doctor' ? (rawCategory || null) :
    role === 'locum'  ? (['MO', 'Registrar'].includes(rawCategory) ? rawCategory : null) :
    null
  if (role === 'doctor' && !category) throw new ValidationError('Category is required for a doctor account.')
  if (category && !STAFF_CATEGORIES.includes(category)) throw new ValidationError('Unrecognised category.')

  // The activity period. A doctor's is set by the admin; a locum or clerk
  // has no fixed-term placement, so their form does not ask and they start
  // today. A start date that is today or already past means the account is
  // active from the moment it is created — the nightly status job only
  // handles starts that are still in the future (it used to handle every
  // start, which left anyone created after that night's run inactive until
  // the next one, even with a start date weeks in the past).
  const today = new Date().toISOString().slice(0, 10)
  const activeFrom = (role === 'doctor' ? optionalDate(payload.activeFrom, 'Active from') : null) ?? today
  const activeUntil = role === 'doctor' ? optionalDate(payload.activeUntil, 'Active until') : null
  if (activeUntil && activeUntil < activeFrom) throw new ValidationError('Active until must be on or after Active from.')
  const startsNow = activeFrom <= today

  // Rotations are optional for interns — an admin may not know the
  // incoming intern's placements yet. When they do, the whole year can be
  // planned up front as a run of blocks rather than just an opening one.
  // A registrar's placement is the activity period itself: they rotate
  // through the EC for the whole of it, so one EC block covering the
  // period is written for them without the form asking.
  const rotations = category === 'Registrar'
    ? [{ rotationType: 'EC', subtype: null, startDate: activeFrom, endDate: activeUntil }]
    : parseRotations(payload.rotations ?? payload.rotation, category, subtype)

  const password = generatePassword()
  // Belt and braces: the generator guarantees this by construction, but a
  // password that somehow failed the policy would be rejected by
  // createUser with a far less obvious error.
  if (!meetsPasswordPolicy(password)) {
    return json({ error: 'Failed to generate a compliant password. Nothing was created.' }, 500)
  }

  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password,
    // Confirmed on the spot: an admin-created account is usable
    // immediately, with no verification link that could expire before the
    // person's start date.
    email_confirm: true,
    user_metadata: { name, surname, phone, role, ...(category ? { category } : {}) },
  })

  if (createError || !created?.user) {
    const message = createError?.message ?? 'Could not create the account.'
    const alreadyExists = isDuplicateEmailError(message)
    throw new ValidationError(
      alreadyExists ? DUPLICATE_EMAIL_MESSAGE : message
    )
  }

  const userId = created.user.id

  // handle_new_user() has already inserted the profile row from the auth
  // user's metadata, with is_active/is_approved false and 0/0 hours. Every
  // admin-supplied value wins over those defaults, written here in one
  // update so the account is never briefly visible as an unapproved
  // registration in the pending queue.
  const hours = defaultHoursForCategory(category, contractType)
  const { error: profileError } = await admin
    .from('profiles')
    .update({
      name,
      surname,
      phone,
      role,
      category,
      contract_type: contractType,
      psych_subcategory: contractType === 'Junior_Doctor_Overtime' ? subtype : null,
      min_hours: hours.min,
      max_hours: hours.max,
      swap_group: defaultSwapGroupForCategory(category),
      // Vetting is not in question here — an admin typed this person's
      // real details, so is_approved is settled at creation and there is
      // no pending-approval step for admin-created accounts.
      is_approved: true,
      approved_by: actorId,
      approved_at: new Date().toISOString(),
      // Active straight away when the start date has arrived; otherwise
      // the existing apply-scheduled-status-changes cron flips is_active
      // once scheduled_active_date comes round.
      is_active: startsNow,
      scheduled_active_date: startsNow ? null : activeFrom,
      scheduled_inactive_date: activeUntil,
      must_change_password: true,
      temp_password_issued_at: new Date().toISOString(),
      email_verified: true,
    })
    .eq('id', userId)

  if (profileError) {
    // Roll the auth user back rather than leaving a half-configured
    // account behind that would surface in the pending-approval queue as
    // if someone had self-registered.
    await admin.auth.admin.deleteUser(userId).catch(() => {})
    throw new Error(`Profile update failed: ${profileError.message}`)
  }

  // Same allotment an approved self-registration gets — without it an
  // admin-created doctor would start with no annual leave balance at all.
  const leaveDays = annualLeaveDaysForCategory(category)
  if (leaveDays !== null) {
    await admin.from('annual_leave_balances').upsert(
      { profile_id: userId, year: new Date().getFullYear(), days_allotted: leaveDays },
      { onConflict: 'profile_id,year' },
    )
  }

  if (rotations.length) {
    const { error: rotationError } = await admin.from('intern_rotations').insert(
      rotations.map(r => ({
        doctor_id: userId,
        rotation_type: r.rotationType,
        subtype: r.subtype,
        start_date: r.startDate,
        end_date: r.endDate,
        created_by: actorId,
      })),
    )
    // A failed rotation insert is not worth destroying a good account
    // over — the admin can add the blocks in the Rotations planner.
    // Reported alongside the success so it isn't silent. Inserted as one
    // statement, so this is all-or-nothing: never a half-planned year.
    if (rotationError) {
      const delivery = await deliver({ to: email, firstName: name, password, appUrl, isReset: false })
      return json({
        ok: true,
        profileId: userId,
        rotationError: rotationError.message,
        ...delivery,
        ...(delivery.emailSent ? {} : { password }),
      })
    }
  }

  const delivery = await deliver({ to: email, firstName: name, password, appUrl, isReset: false })
  return json({
    ok: true,
    profileId: userId,
    ...delivery,
    // Only ever returned when the email did not go out, so the admin has
    // some way to hand the password over. Not persisted anywhere.
    ...(delivery.emailSent ? {} : { password }),
  })
}

type ParsedRotation = { rotationType: string; subtype: string | null; startDate: string; endDate: string | null }

// Validates the form's rotation blocks into rows for intern_rotations.
// Blocks with no start date are the form's own empty rows — an admin who
// added a block and didn't date it — and are dropped rather than rejected.
function parseRotations(input: unknown, category: string | null, subtype: string | null): ParsedRotation[] {
  // `rotation` (one object) was the shape before the form could add more
  // than one block. Still accepted so a browser running a cached copy of
  // the old frontend against this function doesn't have its rotation
  // silently dropped — the two deploys are independent.
  const blocks = Array.isArray(input) ? input : input ? [input] : []
  if (blocks.length === 0) return []

  const parsed: ParsedRotation[] = []
  for (const raw of blocks) {
    const block = (raw ?? {}) as Record<string, unknown>
    if (!trimmed(block.startDate)) continue

    if (!category || !ROTATION_CATEGORIES.includes(category)) {
      throw new ValidationError('Only Intern and Registrar accounts can start with a rotation.')
    }
    const rotationType = trimmed(block.rotationType) || 'EC'
    if (!['EC', 'OT'].includes(rotationType)) throw new ValidationError('Rotation type must be EC or OT.')
    // Registrar rotations are EC-only — the OT concept belongs to the
    // Junior_Doctor_Overtime contract, which registrars never carry (see
    // rotationTypeOptionsForCategory in src/lib/staffDefaults.js).
    if (category === 'Registrar' && rotationType === 'OT') {
      throw new ValidationError('Registrar rotations are EC only.')
    }
    const startDate = optionalDate(block.startDate, 'Rotation start')!
    const endDate = optionalDate(block.endDate, 'Rotation end')
    if (endDate && endDate < startDate) throw new ValidationError('Rotation end must be on or after its start.')

    // A per-block subtype wins; the profile-level one is the fallback for a
    // caller that only sends the block's type. Either way it is dropped on
    // an EC block, which the subtype_only_for_ot CHECK would reject.
    const blockSubtype = block.subtype === undefined ? subtype : (trimmed(block.subtype) || null)
    parsed.push({
      rotationType,
      subtype: rotationType === 'OT' ? blockSubtype : null,
      startDate,
      endDate,
    })
  }

  // Nothing downstream resolves overlapping blocks — rotationForDate takes
  // the first match — so two blocks covering one day would silently pick a
  // winner. Rejected here as well as in the form: this is the only check
  // that holds for any caller.
  const dated = [...parsed].sort((a, b) => a.startDate.localeCompare(b.startDate))
  for (let i = 1; i < dated.length; i++) {
    const prev = dated[i - 1]
    if (prev.endDate === null || prev.endDate >= dated[i].startDate) {
      throw new ValidationError('Rotations overlap — give each block an end date before the next one starts.')
    }
  }

  return parsed
}

async function handleRegenerate(
  admin: ReturnType<typeof createClient>,
  payload: Record<string, unknown>,
  appUrl: string | null,
) {
  const profileId = trimmed(payload.profileId)
  if (!profileId) throw new ValidationError('profileId is required.')

  const issued = await issueTemporaryPassword(admin, profileId, appUrl)
  return json({ ok: true, profileId, ...issued })
}

// The one place a password is issued for an existing account: used by
// `regenerate` and by `change_email` when it is asked to send login
// details. Generates a password, sets it, flags the profile for a forced
// change, and emails it to the account's CURRENT login address — read here
// rather than passed in, so after an email change it is the new one.
//
// Throws if the password could not be set or flagged. A failed email is
// not a throw: the password is already live, so it is reported and handed
// back once for the admin to relay.
async function issueTemporaryPassword(
  admin: ReturnType<typeof createClient>,
  profileId: string,
  appUrl: string | null,
): Promise<{ emailSent: boolean; emailError?: string; password?: string }> {
  const user = await loadAuthUser(admin, profileId)
  if (!user.email) throw new ValidationError('No account found for that person.')
  const target = { user }

  const { data: profile } = await admin
    .from('profiles')
    .select('name, surname')
    .eq('id', profileId)
    .single()

  const password = generatePassword()
  if (!meetsPasswordPolicy(password)) {
    throw new HttpError(500, 'Failed to generate a compliant password. Nothing was changed.')
  }

  // Replacing the password invalidates the previous one immediately. This
  // can be repeated as often as needed — there is no link involved — but
  // the password itself is temporary: it is valid for
  // TEMP_PASSWORD_VALIDITY_DAYS (14) days from temp_password_issued_at,
  // stamped below (see src/lib/tempPassword.js). Each reissue restarts
  // that window.
  //
  // It also confirms the login email. Someone who registered but never
  // entered their emailed code is otherwise refused at sign-in ("Email not
  // confirmed") even with the password an admin has just issued them, and
  // the password goes to that same address, so signing in with it shows
  // the address is theirs. A trigger on auth.users keeps
  // profiles.email_verified in step.
  const { error: updateError } = await admin.auth.admin.updateUserById(profileId, { password, email_confirm: true })
  if (updateError) throw new Error(`Password update failed: ${updateError.message}`)

  const { error: flagError } = await admin
    .from('profiles')
    .update({ must_change_password: true, temp_password_issued_at: new Date().toISOString() })
    .eq('id', profileId)
  // is_approved is deliberately untouched: a reissued password is a
  // credential change, not a re-vetting of who this person is.
  if (flagError) throw new Error(`Could not flag the account for a password change: ${flagError.message}`)

  const delivery = await deliver({
    to: target.user.email,
    firstName: profile?.name || 'there',
    password,
    appUrl,
    // Never signed in → this is effectively their welcome.
    isReset: isResetFor(target.user.last_sign_in_at),
  })

  return {
    ...delivery,
    // Only ever returned when the email did not go out. Not persisted anywhere.
    ...(delivery.emailSent ? {} : { password }),
  }
}

// Reads the auth user behind a profile, telling "there is no such account"
// apart from "the account is there but Auth could not load it". The second
// is a real case, not a theoretical one: login records inserted with SQL
// rather than through Auth can make every lookup fail with a 500, and
// reporting that as "No account found" sent an admin looking for a missing
// account that was on the page in front of them.
async function loadAuthUser(admin: ReturnType<typeof createClient>, profileId: string) {
  const { data, error } = await admin.auth.admin.getUserById(profileId)
  if (error && error.status !== 404) {
    console.error(`Auth could not load user ${profileId}:`, error.message)
    throw new HttpError(500, 'This account exists, but its login record could not be loaded. Nothing was changed.')
  }
  if (error || !data?.user) throw new ValidationError('No account found for that person.')
  return data.user
}

// Super-admin only: replaces another person's login email. For onboarding
// real staff onto accounts created with placeholder addresses, where the
// self-service flow (confirmation links to both inboxes) cannot work
// because nobody reads the old one.
//
// Goes through the Auth admin API, never SQL against auth.users or
// auth.identities, and is confirmed on the spot: no confirmation email is
// sent to either address, and the new address is the login immediately.
// The password is left exactly as it was unless sendCredentials is true.
async function handleChangeEmail(
  admin: ReturnType<typeof createClient>,
  payload: Record<string, unknown>,
  caller: { id: string; isSuperAdmin: boolean },
  appUrl: string | null,
) {
  const check = checkChangeEmailRequest(caller, payload)
  if (!check.ok) throw new HttpError(check.status, check.error)
  const { profileId, email, sendCredentials } = check

  const target = { user: await loadAuthUser(admin, profileId) }
  if (isSameEmail(target.user.email, email)) {
    throw new ValidationError('That is already their email address. Enter a different one.')
  }

  const { error: updateError } = await admin.auth.admin.updateUserById(profileId, { email, email_confirm: true })
  if (updateError) {
    if (isDuplicateEmailError(updateError.message)) throw new ValidationError(DUPLICATE_EMAIL_MESSAGE)
    throw new Error(`Email update failed: ${updateError.message}`)
  }

  // From here the email HAS changed, and nothing below rolls it back: a
  // later failure is reported alongside the success instead.
  console.log(`Login email changed for profile ${profileId} by ${caller.id}.`)

  const { error: verifiedError } = await admin
    .from('profiles')
    .update({ email_verified: true })
    .eq('id', profileId)
  if (verifiedError) {
    console.error(`Email changed for ${profileId} but email_verified was not set:`, verifiedError.message)
  }

  if (!sendCredentials) {
    return json({ ok: true, profileId, email, credentialsIssued: false })
  }

  try {
    const issued = await issueTemporaryPassword(admin, profileId, appUrl)
    return json({ ok: true, profileId, email, credentialsIssued: true, ...issued })
  } catch (err) {
    // Outcome and profile id only — never a password.
    console.error(
      `Email changed for ${profileId} but credentials were not issued:`,
      err instanceof Error ? err.message : String(err),
    )
    return json({
      ok: true,
      profileId,
      email,
      credentialsIssued: false,
      credentialsError: 'Email changed, but the password could not be issued. Use Regenerate password.',
    })
  }
}

// Permanent removal. Deleting the auth user cascades to the profile
// (profiles.id → auth.users ON DELETE CASCADE) and from there to the
// person's own leave requests, rotations, weekend patterns, notifications
// and stats. Rows that record what they DID on a roster or weekend plan
// (roster_entries, weekend_planner_entries, swap_requests, shift claims)
// are history other people rely on and do not cascade, so an account with
// any of those is refused here and should be deactivated instead. The few
// remaining hard references that carry no history are cleared first.
const HISTORY_TABLES: Array<[string, string]> = [
  ['roster_entries', 'profile_id'],
  ['weekend_planner_entries', 'profile_id'],
  ['swap_requests', 'requester_id'],
  ['swap_requests', 'target_id'],
  ['shift_advertisements', 'claimed_by'],
]

async function handleDelete(
  admin: ReturnType<typeof createClient>,
  payload: Record<string, unknown>,
  callerId: string,
) {
  const profileId = trimmed(payload.profileId)
  if (!profileId) throw new ValidationError('profileId is required.')
  if (profileId === callerId) throw new ValidationError('You cannot delete your own account from here.')

  const { data: target, error: targetError } = await admin
    .from('profiles')
    .select('id, name, surname, role, category, is_admin')
    .eq('id', profileId)
    .maybeSingle()
  if (targetError) throw new Error(`Could not read the account: ${targetError.message}`)
  if (!target) throw new ValidationError('No account found for that person.')
  if (target.is_admin) throw new ValidationError('Admin accounts cannot be deleted from the app.')

  // Snapshot for the deletion log before anything is removed — the email
  // lives on the auth user, which is about to go. Best effort: an
  // unreadable email just leaves that column empty.
  const { data: authUser } = await admin.auth.admin.getUserById(profileId)
  const targetEmail = authUser?.user?.email ?? null

  for (const [table, column] of HISTORY_TABLES) {
    const { count, error } = await admin.from(table).select('*', { count: 'exact', head: true }).eq(column, profileId)
    if (error) throw new Error(`Could not check ${table}: ${error.message}`)
    if ((count ?? 0) > 0) {
      throw new ValidationError(
        'This account already appears on a roster or weekend plan, so it cannot be deleted. Deactivate it instead.',
      )
    }
  }

  // Non-history references that would otherwise block the cascade.
  const clears: Array<Promise<{ error: { message: string } | null }>> = [
    admin.from('account_change_requests').delete().eq('profile_id', profileId),
    admin.from('annual_leave_balances').delete().eq('profile_id', profileId),
    admin.from('staff_reference').delete().eq('profile_id', profileId),
    admin.from('profiles').update({ approved_by: null }).eq('approved_by', profileId),
  ]
  for (const step of clears) {
    const { error } = await step
    if (error) throw new Error(`Could not clear references: ${error.message}`)
  }

  const { error: deleteError } = await admin.auth.admin.deleteUser(profileId)
  if (deleteError) {
    if (/foreign key|violates/i.test(deleteError.message)) {
      throw new ValidationError('This account is still referenced by other records and cannot be deleted. Deactivate it instead.')
    }
    throw new Error(`Delete failed: ${deleteError.message}`)
  }

  // The permanent record (see migration 20261115120000_account_deletion_log).
  // Written after the delete so a refused or failed delete never leaves a
  // log entry claiming otherwise; a failed log write is reported but does
  // not undo a delete that has already happened.
  const { error: logError } = await admin.from('account_deletion_log').insert({
    deleted_profile_id: profileId,
    name: target.name,
    surname: target.surname,
    email: targetEmail,
    role: target.role,
    category: target.category,
    deleted_by: callerId,
  })
  if (logError) console.error(`Account ${profileId} deleted but could not be logged:`, logError.message)

  return json({ ok: true })
}
