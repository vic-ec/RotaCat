import { useEffect, useState } from 'react'
import {
  fetchProfilesById, fetchAdminOptions, fetchDoctorOptions,
  queryRosterChanges, rosterDoctorMatchIds, ROSTER_ACTION_OPTIONS, ROLE_FILTER_OPTIONS,
} from '../lib/changeLog'
import { adminInitialsMap, rosterLogParts, ROSTER_TYPES } from '../lib/reviewLog'
import ReviewLogList, { Joiner, OffName } from './ReviewLogList'
import DateFieldButton from './DateFieldButton'
import FilterPanel from './FilterPanel'
import { changeLogFilterGroups, EMPTY_LOG_FILTERS, logFiltersActive } from '../lib/changeLogFilters'
import ClearableInput from './ClearableInput'
import FloatingActionMenu from './FloatingActionMenu'
import LocumBadge from './LocumBadge'
import { useAuth } from '../context/AuthContext'
import Modal from './Modal'
import InfoPopover from './InfoPopover'
import { CircleHelp } from 'lucide-react'
import { fetchRosterBatches, summarizeRosterBatch, undoRosterBatch } from '../lib/rosterUndo'
import { formatRelativeTime, nameMapFromProfiles } from '../lib/changeLog'


// `name`: someone with no profile to look up — a locum put on the roster by
// name and mobile only.
function Person({ id, profilesById, name = null }) {
  const person = id ? profilesById.get(id) : null
  if (!person && name) {
    return <span className="text-ink">{name}<LocumBadge /><span className="ml-1 text-xs text-ink-muted">no account</span></span>
  }
  if (!person) return <span className="text-ink-muted">{id ? 'Unknown' : '(unassigned)'}</span>
  return <span className="text-ink">{person.name} {person.surname}{person.role === 'locum' && <LocumBadge />}</span>
}

// The Change column: the shift on line 1, the people on line 2. For a
// replacement the first name is the doctor taken off and the second the
// one put on ("Jenna Smith with Musa Omar") — read with the Replaced chip
// in front, it says exactly what happened, which an arrow didn't.
function RosterChange({ parts, profilesById }) {
  const { type, shift, moveFrom } = parts
  return (
    <>
      <p className="font-semibold text-ink">
        {moveFrom ? <>{moveFrom}<Joiner>to</Joiner>{shift}</> : shift}
      </p>
      <p className="mt-0.5">
        {type === 'replaced' && (
          <><Person id={parts.before} profilesById={profilesById} /><Joiner>with</Joiner><Person id={parts.after} name={parts.afterName} profilesById={profilesById} /></>
        )}
        {(type === 'vacated' || type === 'removed') && (
          <OffName><Person id={parts.person} profilesById={profilesById} /></OffName>
        )}
        {(type === 'assigned' || type === 'moved' || type === 'reinstated' || type === 'undone' || type === 'times') && <Person id={parts.person} name={parts.personName} profilesById={profilesById} />}
        {type === 'slot_added' && (parts.covered
          ? <><OffName><Person id={parts.before} profilesById={profilesById} /></OffName><Joiner>covered by</Joiner><Person id={parts.after} name={parts.afterName} profilesById={profilesById} /></>
          : <><OffName><Person id={parts.person} profilesById={profilesById} /></OffName><Joiner>slot opened</Joiner></>)}
        {(type === 'slot_removed' || type === 'advertised' || type === 'unadvertised') && (
          <OffName><Person id={parts.person} profilesById={profilesById} /></OffName>
        )}
        {parts.advertised && (
          <span className="ml-1.5 whitespace-nowrap rounded border border-dashed border-slate-line px-1.5 text-xs text-ink-light">Opened for locum cover</span>
        )}
      </p>
      {parts.reason && <p className="mt-0.5 text-xs text-ink-light">Reason: {parts.reason}</p>}
      {parts.note && !parts.reason && <p className="mt-0.5 text-xs text-ink-light">{parts.note}</p>}
    </>
  )
}

