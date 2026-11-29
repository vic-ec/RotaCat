import { useCallback, useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Pencil, Plus, Trash2, TriangleAlert } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import Modal from './Modal'
import DateFieldButton from './DateFieldButton'
import { formatWeekdayDate, todayStr } from '../lib/dateRange'
import { missingStandardHolidays } from '../lib/publicHolidays'
import {
  fetchPublicHolidaysForYear, addPublicHolidays, updatePublicHoliday, deletePublicHoliday,
} from '../lib/publicHolidaysData'

// Planners → Public holidays. The list every part of the app reads to know
// which days are public holidays: the roster's holiday shift pattern, the
// scheduler, how many leave days a request uses, and days in lieu. Everyone
// can read it; admins add, edit and remove.
//
// Nothing fills this in automatically. "Add standard holidays" offers the
// dates the law fixes for a year, but one-off declared holidays (an election
// day) can only ever be typed in — so a year is never assumed complete.
export default function PublicHolidaysPlanner() {
  const { isAdmin } = useAuth()
  const [year, setYear] = useState(() => Number(todayStr().slice(0, 4)))
  const [holidays, setHolidays] = useState(null) // null while loading
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(null)   // { id?, date, name } — the add/edit sheet
  const [deleting, setDeleting] = useState(null) // the row awaiting a confirmed delete
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState('')

  const load = useCallback(async () => {
    setError('')
    try {
      setHolidays(await fetchPublicHolidaysForYear(year))
    } catch (err) {
      setHolidays([])
      setError(err.message)
    }
  }, [year])
  useEffect(() => { setHolidays(null); load() }, [load])

  const missing = holidays ? missingStandardHolidays(year, holidays) : []

  async function run(action, onDone) {
    setBusy(true)
    setFormError('')
    try {
      await action()
      onDone?.()
      await load()
    } catch (err) {
      setFormError(err.message)
    }
    setBusy(false)
  }

  function saveEditing(e) {
    e.preventDefault()
    if (!editing.date || !editing.name.trim()) { setFormError('Enter both a date and a name.'); return }
    run(
      () => (editing.id ? updatePublicHoliday(editing.id, editing) : addPublicHolidays([editing])),
      () => {
        // A holiday saved into another year would otherwise seem to vanish.
        const savedYear = Number(editing.date.slice(0, 4))
        if (savedYear !== year) setYear(savedYear)
        setEditing(null)
      },
    )
  }

  return (
    <div className="mx-auto space-y-4 md:max-w-2xl">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => setYear(y => y - 1)} className="btn-secondary px-2" aria-label="Previous year">
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <h2 className="min-w-[4.5rem] text-center text-sm font-semibold text-ink" aria-live="polite">{year}</h2>
          <button type="button" onClick={() => setYear(y => y + 1)} className="btn-secondary px-2" aria-label="Next year">
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        {isAdmin && (
          <button
            type="button"
            onClick={() => { setFormError(''); setEditing({ date: '', name: '' }) }}
            className="btn-primary text-sm"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add holiday
          </button>
        )}
      </div>

      <p className="text-xs text-ink-muted">
        Used for the roster&rsquo;s public holiday shifts, leave-day counts and days in lieu.
        {isAdmin && ' Changes apply from now on: rosters already built and leave already approved are not recalculated.'}
      </p>

      {error && <p className="text-sm text-flagRed" role="alert">{error}</p>}

      {isAdmin && holidays && missing.length > 0 && (
        <div className="card flex flex-wrap items-center justify-between gap-3 p-4" data-testid="missing-standard">
          <div className="flex items-start gap-2 text-sm text-ink">
            <TriangleAlert className="mt-0.5 h-4 w-4 flex-shrink-0 text-ink-muted" aria-hidden="true" />
            <p>
              {holidays.length === 0
                ? `No public holidays are on record for ${year}.`
                : `${missing.length} standard holiday${missing.length === 1 ? ' is' : 's are'} not on record for ${year}.`}
              <span className="block text-xs text-ink-muted">
                {missing.map(h => h.name).join(', ')}
              </span>
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => run(() => addPublicHolidays(missing))}
            className="btn-secondary text-sm"
          >
            Add {missing.length === 1 ? 'it' : `all ${missing.length}`}
          </button>
        </div>
      )}
      {formError && !editing && !deleting && <p className="text-sm text-flagRed" role="alert">{formError}</p>}

      {holidays === null ? (
        <p className="text-sm text-ink-muted">Loading…</p>
      ) : holidays.length === 0 ? (
        !isAdmin && <p className="card p-4 text-sm text-ink-muted">No public holidays are on record for {year} yet.</p>
      ) : (
        <ul className="card divide-y divide-slate-line" aria-label={`Public holidays ${year}`}>
          {holidays.map(h => (
            <li key={h.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-ink">{h.name}</p>
                <p className="text-xs text-ink-muted">{formatWeekdayDate(h.date)}</p>
              </div>
              {isAdmin && (
                <div className="flex flex-shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => { setFormError(''); setEditing({ id: h.id, date: h.date, name: h.name }) }}
                    className="btn-ghost p-2"
                    aria-label={`Edit ${h.name}`}
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => { setFormError(''); setDeleting(h) }}
                    className="btn-ghost p-2"
                    aria-label={`Remove ${h.name}`}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {isAdmin && (
        <p className="text-xs text-ink-muted">
          Election days and other one-off holidays are declared by the President and must be added by hand.
        </p>
      )}

      {editing && (
        <Modal title={editing.id ? 'Edit public holiday' : 'Add public holiday'} onClose={() => setEditing(null)} centered>
          <form onSubmit={saveEditing} className="space-y-4">
            <DateFieldButton
              id="holiday-date"
              label="Date"
              required
              fullWidth
              value={editing.date}
              onChange={date => setEditing(prev => ({ ...prev, date }))}
            />
            <div>
              <label htmlFor="holiday-name" className="label-text">Name</label>
              <input
                id="holiday-name"
                type="text"
                required
                maxLength={80}
                value={editing.name}
                onChange={e => setEditing(prev => ({ ...prev, name: e.target.value }))}
                className="input-field w-full"
                placeholder="e.g. Voting Day"
              />
              <p className="mt-1 text-xs text-ink-muted">
                For a Sunday holiday taken on the Monday, add the Monday too and end its name with &ldquo;(observed)&rdquo;.
              </p>
            </div>
            {formError && <p className="text-sm text-flagRed" role="alert">{formError}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditing(null)} className="btn-secondary text-sm">Cancel</button>
              <button type="submit" disabled={busy} className="btn-primary text-sm">{busy ? 'Saving…' : 'Save'}</button>
            </div>
          </form>
        </Modal>
      )}

      {deleting && (
        <Modal title="Remove public holiday?" onClose={() => setDeleting(null)} centered>
          <div className="space-y-4">
            <p className="text-sm text-ink">
              {deleting.name}, {formatWeekdayDate(deleting.date)}, will be treated as an ordinary day from now on.
              Rosters already built for that day keep their holiday shifts until they are rebuilt.
            </p>
            {formError && <p className="text-sm text-flagRed" role="alert">{formError}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDeleting(null)} className="btn-secondary text-sm">Cancel</button>
              <button
                type="button"
                disabled={busy}
                onClick={() => run(() => deletePublicHoliday(deleting.id), () => setDeleting(null))}
                className="btn-danger text-sm"
              >
                {busy ? 'Removing…' : 'Remove'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
