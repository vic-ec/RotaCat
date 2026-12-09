import { useEffect, useState } from 'react'
import ProfileAvatar from '../ProfileAvatar'
import GiveGetBlock from './GiveGetBlock'
import SwapRuleTags from './SwapRuleTags'
import { callSwap, dateTimeLabel, fetchTargetCount, pendingRowsFor, personMeta, surname } from '../../lib/swapRequests'

// A request waiting on the viewer: who asks, the two shifts, whether a rule
// is touched, and Accept / Decline, which both open the reply screen.
export default function NeedsReplyCard({ request, viewerId, onOpen }) {
  const cover = request.kind === 'cover'
  const row = pendingRowsFor(request, viewerId)[0]
  const [sentTo, setSentTo] = useState(null)
  const [review, setReview] = useState(null)
  useEffect(() => {
    let live = true
    fetchTargetCount(request.id).then(n => { if (live) setSentTo(n) })
    callSwap('review', { request_id: request.id, target_row_id: row?.id }).then(res => { if (live && res.ok) setReview(res) })
    return () => { live = false }
  }, [request.id, row?.id])
  const meta = [
    personMeta(request.requester),
    sentTo ? `sent to ${sentTo} ${sentTo === 1 ? 'person' : 'people'}` : null,
    request.expires_at ? `reply by ${dateTimeLabel(request.expires_at)}` : null,
  ].filter(Boolean).join(' · ')
  return (
    <article className="card space-y-3 p-4" data-testid="needs-reply-card">
      <div className="flex items-center gap-3">
        <ProfileAvatar profile={request.requester} size={36} />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-ink">{surname(request.requester)} {cover ? 'asks for cover' : 'asks to swap'}</p>
          <p className="text-xs text-ink-muted">{meta}</p>
        </div>
      </div>
      <GiveGetBlock
        give={cover ? { label: `${surname(request.requester)} gives`, entry: request.requester_entry, doctorId: request.requester_id } : { label: 'You give', entry: row?.entry, doctorId: viewerId }}
        get={cover ? null : { label: 'You get', entry: request.requester_entry, doctorId: request.requester_id }}
      />
      {(review || cover) && <SwapRuleTags findings={review?.findings} kind={request.kind} />}
      <div className="flex gap-2">
        <button type="button" className="btn-success btn-sheet" onClick={onOpen}>Accept</button>
        <button type="button" className="btn-danger-outline btn-sheet" onClick={onOpen}>Decline</button>
      </div>
    </article>
  )
}
