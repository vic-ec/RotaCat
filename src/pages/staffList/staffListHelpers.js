// Label maps and small helpers for the Staff list (StaffListPage and its
// pieces in this folder), moved here as they were. ROLE_LABELS is the
// one lib/usePendingApprovalReview already exports.
import { OT_SUBTYPE_LABELS } from '../../lib/staffDefaults'

export const REQUEST_TYPE_LABELS = {
  email: 'Email change',
  phone: 'Mobile change',
  role: 'Role change',
  category: 'Category change',
  hours: 'Hours change',
  deletion: 'Account deletion',
}

// 'hours' requests store a JSON-encoded {contract_type, subtype} in both
// current_value and requested_value (role/category requests just store the
// plain string) — renders either shape into a short human label.
export function formatRequestValue(value, requestType) {
  if (requestType !== 'hours' || !value) return value
  try {
    const { contract_type, subtype } = JSON.parse(value)
    const hoursLabel = contract_type === 'Junior_Doctor_Overtime' ? 'OT' : 'EC'
    return subtype ? `${hoursLabel} (${OT_SUBTYPE_LABELS[subtype] || subtype})` : hoursLabel
  } catch {
    return value
  }
}

export const PERMISSION_LABELS = { admin: 'Admin', super_admin: 'Super-admin' }

// five_eighths and Junior Doctor Overtime (formerly psych_overtime) both
// get a tag — full shows nothing extra. The OT tag matters more than it
// used to: COSMOPsych retiring as a category (2026-08) means a COSMO/
// Intern's category no longer shows EC vs OT at a glance the way it did
// when COSMOPsych was its own category — this tag is now the only
// per-row indicator of that distinction in this list.
export const CONTRACT_TAG_LABEL = { five_eighths: '⅝', Junior_Doctor_Overtime: 'OT' }
export const CONTRACT_TAG_TITLE = { five_eighths: 'Part-time (⅝ contract)', Junior_Doctor_Overtime: 'Junior Doctor Overtime' }

// "OT" alone, or "OT · LRCHC" once a subtype has been assigned (via the
// Intern Rotations Planner or the Accounts page Hours selector).
export function contractTagText(person) {
  const base = CONTRACT_TAG_LABEL[person.contract_type]
  if (!base) return null
  if (person.contract_type === 'Junior_Doctor_Overtime' && person.psych_subcategory) {
    return `${base} · ${OT_SUBTYPE_LABELS[person.psych_subcategory] || person.psych_subcategory}`
  }
  return base
}

export const SORT_MODE_KEY = 'rotacat:staffSortMode'
export const AZ_DIRECTION_KEY = 'rotacat:staffAzDirection'

// ── Status ─────────────────────────────────────────────────────────────
// Four states, worked out, never stored:
//   starting  the first day in the EC is still ahead. Either the account is
//             on (so it can be rostered from that day) with a future "In EC
//             from" date, or it is off with a future scheduled start.
//   inactive  the account is off.
//   on_leave  on, here, and on approved leave today.
//   active    on and working in the EC today.
// Starting comes first: someone not here yet is neither active staff today
// nor someone who has left. The account's own on/off switch is untouched,
// and on the start date the status becomes Active by itself.

// The start date that makes someone "starting", or null.
export function startingDate(person, today) {
  const date = person?.is_active ? person?.ec_start_date : person?.scheduled_active_date
  return date && date > today ? date : null
}

export function staffStatusKey(person, { today, onLeave = false }) {
  if (startingDate(person, today)) return 'starting'
  if (!person.is_active) return 'inactive'
  return onLeave ? 'on_leave' : 'active'
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
// "1 Jan" — the date in a "Starting 1 Jan" label.
export function shortDay(date) {
  const [, m, d] = date.split('-').map(Number)
  return `${d} ${MONTHS[m - 1]}`
}

// A rotating doctor's whole stay, when both ends are known: "In EC 1 Jan –
// 31 Mar 2027" (the first year too when the stay crosses a new year).
// null otherwise, and the caller falls back to the end date alone.
export function ecPeriodLabel(person, endDate) {
  const start = person?.ec_start_date
  if (!start || !endDate || start > endDate) return null
  if (person.category !== 'Intern' && person.category !== 'Registrar') return null
  const [sy] = start.split('-').map(Number)
  const [ey] = endDate.split('-').map(Number)
  return `In EC ${shortDay(start)}${sy !== ey ? ` ${sy}` : ''} – ${shortDay(endDate)} ${ey}`
}

// The words before an active account's end date. Interns and registrars
// rotate, so theirs is the end of a rotation; anyone else with an end date
// (a fixed contract, say) is simply active until then.
export function endDateLabel(person) {
  return person.category === 'Intern' || person.category === 'Registrar' ? 'Rotation ends' : 'Active until'
}
