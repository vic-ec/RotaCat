import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useNavigate } from 'react-router-dom'
import { Calendar, FileText, NotebookTabs, Pencil } from 'lucide-react'
import { QuickActionRow } from './ContactQuickMenu'
import { KebabIcon } from '../pages/staffList/icons'
import { computeAnchoredPosition } from '../lib/popoverPosition'
import { useDismissablePopover } from '../lib/useDismissablePopover'
import Tag from './Tag'
import LeaveCodeBox from './myYear/LeaveCodeBox'
import { LEAVE_TYPE_LABELS } from '../lib/leaveRequests'
import { reviewStatusLabel } from '../lib/statusLabels'

const STATUS_TONE = { pending: 'warning', approved: 'success', rejected: 'danger', cancelled: 'neutral' }

// One leave request as a two-line row (My year → Leave, My leave →
// Upcoming): type and status, then dates, days and anything after (`detail`,
// e.g. the cover); the links as icons at the right — calendar: the roster
// on its first day; notebook: the planner or the request itself (see
// leaveDestination) — with an empty slot keeping the icons lined up.
// `dates`: the period as words; `days`: a count; `focused` tints the row.
// `onDetail` makes the detail a button (My year: tap "3 shifts · …" for
// the list of shifts); it stays on the dates line and wraps rather than
// being cut off.
// `onEdit` (the user's own pending request): a pencil before the links,
// opening the request to be changed.
// `menu` (My year on a phone): [{ kind, label, to }] — the links go into
// one quick-actions menu behind a kebab, as on the Staff list, in place of
// the icons. kind: 'roster' | 'planner' | 'request', for the icon.
const MENU_ICON = { roster: Calendar, planner: NotebookTabs, request: FileText }

function RowMenu({ items }) {
  const navigate = useNavigate()
  const [anchor, setAnchor] = useState(null)
  const menuRef = useRef(null)
  const triggerRef = useRef(null)
  useDismissablePopover(Boolean(anchor), () => setAnchor(null), menuRef, [triggerRef])
  const width = 224
  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label="Quick actions"
        aria-haspopup="menu"
        aria-expanded={Boolean(anchor)}
        title="Quick actions"
        onClick={e => { const r = e.currentTarget.getBoundingClientRect(); setAnchor(a => (a ? null : r)) }}
        className="relative flex-shrink-0 rounded p-1.5 text-ink-muted transition-colors after:absolute after:-inset-2 after:content-[''] hover:bg-canvas-sunken hover:text-ink active:bg-canvas-sunken active:text-ink"
      >
        <KebabIcon className="h-4 w-4" />
      </button>
      {anchor && createPortal(
        <div
          ref={menuRef}
          role="menu"
          aria-label="Quick actions"
          style={{ ...computeAnchoredPosition(anchor, width), width }}
          className="fixed z-50 overflow-hidden rounded-xl border border-edge bg-canvas-raised py-1 shadow-raised"
        >
          {items.map(item => {
            const Icon = MENU_ICON[item.kind] || FileText
            return (
              <QuickActionRow
                key={item.label}
                icon={<Icon className="h-[18px] w-[18px]" />}
                label={item.label}
                onClick={() => { setAnchor(null); navigate(item.to) }}
              />
            )
          })}
        </div>,
        document.body,
      )}
    </>
  )
}

export default function LeaveRequestRow({ request, dates, days, detail = '', onDetail = null, rosterTo = null, open = null, menu = null, focused = false, onEdit = null }) {
  return (
    <li
      data-request-id={request.id}
      className={`flex items-center gap-2 py-2 pl-4 pr-2 ${focused ? 'bg-accent-tint' : ''}`}
    >
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 items-center gap-2 text-sm font-semibold text-ink">
          <LeaveCodeBox leaveType={request.leave_type} />
          <span className="truncate">{LEAVE_TYPE_LABELS[request.leave_type] || request.leave_type}</span>
          <Tag variant="status" tone={STATUS_TONE[request.status] || 'neutral'}>{reviewStatusLabel(request.status)}</Tag>
        </p>
        {detail && onDetail ? (
          <p className="mt-0.5 flex flex-wrap items-center gap-x-1 text-xs text-ink-muted">
            <span className="whitespace-nowrap">{dates} · {days} day{days === 1 ? '' : 's'} ·</span>
            <button type="button" onClick={onDetail} className="-my-1.5 inline-flex min-h-[32px] items-center gap-0.5 whitespace-nowrap font-medium text-accent">
              {detail}
              <span aria-hidden="true">›</span>
            </button>
          </p>
        ) : (
          <p className="mt-0.5 truncate text-xs text-ink-muted">
            {dates} · {days} day{days === 1 ? '' : 's'}{detail ? ` · ${detail}` : ''}
          </p>
        )}
      </div>
      {menu ? (
        <div className="flex flex-shrink-0 items-center pr-1.5">
          {menu.length > 0 && <RowMenu items={menu} />}
        </div>
      ) : (
      <div className="flex flex-shrink-0 items-center gap-0.5">
        {onEdit && (
          <button
            type="button"
            onClick={onEdit}
            title="Edit request"
            aria-label={`Edit ${LEAVE_TYPE_LABELS[request.leave_type] || 'leave'} request`}
            className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded text-ink-muted transition-colors hover:bg-canvas-sunken hover:text-ink active:bg-canvas-sunken active:text-ink"
          >
            <Pencil className="h-4 w-4" />
          </button>
        )}
        {rosterTo
          ? <RowActionLink to={rosterTo} icon={<Calendar className="h-4 w-4" />} label="Roster" />
          : <span className="h-9 w-9" aria-hidden="true" />}
        {open
          ? <RowActionLink to={open.to} icon={<NotebookTabs className="h-4 w-4" />} label={open.label} />
          : <span className="h-9 w-9" aria-hidden="true" />}
      </div>
      )}
    </li>
  )
}

// RowActionIcon's look as a router link (an in-app page).
function RowActionLink({ to, icon, label }) {
  return (
    <Link
      to={to}
      title={label}
      aria-label={label}
      className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded text-ink-muted transition-colors hover:bg-canvas-sunken hover:text-ink active:bg-canvas-sunken active:text-ink"
    >
      {icon}
    </Link>
  )
}