// Searchable, filterable audit trail for one roster_month_id — every manual
// edit (assign/unassign/remove/move) logged by RosterGridPage/
// RosterVacancyModal. Scheduler-generated entries never appear here since
// nothing in the generation flow writes to roster_entry_changes.
export default function RosterChangeLogModal({ rosterMonthId, monthLabel, onClose, onUndone = null }) {
  const { user } = useAuth()
  const [filters, setFilters] = useState(EMPTY_LOG_FILTERS)
  // Client-side, unlike the rest of `filters` (which go to the server as
  // query params) — narrows the already-fetched rows by the names the
  // table actually shows, the same "search by name" carve-out
  // WeekendPlannerChangeLogModal uses for its own log. Exists mainly to
  // give the FAB below a real search slot (Search is always offered — see
  // FloatingActionMenu's own contract) rather than a dead one.
  const [q, setQ] = useState('')
  const [changes, setChanges] = useState([])
  const [profilesById, setProfilesById] = useState(new Map())
  const [adminOptions, setAdminOptions] = useState([])
  const [doctorOptions, setDoctorOptions] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  // "Recent actions": the latest batches for this month, each with Undo
  // behind a confirm step. Any admin may undo any admin's batch from here;
  // the guard in undoRosterBatch still refuses one whose shift has changed
  // since.
  const [batches, setBatches] = useState([])
  const [confirmBatch, setConfirmBatch] = useState(null)
  const [undoingBatch, setUndoingBatch] = useState(null)
  const [undoNotice, setUndoNotice] = useState('')

  useEffect(() => {
    fetchAdminOptions().then(setAdminOptions)
    fetchDoctorOptions().then(setDoctorOptions)
  }, [])

  async function loadBatches() {
    const { batches: b } = await fetchRosterBatches({ rosterMonthId })
    setBatches(b.slice(0, 20))
  }
  useEffect(() => { loadBatches() }, [rosterMonthId]) // eslint-disable-line react-hooks/exhaustive-deps -- refetch per month

  async function handleUndo(batch) {
    setConfirmBatch(null)
    setUndoingBatch(batch.batchId)
    const result = await undoRosterBatch({ batchId: batch.batchId, changedBy: user?.id ?? null })
    setUndoingBatch(null)
    if (result.error) { setUndoNotice(result.error); return }
    setUndoNotice(`Undone: ${summarizeRosterBatch(batch, nameMapFromProfiles(profilesById))}`)
    await Promise.all([load(), loadBatches()])
    onUndone?.(result)
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load closes over filters/rosterMonthId; refetch whenever either changes
  }, [rosterMonthId, filters])

  async function load() {
    setLoading(true)
    setError('')
    const doctorMatchIds = rosterDoctorMatchIds({ doctorIds: filters.doctorIds, roles: filters.extra, doctorOptions })
    const { data, error: err } = await queryRosterChanges({
      rosterMonthId, dateFrom: filters.dateFrom, dateTo: filters.dateTo,
      adminIds: filters.adminIds, actions: filters.actions, doctorMatchIds,
    })
    if (err) { setError(err.message); setLoading(false); return }

    const ids = (data || []).flatMap(c => [c.changed_by, c.profile_id_before, c.profile_id_after])
    setProfilesById(await fetchProfilesById(ids))
    setChanges(data || [])
    setLoading(false)
  }

  const filtersActive = logFiltersActive(filters, q)

  function fullName(id) {
    const p = profilesById.get(id)
    return p ? `${p.name} ${p.surname}` : ''
  }
  const searchTerm = q.trim().toLowerCase()
  const visibleChanges = searchTerm
    ? changes.filter(c => `${fullName(c.changed_by)} ${fullName(c.profile_id_before)} ${fullName(c.profile_id_after)} ${c.locum_name || ''}`.toLowerCase().includes(searchTerm))
    : changes

  const adminShort = adminInitialsMap(profilesById, visibleChanges.map(c => c.changed_by))
  const logItems = visibleChanges.map(c => {
    const parts = rosterLogParts(c)
    return {
      id: c.id,
      at: c.changed_at,
      type: parts.type,
      typeLabel: ROSTER_TYPES[parts.type],
      admin: { short: adminShort.get(c.changed_by) ?? '?', fullName: fullName(c.changed_by) || 'Unknown' },
      change: <RosterChange parts={parts} profilesById={profilesById} />,
    }
  })

  const filterGroups = changeLogFilterGroups({
    filters, setFilters, doctorOptions, adminOptions,
    actionOptions: ROSTER_ACTION_OPTIONS,
    extra: { label: 'Role', options: ROLE_FILTER_OPTIONS },
  })
  const clearAll = () => { setFilters(EMPTY_LOG_FILTERS); setQ('') }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center scrim md:items-center md:px-4" onClick={onClose}>
      {/* A bottom sheet on a phone, like the app's other sheets. */}
      <div className="card flex max-h-[85vh] w-full max-w-5xl flex-col rounded-b-none p-5 md:rounded-b-lg" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-bold text-ink">Review log — {monthLabel}</h2>
          <button type="button" onClick={onClose} className="btn-close -mr-2 h-11 w-11 text-ink-muted md:h-9 md:w-9" aria-label="Close review log">
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>

        {/* One row from md up: From/To, Search, then one Filter button whose
            panel holds Doctor, Admin, Change type and the log's fourth
            dimension — the Staff list / All Leave pattern. Below md the
            dates stay on the row (the FAB has no slot for a range) and
            Search and Filter fold into the FAB. */}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <div className="flex w-full gap-2 md:w-80">
            <DateFieldButton label="From" fullWidth value={filters.dateFrom} max={filters.dateTo || undefined}
              onChange={v => setFilters(f => ({ ...f, dateFrom: v }))} />
            <DateFieldButton label="To" fullWidth value={filters.dateTo} min={filters.dateFrom || undefined}
              onChange={v => setFilters(f => ({ ...f, dateTo: v }))} />
          </div>
          <div className="hidden items-center gap-2 md:flex">
            <div className="w-56">
              <ClearableInput
                type="text"
                value={q}
                onChange={e => setQ(e.target.value)}
                placeholder="Search by name…"
                className="input-field"
                clearLabel="Clear search"
              />
            </div>
            <FilterPanel groups={filterGroups} />
            {filtersActive && (
              <button type="button" className="text-sm font-medium text-accent hover:underline" onClick={clearAll}>
                Clear
              </button>
            )}
          </div>
        </div>

        {/* Inside the card, not the backdrop: the backdrop's own onClick is
            what closes this modal, so a FAB rendered as its sibling would
            dismiss the whole log on every tap. */}
        <FloatingActionMenu
          search={{ value: q, onChange: setQ, placeholder: 'Search by name…' }}
          filter={{
            groups: filterGroups,
            active: filtersActive,
            onClearAll: clearAll,
            sheetTitle: 'Filters',
          }}
        />

        {batches.length > 0 && (
          <RecentActions
            batches={batches}
            nameById={nameMapFromProfiles(profilesById)}
            confirmBatch={confirmBatch}
            onConfirm={setConfirmBatch}
            onUndo={handleUndo}
            undoingBatch={undoingBatch}
            notice={undoNotice}
          />
        )}

        {loading && <p className="mt-4 text-sm text-ink-muted">Loading…</p>}
        {error && <p className="mt-4 text-sm text-flagRed">{error}</p>}
        {!loading && !error && visibleChanges.length === 0 && (
          <p className="mt-4 text-sm text-ink-muted">
            {filtersActive ? 'No edits match these filters.' : 'No manual edits recorded for this roster yet.'}
          </p>
        )}
        {!loading && !error && visibleChanges.length > 0 && (
          <div className="mt-4 flex-1 overflow-auto pb-16 md:pb-0">
            <ReviewLogList items={logItems} />
          </div>
        )}
      </div>
    </div>
  )
}

