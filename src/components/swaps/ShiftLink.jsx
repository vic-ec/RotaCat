import { Link } from 'react-router-dom'
import { longDate, rosterLinkFor, shiftLine } from '../../lib/swapRequests'
import { shortDate } from '../../lib/reviewLog'

// A named shift: a teal underlined link to its day on the roster, with the
// doctor lit. `form` picks the words: 'line' ("Thu 17 Dec · 15:00–01:00"),
// 'date' ("Thu 17 Dec") or 'long' ("Thursday 17 December"). A shift that
// has since been taken off the roster is plain text.
export default function ShiftLink({ entry, doctorId, form = 'line', className = '' }) {
  const to = rosterLinkFor(entry, doctorId)
  if (!to) return <span className={`text-ink-muted ${className}`}>Shift no longer on the roster</span>
  const text = form === 'date' ? shortDate(entry.date) : form === 'long' ? longDate(entry.date) : shiftLine(entry)
  return (
    <Link to={to} onClick={e => e.stopPropagation()} className={`font-semibold text-accent-dark underline underline-offset-2 hover:text-accent ${className}`}>
      {text}
    </Link>
  )
}
