import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { createNotification } from './notifications'
import { fetchOpenLocumContacts, fetchContactShiftCounts, findByPhone, linkLocumContact } from './locumCover'
import { todayStr } from './dateRange'
import {
  defaultHoursForCategory, defaultSwapGroupForCategory, annualLeaveDaysForCategory,
  categoryNeedsContractChoice,
} from './staffDefaults'
import { formatPhoneDisplay, formatPhoneProgressive } from './phone'
import { createInternRotation } from './internRotations'
import { looksLikeFakeName, looksLikeFakePhone } from './spamHeuristics'
import { notifyBadgesChanged } from './navBadges'

// Rotation-tracked categories only — a scheduled start/end date is meant
// for doctors whose Active/Upcoming/Completed status is actually managed
// through the Rotations page (see InternRotationsPlanner.jsx), not for
// MO/Consultant, who don't have that lifecycle.
const SCHEDULABLE_CATEGORIES = new Set(['Intern', 'Registrar'])

export const ROLE_LABELS = { doctor: 'Doctor', locum: 'Locum', clerk: 'Clerk' }
export const ROLE_OPTIONS = Object.entries(ROLE_LABELS).map(([value, label]) => ({ value, label }))

export const CATEGORY_LABELS = {
  MO:         'Medical Officer',
  Registrar:  'Registrar',
  Intern:     'Intern',
  Consultant: 'Consultant',
}
export const CATEGORY_OPTIONS = Object.entries(CATEGORY_LABELS).map(([value, label]) => ({ value, label }))

