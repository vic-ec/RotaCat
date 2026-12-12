import { useState } from 'react'
import { saturdaysInMonth, formatWeekendRange } from '../../lib/weekendPlanner'
import { MONTH_LABELS, quarterMonthsFrom, quarterLabel } from './viewHelpers'
import { weekendClipboard, monthsClipboard, loadEntriesBySaturday } from './weekendClipboard'

// Copy / Paste / Clear for a weekend, the viewed month and the quarter
// from it: the confirmation modals' state, the clipboard writers and the
// confirmed writes.
export function useWeekendBulkActions({
  isAdmin, clipboard, setClipboard, byWeekend, monthSaturdays, fetchedSet, viewYear, viewMonth,
  selectedSaturday, setSaving, setError, deleteEntries, insertEntries, pushUndo,
}) {
  // Copy/Paste/Clear (admin-only). clipboard/setClipboard are owned by
  // WeekendPlanner.jsx (the orchestrator), not local state here: this
  // component unmounts every time the admin switches back to the year
  // overview, which would otherwise drop whatever was copied. It lasts
  // until a full page reload. Its shape is in weekendClipboard.js:
  // { granularity: 'weekend' | 'months', sourceLabel, months } where months
  // is always an array of "month blocks", so planWeekendPasteAcrossMonths
  // handles both uniformly (a weekend is one block of one weekend).
  const [pasteOpen, setPasteOpen] = useState(null) // { saturday } or null: the Paste window, and the weekend it opens on
  const [copyMonthsOpen, setCopyMonthsOpen] = useState(false)
  const [showClearMonthModal, setShowClearMonthModal] = useState(false)
  const [showClearQuarterModal, setShowClearQuarterModal] = useState(false)
  const [clearWeekendTarget, setClearWeekendTarget] = useState(null) // saturday string or null

  function copyWeekend(saturday) {
    setClipboard(weekendClipboard(saturday, byWeekend.get(saturday)))
  }

  // The whole viewed month, weekends already over included (the month view
  // only loads from today on, so those are read here).
  async function copyMonth() {
    const months = [{ year: viewYear, month: viewMonth }]
    try {
      const entriesBySaturday = await loadEntriesBySaturday(saturdaysInMonth(viewYear, viewMonth), { fetchedSet, byWeekend })
      setClipboard(monthsClipboard(months, entriesBySaturday))
    } catch (err) {
      setError(err.message)
    }
  }

  // Paste opens on a weekend when one is given (a card's menu, the
  // Selected weekend card) or already selected; the window itself is where
  // the target is chosen and changed.
  function openPaste(saturday) {
    setPasteOpen({ saturday: saturday ?? selectedSaturday ?? null })
  }

  // Delete-then-insert order matters for 'overwrite' mode: plan.toDelete
  // clears every existing entry on each target weekend (freeing up
  // unique(weekend_saturday, profile_id) for a copied profile who'd
  // otherwise still collide with their own pre-paste row) before
  // plan.toInsert writes the copied set. Both legs share ONE batchId so
  // the whole paste — deletes and inserts together — restores as a single
  // "Undo," not weekend-by-weekend. An overwrite that actually deleted
  // something gets the post-action Undo toast; a plain fill-empty paste
  // (nothing lost) doesn't need one — it's still individually restorable
  // from the Recent actions panel like everything else. Clipboard is
  // deliberately left populated afterward — the same copied source is a
  // reasonable thing to paste into more than one target in a row.
  async function handleConfirmPaste(plan, targetLabel) {
    setSaving(true)
    const batchId = crypto.randomUUID()
    const deleteOk = await deleteEntries(plan.toDelete, batchId)
    if (deleteOk) await insertEntries(plan.toInsert, batchId)
    setSaving(false)
    const label = `Pasted into ${targetLabel}${plan.toDelete.length > 0 ? ' (overwrite)' : ''}`
    setPasteOpen(null)
    if (plan.toDelete.length > 0 || plan.toInsert.length > 0) pushUndo(batchId, label)
  }

  async function handleConfirmClearMonth() {
    setSaving(true)
    const batchId = crypto.randomUUID()
    const toDelete = monthSaturdays.flatMap(s => Object.values(byWeekend.get(s) || {}).flat())
    await deleteEntries(toDelete, batchId)
    setSaving(false)
    setShowClearMonthModal(false)
    if (toDelete.length > 0) pushUndo(batchId, `Cleared ${MONTH_LABELS[viewMonth - 1]} ${viewYear}`)
  }

  async function handleConfirmClearQuarter() {
    setSaving(true)
    const batchId = crypto.randomUUID()
    const quarterMonths = quarterMonthsFrom(viewYear, viewMonth)
    const toDelete = quarterMonths.flatMap(({ year, month }) =>
      saturdaysInMonth(year, month).filter(s => fetchedSet.has(s)).flatMap(s => Object.values(byWeekend.get(s) || {}).flat())
    )
    await deleteEntries(toDelete, batchId)
    setSaving(false)
    setShowClearQuarterModal(false)
    if (toDelete.length > 0) pushUndo(batchId, `Cleared ${quarterLabel(quarterMonths)}`)
  }

  async function handleConfirmClearWeekend() {
    setSaving(true)
    const batchId = crypto.randomUUID()
    const toDelete = Object.values(byWeekend.get(clearWeekendTarget) || {}).flat()
    const label = formatWeekendRange(clearWeekendTarget)
    await deleteEntries(toDelete, batchId)
    setSaving(false)
    setClearWeekendTarget(null)
    if (toDelete.length > 0) pushUndo(batchId, `Cleared ${label}`)
  }

  // The phone's ⊕: one Paste action while something is copied.
  const pasteActions = !isAdmin || !clipboard ? [] : [{ key: 'paste', label: 'Paste…', onClick: () => openPaste() }]

  return {
    pasteOpen, setPasteOpen, copyMonthsOpen, setCopyMonthsOpen, showClearMonthModal, setShowClearMonthModal,
    showClearQuarterModal, setShowClearQuarterModal, clearWeekendTarget, setClearWeekendTarget, copyWeekend, copyMonth,
    openPaste, handleConfirmPaste, handleConfirmClearMonth, handleConfirmClearQuarter, handleConfirmClearWeekend, pasteActions,
  }
}
