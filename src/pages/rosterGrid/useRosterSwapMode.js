import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  callSwap, fetchMyOpenRequestsByEntry, fetchPeople, fetchSwappedEntries, reasonRequired, swapChipState,
} from '../../lib/swapRequests'
import { notifyBadgesChanged } from '../../lib/navBadges'

// Swap mode on the roster: a doctor has tapped "Request swap" on one of
// their own shifts and is now choosing which shifts to ask for.
//
// The list of shifts they could take comes from the server once, for every
// published month, so the choices carry across month and week navigation:
// this state lives on the page, which stays mounted while the month changes.
export function useRosterSwapMode({ profile, rosterMonthId, enabled }) {
  const [mine, setMine] = useState(null)         // the entry being swapped
  const [list, setList] = useState(null)         // the server's candidates answer
  const [people, setPeople] = useState({})
  const [chosen, setChosen] = useState(() => new Set())
  const [reason, setReason] = useState('')
  const [error, setError] = useState(null)
  const [sending, setSending] = useState(false)
  const [openByEntry, setOpenByEntry] = useState({})
  const [swapped, setSwapped] = useState({})

  const profileId = profile?.id
  const refreshMarks = useCallback(() => {
    if (!rosterMonthId) return
    fetchSwappedEntries(rosterMonthId).then(setSwapped)
    if (enabled && profileId) fetchMyOpenRequestsByEntry(profileId).then(setOpenByEntry)
  }, [rosterMonthId, enabled, profileId])
  useEffect(() => { refreshMarks() }, [refreshMarks])

  const mineId = mine?.id
  useEffect(() => {
    if (!mineId) return undefined
    let live = true
    callSwap('candidates', { entry_id: mineId, kind: 'swap' }).then(async res => {
      if (!live) return
      if (!res.ok) { setError(res.error); setList({ candidates: [], unavailable: 0 }); return }
      const names = await fetchPeople(res.candidates.map(c => c.target_id))
      if (!live) return
      setPeople(names)
      setList(res)
    })
    return () => { live = false }
  }, [mineId])

  const tiers = useMemo(() => new Map((list?.candidates || []).map(c => [c.target_entry_id, c.tier])), [list])
  const chosenList = useMemo(() => (list?.candidates || []).filter(c => chosen.has(c.target_entry_id)), [list, chosen])

  const start = useCallback(entry => {
    setMine(entry); setList(null); setChosen(new Set()); setReason(''); setError(null)
  }, [])
  const cancel = useCallback(() => { setMine(null); setList(null); setChosen(new Set()); setError(null) }, [])
  const toggle = useCallback(entryId => {
    setChosen(prev => {
      const next = new Set(prev)
      if (next.has(entryId)) next.delete(entryId); else next.add(entryId)
      return next
    })
  }, [])

  const stateOf = useCallback(
    entry => swapChipState({ entryId: entry.id, myEntryId: mineId, tiers, chosen }),
    [mineId, tiers, chosen],
  )

  const needReason = reasonRequired({ kind: 'swap', selected: chosenList })
  const askedPeople = new Set(chosenList.map(c => c.target_id)).size
  const canSend = chosenList.length > 0 && (!needReason || reason.trim().length > 0) && !sending

  // Sends the request from the desktop panel. Resolves to the toast text,
  // or null when the server refused (the reason is in `error`).
  async function send() {
    setSending(true)
    setError(null)
    const res = await callSwap('create', {
      entry_id: mineId, kind: 'swap', reason: reason.trim(),
      targets: chosenList.map(c => ({ target_id: c.target_id, target_entry_id: c.target_entry_id })),
    })
    setSending(false)
    if (!res.ok) { setError(res.error); return null }
    const text = `Request sent to ${askedPeople} ${askedPeople === 1 ? 'person' : 'people'}`
    done()
    return text
  }

  // After a request went out (from the panel or the sheet).
  function done() {
    cancel()
    refreshMarks()
    notifyBadgesChanged()
  }

  return {
    active: Boolean(mine), mine, loading: Boolean(mine) && list === null, list, people, chosen, chosenList, reason, setReason,
    error, sending, needReason, askedPeople, canSend, openByEntry, swapped,
    start, cancel, toggle, stateOf, send, done,
  }
}