// All the state, derived values, and approve/reject logic behind reviewing
// one pending account registration — shared by the standalone
// /staff/pending/:id route (PendingApprovalReviewPage) and the Staff
// list's embedded drawer (PendingApprovalSlideOverPanel), so the two
// presentations can never drift in what they actually do, only in how
// they're framed (full page vs. drawer). `onDone` is called after a
// successful approve/reject — the standalone page navigates back to
// /staff, the embedded drawer just closes.
export function usePendingApprovalReview(id, { onDone } = {}) {
  const [profile, setProfile] = useState(null)
  const [email, setEmail] = useState(null)
  // Every {id, email} row the admin can see (same RPC the Staff list's own
  // accounts grid already uses) — kept in full, not just this registrant's
  // own row, so the duplicate-email account check below is a zero-extra-
  // query cross-reference rather than a new backend call.
  const [emailRows, setEmailRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  // Submitted details start read-only (see AccountDetailsSection) — this
  // just reveals the same first-name/surname/mobile inputs the old
  // always-editable form had, as a deliberate opt-in rather than a
  // sitting-there-by-default risk of typing over what the registrant
  // actually submitted.
  const [editingDetails, setEditingDetails] = useState(false)
  // What the three editable details held when editing began, so Cancel
  // can put them back.
  const [detailsBeforeEdit, setDetailsBeforeEdit] = useState(null)
  // Locums already on the roster under a name and mobile only (see
  // lib/locumCover.js). A registrant whose mobile matches one is very
  // likely the same person, so approving them can move those shifts onto
  // the new account. Offered, never done silently: a mistyped number must
  // not hand one person's shifts to another.
  const [locumContacts, setLocumContacts] = useState([])
  const [contactShiftCounts, setContactShiftCounts] = useState(new Map())
  const [linkLocumMatch, setLinkLocumMatch] = useState(true)
  useEffect(() => {
    let cancelled = false
    fetchOpenLocumContacts().then(async rows => {
      const counts = await fetchContactShiftCounts(rows.map(r => r.id))
      if (!cancelled) { setLocumContacts(rows); setContactShiftCounts(counts) }
    })
    return () => { cancelled = true }
  }, [])
  const [firstName, setFirstName] = useState('')
  const [surname, setSurname] = useState('')
  // Staff accounts set up for the roster before the person had a login,
  // sharing this registrant's surname and never signed in to (see migration
  // 20261203100000_merge_staff_account). Picking one approves the
  // registration as that same person: the existing account's shifts, leave
  // and roster settings move onto this login and the unused account is
  // removed. Follows the DRAFT surname, so correcting a typo re-runs the
  // match. Never picked silently unless the first name matches too — a
  // shared surname alone must not hand one person's roster to another.
  const [mergeCandidates, setMergeCandidates] = useState([])
  const [mergeTargetId, setMergeTargetId] = useState(null)
  useEffect(() => {
    const wanted = surname.trim()
    if (!wanted) { setMergeCandidates([]); setMergeTargetId(null); return }
    let cancelled = false
    supabase.rpc('staff_merge_candidates', { p_surname: wanted, p_exclude: id }).then(({ data }) => {
      if (cancelled) return
      const rows = data || []
      setMergeCandidates(rows)
      setMergeTargetId(current => {
        if (rows.some(r => r.id === current)) return current
        const sameFirstName = rows.filter(r => (r.name || '').trim().toLowerCase() === firstName.trim().toLowerCase())
        return rows.length === 1 && sameFirstName.length === 1 ? rows[0].id : null
      })
    })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-run on the surname only; the first name is read once, to pre-pick an exact match
  }, [surname, id])
  const [phone, setPhone] = useState('')
  const [role, setRole] = useState('doctor')
  const [category, setCategory] = useState('')
  const [contractType, setContractType] = useState('full')
  const [subtype, setSubtype] = useState(null)
  const [hasAdmin, setHasAdmin] = useState(false)
  const [activeFrom, setActiveFrom] = useState('')
  const [activeUntil, setActiveUntil] = useState('')

  const [actioning, setActioning] = useState(false)

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load is redefined every render; including it would refetch in a loop
  }, [id])

  async function load() {
    setLoading(true)
    setLoadError('')
    const [{ data, error }, { data: emailData }] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', id).single(),
      supabase.rpc('get_staff_emails'),
    ])
    if (error) {
      setLoadError(error.message)
      setLoading(false)
      return
    }
    setProfile(data)
    setEmailRows(emailData || [])
    setEmail((emailData || []).find(r => r.id === id)?.email || '')
    setFirstName(data.name || '')
    setSurname(data.surname || '')
    setPhone(data.phone || '')
    setRole(data.role || 'doctor')
    setCategory(data.category || '')
    setContractType(data.contract_type || 'full')
    setSubtype(data.psych_subcategory || null)
    setHasAdmin(data.is_admin === true)
    // The activity period the person gave at sign-up (handle_new_user
    // copies it from their metadata) is the starting point; the admin can
    // still change it here before approving.
    setActiveFrom(data.scheduled_active_date || '')
    setActiveUntil(SCHEDULABLE_CATEGORIES.has(data.category) ? (data.scheduled_inactive_date || '') : '')
    setLoading(false)
  }

  function handleRoleChange(value) {
    setRole(value)
    setCategory('') // valid category set differs per role
    setContractType('full')
    setSubtype(null)
    if (value !== 'doctor') setHasAdmin(false)
    setActiveFrom('')
    setActiveUntil('')
  }

  function handleCategoryChange(value) {
    setCategory(value)
    // Active from stays available for any doctor category (MO/Consultant
    // included) — only clear it once there's no category at all to key it
    // to. Active until stays Intern/Registrar-only (see
    // SCHEDULABLE_CATEGORIES) — clear it the moment a category switch
    // hides that field, so a stale value from a previous category can't
    // silently ride along into approve().
    if (!value) setActiveFrom('')
    if (!SCHEDULABLE_CATEGORIES.has(value)) setActiveUntil('')
  }

  function handleContractTypeChange(value) {
    setContractType(value)
    if (value !== 'Junior_Doctor_Overtime') setSubtype(null)
  }

  // Only a locum registration can be a roster locum; follows the DRAFT
  // role and mobile, so correcting either re-runs the match.
  const matchedContact = role === 'locum' ? findByPhone(locumContacts, phone) : null

  const mergeTarget = mergeCandidates.find(c => c.id === mergeTargetId) || null

  // Approving as "the same person as" an existing account: the merge
  // function moves that account's data and roster settings onto this
  // registration, approves it and removes the unused account, all in one
  // transaction. Role, category and hours come from the existing account,
  // so none of the form-driven steps in approve() below apply.
  async function approveAsMerge() {
    setActioning(true)
    const { error } = await supabase.rpc('merge_staff_account', { p_from: mergeTarget.id, p_into: id })
    if (error) {
      setActioning(false)
      alert('Could not merge the accounts, so nothing was changed: ' + error.message)
      return
    }
    // Any correction the admin made to the submitted details.
    const { error: detailsError } = await supabase.from('profiles')
      .update({ name: firstName, surname, phone: phone || null }).eq('id', id)
    setActioning(false)
    if (detailsError) alert('The accounts were merged, but the edited details could not be saved: ' + detailsError.message)
    notifyBadgesChanged()
    onDone?.()
  }

  async function approve() {
    if (mergeTarget) return approveAsMerge()
    if (approveDisabledReason) return // defensive; the button is already disabled for this
    setActioning(true)

    const finalCategory = role === 'doctor' ? (category || null)
      : role === 'locum' ? (['MO', 'Registrar'].includes(category) ? category : null)
      : null
    // Falls back to the as-submitted contract_type (not the draft
    // `contractType` state) whenever the current category doesn't need a
    // choice at all — guards against a stale EC/OT pick left over from a
    // category the admin has since changed away from.
    const finalContractType = role === 'doctor' && categoryNeedsContractChoice(finalCategory)
      ? contractType
      : (profile.contract_type || 'full')
    const finalSubtype = finalContractType === 'Junior_Doctor_Overtime' ? (subtype || null) : null
    const isAdminFlag = role === 'doctor' ? hasAdmin : false
    const hours = defaultHoursForCategory(finalCategory, finalContractType)
    const swapGroup = defaultSwapGroupForCategory(finalCategory)

    // A future "Active from" starts the account inactive-but-scheduled
    // (same scheduled_active_date the Rotations page's Upcoming tab
    // manages — see InternRotationsPlanner.jsx); blank or a today-or-
    // earlier date keeps today's behavior of activating immediately.
    // "Active until" (scheduled_inactive_date) is independent of that —
    // it can be set alongside either branch, same field the end-of-
    // rotation queue schedules.
    const today = todayStr()
    const hasFutureStart = showActiveFrom && activeFrom && activeFrom > today
    const scheduledInactiveDate = showActiveUntil && activeUntil ? activeUntil : null

    const { data: { user } } = await supabase.auth.getUser()
    const { error } = await supabase.from('profiles').update({
      name: firstName,
      surname,
      phone: phone || null,
      is_approved: true,
      is_active: !hasFutureStart,
      scheduled_active_date: hasFutureStart ? activeFrom : null,
      scheduled_inactive_date: scheduledInactiveDate,
      role,
      category: finalCategory,
      contract_type: finalContractType,
      psych_subcategory: finalSubtype,
      is_admin: isAdminFlag,
      min_hours: hours.min,
      max_hours: hours.max,
      swap_group: swapGroup,
      approved_by: user.id,
      approved_at: new Date().toISOString(),
    }).eq('id', id)

    setActioning(false)
    if (error) {
      alert('Could not approve account: ' + error.message)
      return
    }
    notifyBadgesChanged()

    const leaveDays = annualLeaveDaysForCategory(finalCategory)
    if (leaveDays !== null) {
      await supabase.from('annual_leave_balances').upsert(
        { profile_id: id, year: new Date().getFullYear(), days_allotted: leaveDays },
        { onConflict: 'profile_id,year' }
      )
    }

    // A registrar rotates through the EC for the whole of their activity
    // period, so approving one adds them to the Rotations planner for that
    // period without a separate step — same as admin-created registrar
    // accounts. Only when they have no block yet, so re-approving never
    // doubles up.
    if (finalCategory === 'Registrar') {
      const { data: existing } = await supabase.from('intern_rotations').select('id').eq('doctor_id', id).limit(1)
      if (!existing?.length) {
        try {
          await createInternRotation({
            doctorId: id, rotationType: 'EC', subtype: null,
            startDate: (showActiveFrom && activeFrom) || today, endDate: scheduledInactiveDate, createdBy: user.id,
          })
        } catch (rotationError) {
          alert('The account was approved, but their rotation could not be added: ' + rotationError.message + '. Add it in the Rotations planner.')
        }
      }
    }

    if (matchedContact && linkLocumMatch) {
      try {
        await linkLocumContact({ contactId: matchedContact.id, profileId: id })
      } catch (linkError) {
        alert('The account was approved, but their roster shifts could not be moved onto it: ' + linkError.message + '. Link them from the Staff page.')
      }
    }

    onDone?.()
  }

  async function reject(reason) {
    setActioning(true)
    const { error } = await supabase.from('profiles').update({
      is_approved: false,
      is_active: false,
      is_rejected: true,
      // Stored on the row so the "not approved" email (sent by a database
      // trigger — see migration 20261114120000) can carry the note. The
      // in-app notification below is kept, but a rejected person can never
      // sign in to read it, so the email is what actually reaches them.
      rejection_note: reason?.trim() || null,
    }).eq('id', id)

    setActioning(false)
    if (error) {
      alert('Could not reject account: ' + error.message)
      return
    }
    notifyBadgesChanged()
    // Best-effort — the rejection itself already succeeded above, so a
    // failure to notify shouldn't block navigating away or look like the
    // rejection didn't go through.
    createNotification({
      profileId: id,
      type: 'account_rejected',
      title: 'Account rejected',
      body: reason ? `Your registration was not approved. Note: ${reason}` : 'Your registration was not approved.',
    }).catch(() => {})
    onDone?.()
  }

  if (loading || loadError || !profile) {
    return { status: loading ? 'loading' : loadError ? 'error' : 'loading', loadError }
  }

  if (profile.is_approved || profile.is_rejected) {
    return { status: 'decided', decidedAs: profile.is_approved ? 'approved' : 'rejected' }
  }

  const submittedDate = profile.created_at?.slice(0, 10).split('-').reverse().join('-')
  const submittedTime = profile.created_at?.slice(11, 16)
  const fullName = `${firstName} ${surname}`.trim() || 'Unnamed registrant'
  // Reflects the CURRENT draft role/category, not the stale as-submitted
  // value — this is what the registrant will actually become, so it
  // shouldn't read as a fixed decorative badge while the admin is still
  // deciding it.
  const labelFor = (r, c) => r === 'doctor'
    ? (c ? (CATEGORY_LABELS[c] || c) : 'Category not yet selected')
    : (ROLE_LABELS[r] || r)
  const assignedLabel = mergeTarget ? labelFor(mergeTarget.role, mergeTarget.category) : labelFor(role, category)

  const showCategory = role === 'doctor'
  const showContractType = role === 'doctor' && categoryNeedsContractChoice(category)
  const showSubtype = showContractType && contractType === 'Junior_Doctor_Overtime'
  const adminAvailable = role === 'doctor'
  // Active from: any doctor category, once one's picked — a new hire in
  // any category can start on a future date. Active until: Intern/
  // Registrar only — a scheduled deactivation is tied to the
  // Rotations page's lifecycle (see SCHEDULABLE_CATEGORIES above), which
  // MO/Consultant don't have.
  const showActiveFrom = role === 'doctor' && Boolean(category)
  const showActiveUntil = role === 'doctor' && SCHEDULABLE_CATEGORIES.has(category)

  const approveDisabledReason =
    mergeTarget ? null
    : role === 'doctor' && !category ? 'Select a role and clinical category to approve.'
    : showContractType && !contractType ? 'Select EC or OT hours for this category to approve.'
    : null
  const needsAdminConfirmation = !mergeTarget && adminAvailable && hasAdmin && profile.is_admin !== true

  // ── Account checks — both derived entirely from data already loaded
  // above (profile.email_verified, and the full emailRows list this load()
  // call already fetches for every staff member), so this section never
  // needs its own backend call. ──
  const duplicateEmailMatch = email
    ? emailRows.find(r => r.id !== id && r.email && r.email.toLowerCase() === email.toLowerCase())
    : null
  const accountChecks = email ? [
    {
      key: 'email-verified',
      ok: Boolean(profile.email_verified),
      label: profile.email_verified ? 'Email address is verified' : 'Email address is not yet verified',
    },
    duplicateEmailMatch
      ? {
          key: 'email-unique', ok: false,
          label: 'Possible duplicate — this email is already used by another account',
          to: `/account/${duplicateEmailMatch.id}`, linkLabel: 'Review existing account',
        }
      : { key: 'email-unique', ok: true, label: 'Email address is not used by another account' },
    {
      key: 'name-plausible',
      ok: !looksLikeFakeName(firstName, surname),
      label: looksLikeFakeName(firstName, surname)
        ? 'Name looks like placeholder/test data'
        : 'Name does not look like placeholder data',
    },
    {
      key: 'phone-plausible',
      ok: !looksLikeFakePhone(phone),
      label: looksLikeFakePhone(phone)
        ? 'Phone number looks like placeholder/test data'
        : 'Phone number does not look like placeholder data',
    },
  ] : []

  function startEditingDetails() {
    setDetailsBeforeEdit({ firstName, surname, phone })
    setEditingDetails(true)
  }
  function finishEditingDetails() {
    setDetailsBeforeEdit(null)
    setEditingDetails(false)
  }
  function cancelEditingDetails() {
    if (detailsBeforeEdit) {
      setFirstName(detailsBeforeEdit.firstName)
      setSurname(detailsBeforeEdit.surname)
      setPhone(detailsBeforeEdit.phone)
    }
    finishEditingDetails()
  }

  const detailsFields = [
    editingDetails
      ? { key: 'firstName', label: 'First name', value: firstName, onChange: setFirstName }
      : { key: 'fullName', label: 'Full name', value: fullName },
    ...(editingDetails ? [{ key: 'surname', label: 'Surname', value: surname, onChange: setSurname }] : []),
    {
      key: 'mobile', label: 'Mobile',
      value: editingDetails ? formatPhoneProgressive(phone) : formatPhoneDisplay(phone),
      onChange: v => setPhone(v.replace(/\D/g, '').slice(0, 10)),
      type: 'tel', inputMode: 'numeric', placeholder: '(082) 123 4567',
    },
    { key: 'email', label: 'Email', value: email, href: email ? `mailto:${email}` : null, verified: profile.email_verified, alwaysReadOnly: true },
  ]

  return {
    status: 'ready',
    profile, fullName, assignedLabel, submittedDate, submittedTime,
    editingDetails, setEditingDetails, startEditingDetails, finishEditingDetails, cancelEditingDetails, detailsFields,
    role, onRoleChange: handleRoleChange,
    category, onCategoryChange: handleCategoryChange,
    contractType, onContractTypeChange: handleContractTypeChange,
    subtype, onSubtypeChange: setSubtype,
    hasAdmin, onAdminChange: setHasAdmin,
    activeFrom, onActiveFromChange: setActiveFrom,
    activeUntil, onActiveUntilChange: setActiveUntil,
    showCategory, showContractType, showSubtype, adminAvailable, showActiveFrom, showActiveUntil,
    approveDisabledReason, needsAdminConfirmation,
    accountChecks,
    locumMatch: matchedContact
      ? {
        name: `${matchedContact.name} ${matchedContact.surname}`.trim(),
        shiftCount: contactShiftCounts.get(matchedContact.id) || 0,
        link: linkLocumMatch,
        onLinkChange: setLinkLocumMatch,
      }
      : null,
    accountMerge: mergeCandidates.length > 0
      ? {
        candidates: mergeCandidates.map(c => ({
          id: c.id,
          name: `${c.name || ''} ${c.surname || ''}`.trim(),
          roleLabel: labelFor(c.role, c.category),
          email: c.email,
          shiftCount: Number(c.shift_count) || 0,
          leaveCount: Number(c.leave_count) || 0,
        })),
        selectedId: mergeTarget?.id || null,
        onSelect: setMergeTargetId,
      }
      : null,
    approve, reject, actioning,
  }
}