// The last few batches, newest first, one line each, with Undo behind a
// confirm step — the Weekend Planner's "Recent actions" for the roster.
function RecentActions({ batches, nameById, confirmBatch, onConfirm, onUndo, undoingBatch, notice }) {
  return (
    <details className="mt-3 rounded-lg border border-slate-line bg-canvas-sunken/50 p-3" open>
      <summary className="cursor-pointer text-sm font-semibold text-ink">Recent actions</summary>
      {notice && <p role="status" className="mt-2 text-xs text-ink-light">{notice}</p>}
      <ul className="mt-2 max-h-48 divide-y divide-slate-line overflow-y-auto">
        {batches.map(batch => (
          <li key={batch.batchId} className="flex flex-wrap items-center gap-2 py-1.5 text-sm" data-testid="recent-action">
            <span className="min-w-0 flex-1 text-ink">
              {summarizeRosterBatch(batch, nameById)}
              <span className="ml-1.5 text-xs text-ink-muted">{formatRelativeTime(batch.changedAt)} · {nameById.get(batch.changedBy) || 'Unknown'}</span>
            </span>
            {confirmBatch === batch.batchId && (
              <Modal
                title="Undo change"
                onClose={() => onConfirm(null)}
                maxWidthClassName="md:max-w-[420px]"
                footer={
                  <>
                    <button type="button" onClick={() => onUndo(batch)} className="btn-danger btn-sheet">Yes, undo</button>
                    <button type="button" onClick={() => onConfirm(null)} className="btn-secondary btn-sheet">Back</button>
                  </>
                }
              >
                <p className="text-sm text-ink" data-testid="undo-confirm">
                  Undo <strong>{summarizeRosterBatch(batch, nameById)}</strong>?{' '}
                  <span className="inline-flex align-middle">
                    <InfoPopover icon={<CircleHelp className="h-4 w-4" aria-hidden="true" />} title="Undo" label="About undo" hover>
                      <p className="text-sm text-ink">The roster goes back to how it was before this change.</p>
                    </InfoPopover>
                  </span>
                </p>
              </Modal>
            )}
              <button
              type="button"
              onClick={() => onConfirm(batch.batchId)}
              disabled={!batch.undoable || undoingBatch === batch.batchId}
              title={batch.undoable ? 'Undo this change' : 'Made before undo existed'}
              className="btn-secondary min-h-[36px] text-xs"
            >
              {undoingBatch === batch.batchId ? 'Undoing…' : 'Undo'}
            </button>
          </li>
        ))}
      </ul>
    </details>
  )
}
