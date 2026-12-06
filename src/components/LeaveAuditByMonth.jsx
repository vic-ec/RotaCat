import { Fragment, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { CalendarX2, ChevronRight, X } from 'lucide-react'
import RowActionIcon from './RowActionIcon'
import { CANCELLABLE_STATUSES } from '../lib/leaveCancellation'
import { MONTH_ABBR, formatShortDateRange, todayStr } from '../lib/dateRange'
import { LEAVE_TYPE_LABELS, leaveTypeCode, leaveTypeLabelWithCode } from '../lib/leaveRequests'
import { leaveGroupInk, leaveTypeGroupKey } from '../lib/leaveMatrix'
import { MONTH_SHADES, monthShadeStep, sinceLastBreakText } from '../lib/leaveAuditByMonth'
import { myYearPath } from '../lib/myYearLinks'
import { fullDoctorName, DOCTOR_NAME_COL_PX } from '../lib/doctorNames'
import { CONTRACT_TYPE_LABEL } from '../lib/doctorSort'

const OT_SUBTYPE_SHORT = { LRCHC: 'Day Hosp', DPM_BCH: 'TB Hosp', PSYCH: 'Psych' }
import { useSwatch } from '../lib/useSwatch'
import { useIsDesktop } from '../lib/useIsDesktop'
import { useDismissablePopover } from '../lib/useDismissablePopover'
import { ActionSheet } from './ActionSheet'
import SectionBar from './SectionBar'
import LeaveCodeBox from './myYear/LeaveCodeBox'
import { plural } from '../lib/text'

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const COLUMN_COUNT = 1 + 12 + 6 + 1
const MONTH_COL_PX = 46
// Timeline: a wider month, so a week reads as a bar.
const TIMELINE_MONTH_PX = 64
const STRIP_H = 36

// Timeline: a doctor's whole year as ONE drawing (an SVG), not twelve boxes:
// a bar per leave at its exact days, light leave-type colours, the code on
// a bar wide enough, and the today line. Month lines are the cell's painted
// background. A phone scrolls this smoothly; twelve positioned boxes a row
// did not. Bars sit on the midline; a doctor with pending leave gets two
// lanes (approved above, pending dashed and thin below).
function dayX(dateStr, year, { end = false } = {}) {
  const y = Number(dateStr.slice(0, 4))
  if (y < year) return 0
  if (y > year) return 12 * TIMELINE_MONTH_PX
  const m = Number(dateStr.slice(5, 7)) - 1
  const d = Number(dateStr.slice(8, 10))
  const dim = new Date(year, m + 1, 0).getDate()
  return m * TIMELINE_MONTH_PX + ((end ? d : d - 1) / dim) * TIMELINE_MONTH_PX
}

function YearStrip({ requests, year, name, onOpen }) {
  const width = 12 * TIMELINE_MONTH_PX
  const twoLanes = (requests || []).some(r => r.status === 'pending')
  const today = todayStr()
  const todayX = today.startsWith(`${year}-`) ? (dayX(today, year) + dayX(today, year, { end: true })) / 2 : null
  const open = (e, request) => { e.stopPropagation(); onOpen(request, e.currentTarget.getBoundingClientRect()) }
  return (
    <svg width={width} height={STRIP_H} viewBox={`0 0 ${width} ${STRIP_H}`} className="block" role="group" aria-label={`${name}, leave in ${year}`} data-testid="year-strip">
      {(requests || []).map(r => {
        const x = dayX(r.date_from, year)
        const w = Math.max(3, dayX(r.date_to, year, { end: true }) - x)
        if (dayX(r.date_to, year, { end: true }) <= 0 || x >= width) return null
        const ink = leaveGroupInk(leaveTypeGroupKey(r.leave_type))
        const pending = r.status === 'pending'
        const y = pending ? 25 : twoLanes ? 5 : 9.5
        const h = pending ? 8 : 17
        const label = `${LEAVE_TYPE_LABELS[r.leave_type] || 'Leave'}${pending ? ', pending' : ''}, ${formatShortDateRange(r.date_from, r.date_to)}`
        return (
          <g
            key={r.id}
            role="button"
            tabIndex={0}
            aria-label={label}
            data-testid="leave-bar"
            data-request-id={r.id}
            className="cursor-pointer focus:outline-none"
            onClick={e => open(e, r)}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(e, r) } }}
          >
            <title>{`${leaveTypeLabelWithCode(r.leave_type)}${pending ? ' (pending)' : ''}: ${formatShortDateRange(r.date_from, r.date_to)}`}</title>
            <rect
              x={x + 0.5} y={y} width={w - 1} height={h} rx={3}
              fill={`color-mix(in srgb, ${ink} ${pending ? 8 : 14}%, transparent)`}
              stroke={pending ? ink : `color-mix(in srgb, ${ink} 45%, transparent)`}
              strokeDasharray={pending ? '3 2' : undefined}
            />
            {!pending && w >= 22 && (
              <text x={x + w / 2} y={y + 12} textAnchor="middle" fontSize="9" fontWeight="700" fill={ink} pointerEvents="none">{leaveTypeCode(r.leave_type)}</text>
            )}
          </g>
        )
      })}
      {todayX != null && <line x1={todayX} x2={todayX} y1={0} y2={STRIP_H} stroke="rgb(var(--color-accent))" strokeWidth={2} pointerEvents="none" />}
    </svg>
  )
}
// A month's day count in the shade of how much leave it holds.
const shadeStyle = step => (step > 0 ? { backgroundColor: `var(--month-shade-${step})` } : undefined)

// One month for one doctor: each leave entry, the annual / sick / other
// subtotal, and the way to the roster and to their year.
// `pinned` false is the hover preview: the links are greyed (moving the
// pointer to them would close it) and a hint says to click the month.
// `onClose` puts an × in the corner (the desktop popover once pinned; the
// phone sheet has its own).
// `onOpenLeave(request, rect)`: a tap on a leave opens its Leave details.
function MonthBreakdown({ row, month, year, rosterTo, pinned = true, onClose = null, onCancelLeave = null, onOpenLeave = null }) {
  const linkClass = 'flex min-h-[44px] items-center font-medium md:min-h-0'
  const live = `${linkClass} text-accent hover:text-accent-dark`
  const greyed = `${linkClass} cursor-default text-ink-muted`
  const entries = row.entries[month]
  const split = { annual: 0, sick: 0, other: 0 }
  for (const e of entries) split[e.bucket] += e.days
  return (
    <div data-testid="month-breakdown" className="relative text-sm">
      {onClose && (
        <button type="button" onClick={onClose} aria-label="Close" className="btn-close absolute -right-1 -top-1 h-6 w-6 text-ink-muted">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
      <p className="font-display text-base font-semibold text-ink">{MONTH_NAMES[month]} {year}</p>
      <p className="text-xs text-ink-muted">{row.name} {row.surname}</p>
      {entries.length === 0 ? (
        <p className="mt-3 text-ink-muted">No leave this month.</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {entries.map(({ request, days }) => {
            const label = LEAVE_TYPE_LABELS[request.leave_type] || request.leave_type
            const dates = formatShortDateRange(request.date_from, request.date_to)
            const canCancel = pinned && onCancelLeave && CANCELLABLE_STATUSES.includes(request.status)
            return (
              <li key={request.id} className="flex items-center gap-2">
                {/* The leave itself: a tap opens its Leave details. */}
                <button
                  type="button"
                  disabled={!pinned || !onOpenLeave}
                  onClick={e => onOpenLeave?.(request, e.currentTarget.getBoundingClientRect())}
                  aria-label={`${label}, ${dates}, ${plural(days, 'day')}. Leave details`}
                  className="-mx-1 flex min-w-0 flex-1 items-center gap-2 rounded px-1 py-0.5 text-left enabled:hover:bg-canvas-sunken disabled:cursor-default"
                >
                  <LeaveCodeBox leaveType={request.leave_type} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-3">
                      <span className="truncate font-medium text-ink">{label}</span>
                      <span className="flex-shrink-0 font-semibold text-ink">{plural(days, 'day')}</span>
                    </span>
                    <span className="block text-xs text-ink-muted">{dates}</span>
                  </span>
                </button>
                {canCancel && (
                  // Level with the leave's first line (its name and days).
                  <span className="-mr-2 flex-shrink-0 self-start">
                    <RowActionIcon
                      icon={<CalendarX2 className="h-4 w-4" />}
                      title="Cancel leave"
                      label={`Cancel ${label}, ${dates}`}
                      onClick={() => onCancelLeave(request)}
                      tone="danger"
                    />
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      )}
      <p className="mt-3 flex items-baseline justify-between gap-3 border-t border-slate-line pt-2 text-xs text-ink-muted">
        <span>Annual {split.annual} · Sick {split.sick} · Other {split.other}</span>
        <span className="text-sm font-semibold text-ink">{plural(row.months[month], 'day')}</span>
      </p>
      <p className="mt-2 flex items-center gap-4">
        {pinned ? (
          <>
            {rosterTo && <Link to={rosterTo} className={live}>Roster ›</Link>}
            <Link to={myYearPath(row.profileId, { tab: 'leave', year })} className={live}>{row.name || row.surname}’s year ›</Link>
          </>
        ) : (
          <>
            {rosterTo && <span className={greyed} aria-disabled="true">Roster ›</span>}
            <span className={greyed} aria-disabled="true">{row.name || row.surname}’s year ›</span>
          </>
        )}
      </p>
      {!pinned && (
        <p className="mt-2 rounded-lg bg-canvas-sunken px-2 py-1.5 text-xs text-ink-muted" data-testid="month-breakdown-hint">
          Click the month to keep this open and use the links.
        </p>
      )}
    </div>
  )
}

// All Leave › By month. Same frame, sections and sticky Doctor column as
// the By leave type table. A month cell opens its breakdown: on hover and
// keyboard focus on desktop, pinned by a click; a bottom sheet on a phone.
// The cells never navigate — the name and the arrow at the end of the row
// are what open a doctor's year.
// Eleven solid 1px lines, one at the start of each month after January:
// exactly where the header cells draw their own left borders (the table is
// border-separate, so a header's border-l is the first pixel of its
// column), so header and body lines meet. Solid on purpose: a repeating
// gradient with transparent gaps is painted black by an iPhone full-page
// capture, which drops a gradient stop's transparency.
const MONTH_LINE = 'linear-gradient(rgb(var(--color-slate-line)), rgb(var(--color-slate-line)))'
const MONTH_LINES_STYLE = {
  backgroundImage: Array.from({ length: 11 }, () => MONTH_LINE).join(', '),
  backgroundSize: '1px 100%',
  backgroundRepeat: 'no-repeat',
  backgroundPosition: Array.from({ length: 11 }, (_, m) => `${(m + 1) * TIMELINE_MONTH_PX}px 0`).join(', '),
}

export default function LeaveAuditByMonth({
  sections, collapsedSections, onToggleSection, displayNames, columnLabelOf, year, monthIds = {}, tableRef, tableFill,
  // What a leave in a month's breakdown opens: onOpenRequest(request, rect)
  // (its Leave details).
  onOpenRequest = () => {},
  // Timeline: each doctor's year as one strip of bars (requestsByProfile:
  // their approved and pending leave) instead of the day counts.
  timeline = false, requestsByProfile = new Map(),
  // A "Cancel" icon beside each leave in the month breakdown (admins; it
  // opens CancelLeaveModal) — so leave on any date can be cancelled here.
  onCancelLeave = null,
}) {
  const swatch = useSwatch()
  const isDesktop = useIsDesktop(768)
  // The selected doctor's row (a tap on the row; again clears it), tinted
  // as Hours Summary's is.
  const [selectedId, setSelectedId] = useState(null)
  // { row, month, rect, pinned }
  const [open, setOpen] = useState(null)
  const popoverRef = useRef(null)
  useDismissablePopover(Boolean(open?.pinned) && isDesktop, () => setOpen(null), popoverRef)

  useEffect(() => {
    if (!open) return undefined
    const onKey = e => { if (e.key === 'Escape') setOpen(null) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  const rosterLink = month => {
    const id = monthIds[`${year}-${String(month + 1).padStart(2, '0')}`]
    return id ? `/roster/${id}` : null
  }
  const show = (row, month, el, pinned) => setOpen({ row, month, rect: el.getBoundingClientRect(), pinned })
  const isOpen = (row, month) => open?.row.profileId === row.profileId && open.month === month

  const hasRows = sections.some(s => s.rows.length > 0)
  const popoverStyle = open && isDesktop ? (() => {
    const width = 340
    const left = Math.max(8, Math.min(open.rect.left, window.innerWidth - width - 8))
    const below = window.innerHeight - open.rect.bottom > 260
    return below
      ? { left, top: open.rect.bottom + 6, width }
      : { left, bottom: window.innerHeight - open.rect.top + 6, width }
  })() : null

  return (
    <>
      <div ref={tableRef} style={tableFill} className="mt-4 overflow-auto rounded-lg border border-slate-line">
        <table className={`w-full ${timeline ? 'min-w-[1400px]' : 'min-w-[1180px]'} table-fixed border-separate border-spacing-0 text-xs`} data-testid="all-leave-by-month">
          <colgroup>
            <col style={{ width: DOCTOR_NAME_COL_PX }} />
            {MONTH_ABBR.map(m => <col key={m} style={{ width: timeline ? TIMELINE_MONTH_PX : MONTH_COL_PX }} />)}
            <col className="w-[66px]" /><col className="w-[66px]" /><col className="w-[52px]" /><col className="w-[52px]" /><col className="w-[60px]" />
            <col className="w-[150px]" />
            <col />
          </colgroup>
          <thead className="sticky top-0 z-10">
            <tr className="text-[10px] uppercase tracking-wide text-ink-muted">
              <th scope="col" className="sticky left-0 z-20 border-b border-r border-slate-line bg-canvas-sunken px-2 py-1.5 text-left">Doctor</th>
              {MONTH_ABBR.map((m, i) => (
                <th key={m} scope="col" title={MONTH_NAMES[i]} className={`border-b border-slate-line bg-canvas-sunken px-1 py-1.5 text-center font-medium ${i > 0 ? 'border-l' : ''} ${todayStr().startsWith(`${year}-${String(i + 1).padStart(2, '0')}`) ? 'text-accent' : ''}`}>{m}</th>
              ))}
              {['Annual booked', 'Annual left', 'Sick', 'Other', 'Total days'].map((h, i) => (
                <th key={h} scope="col" className={`border-b border-slate-line bg-canvas-sunken px-1 py-1.5 text-center align-bottom font-medium ${i === 0 ? 'border-l' : ''}`}>{h}</th>
              ))}
              <th scope="col" className="border-b border-slate-line bg-canvas-sunken px-2 py-1.5 text-left align-bottom font-medium">Since last break</th>
              <th className="border-b border-slate-line bg-canvas-sunken" />
            </tr>
          </thead>
          <tbody className="[&>tr:last-child>td]:border-b-0">
            {!hasRows ? (
              <tr><td colSpan={COLUMN_COUNT} className="px-2 py-4 text-center text-ink-muted">No doctors match these filters.</td></tr>
            ) : sections.map(section => (
              <Fragment key={section.key}>
                <tr
                  onClick={() => onToggleSection(section.key)}
                  className="cursor-pointer transition-[filter] hover:brightness-110 active:brightness-110"
                >
                  <td colSpan={COLUMN_COUNT} className="border-b border-slate-hairline bg-canvas p-1">
                    <SectionBar label={section.label} count={section.rows.length} collapsed={collapsedSections[section.key]} />
                  </td>
                </tr>
                {!collapsedSections[section.key] && section.rows.map(row => {
                  const yearTo = myYearPath(row.profileId, { year })
                  const fullName = `${row.name} ${row.surname}`
                  // "EC Intern" / "OT Intern · Psych" (the current OT rotation),
                  // as Hours Summary names them; ⅝ is the one contract worth
                  // saying — full-time is the default.
                  const subtype = row.contractType === 'Junior_Doctor_Overtime' ? OT_SUBTYPE_SHORT[row.psychSubcategory] : null
                  const underName = [columnLabelOf(row.profileId), subtype, row.contractType === 'five_eighths' ? CONTRACT_TYPE_LABEL.five_eighths : null].filter(Boolean).join(' · ')
                  return (
                    <tr
                      key={row.profileId}
                      className="group cursor-pointer"
                      aria-selected={selectedId === row.profileId}
                      data-testid="all-leave-row"
                      onClick={() => setSelectedId(id => (id === row.profileId ? null : row.profileId))}
                    >
                      {/* Above the bars (z-[4]), so they slide under it when
                          the table scrolls sideways. */}
                      <td title={fullName} className={`sticky left-0 z-[4] border-b border-b-slate-hairline border-r border-r-slate-line px-2 py-1.5 align-top ${
                        selectedId === row.profileId ? 'bg-accent-tint shadow-[inset_3px_0_0_rgb(var(--color-accent))]' : 'bg-canvas group-hover:bg-canvas-cool'
                      }`}>
                        <Link
                          to={yearTo}
                          onClick={e => e.stopPropagation()}
                          aria-label={`${fullName}’s year`}
                          className="inline-block max-w-full truncate whitespace-nowrap rounded px-1.5 py-0.5 align-bottom text-[10px] font-medium hover:underline"
                          style={swatch.fill(row.colorCode || '#4A90D9', { text: true })}
                        >
                          {fullDoctorName(row, displayNames.get(row.profileId) ?? row.surname)}
                        </Link>
                        <p className="mt-0.5 truncate text-[10px] text-ink-muted">{underName}</p>
                      </td>
                      {timeline ? (
                        <td
                          colSpan={12}
                          className={`border-b border-b-slate-hairline p-0 align-middle ${selectedId === row.profileId ? 'bg-accent-tint/50' : ''}`}
                          // Month lines painted once, not a border per cell.
                          style={MONTH_LINES_STYLE}
                        >
                          <YearStrip
                            requests={requestsByProfile.get(row.profileId)}
                            year={year}
                            name={fullName}
                            onOpen={(request, rect) => { setSelectedId(row.profileId); onOpenRequest(request, rect) }}
                          />
                        </td>
                      ) : row.months.map((days, month) => (
                        <td key={month} className={`border-b border-b-slate-hairline p-0.5 ${month > 0 ? 'border-l border-l-slate-line' : ''} ${selectedId === row.profileId ? 'bg-accent-tint/50' : ''}`}>
                          {/* The month's days, shaded by how many; hover or
                              tap for the leave behind them. A plain number:
                              a timeline of bars here was too heavy for a
                              phone to scroll smoothly. */}
                          <button
                            type="button"
                            aria-label={`${fullName}, ${MONTH_NAMES[month]}: ${plural(days, 'day')} on leave`}
                            aria-expanded={isOpen(row, month)}
                            onMouseEnter={e => { if (isDesktop && !open?.pinned) show(row, month, e.currentTarget, false) }}
                            onMouseLeave={() => { if (isDesktop && !open?.pinned) setOpen(null) }}
                            onFocus={e => { if (isDesktop && !open?.pinned) show(row, month, e.currentTarget, false) }}
                            onBlur={() => { if (isDesktop && !open?.pinned) setOpen(null) }}
                            onClick={e => {
                              e.stopPropagation()
                              setSelectedId(row.profileId)
                              if (isOpen(row, month) && open.pinned) setOpen(null)
                              else show(row, month, e.currentTarget, true)
                            }}
                            aria-pressed={isOpen(row, month) && open.pinned}
                            data-testid="month-cell"
                            data-days={days}
                            className={`flex h-8 w-full items-center justify-center rounded text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${
                              days > 0 ? 'font-semibold text-ink' : 'text-ink-muted'
                            } ${isOpen(row, month) ? (open.pinned ? 'ring-2 ring-inset ring-accent' : 'ring-2 ring-inset ring-ink') : ''}`}
                            style={shadeStyle(monthShadeStep(days))}
                          >
                            {days}
                          </button>
                        </td>
                      ))}
                      <td className={`border-b border-l border-b-slate-hairline border-l-slate-line px-1 py-1.5 text-center font-semibold text-ink ${selectedId === row.profileId ? 'bg-accent-tint/50' : ''}`}>{row.annual}</td>
                      <td className={`border-b border-slate-hairline px-1 py-1.5 text-center text-ink ${selectedId === row.profileId ? 'bg-accent-tint/50' : ''}`}>{row.annualLeft}</td>
                      <td className={`border-b border-slate-hairline px-1 py-1.5 text-center text-ink ${selectedId === row.profileId ? 'bg-accent-tint/50' : ''}`}>{row.sick}</td>
                      <td className={`border-b border-slate-hairline px-1 py-1.5 text-center text-ink ${selectedId === row.profileId ? 'bg-accent-tint/50' : ''}`}>{row.other}</td>
                      <td className={`border-b border-slate-hairline px-1 py-1.5 text-center font-semibold text-ink ${selectedId === row.profileId ? 'bg-accent-tint/50' : ''}`}>{row.total}</td>
                      <td className={`border-b border-slate-hairline px-2 py-1.5 text-ink-light ${selectedId === row.profileId ? 'bg-accent-tint/50' : ''}`}>
                        <span className="flex flex-wrap items-center gap-1.5">
                          {sinceLastBreakText(row.sinceBreak)}
                          {row.sinceBreak.long && <span className="chip-amber rounded-full px-1.5 py-0.5 text-[10px] font-medium">Long</span>}
                        </span>
                      </td>
                      <td className={`border-b border-slate-hairline px-1 text-right ${selectedId === row.profileId ? 'bg-accent-tint/50' : ''}`}>
                        <Link
                          to={yearTo}
                          onClick={e => e.stopPropagation()}
                          aria-label={`Open ${fullName}’s year`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded text-ink-muted hover:bg-canvas-sunken hover:text-ink"
                        >
                          <ChevronRight className="h-4 w-4" aria-hidden="true" />
                        </Link>
                      </td>
                    </tr>
                  )
                })}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>

      {open && isDesktop && createPortal(
        <div
          ref={popoverRef}
          role="dialog"
          aria-label={`${MONTH_NAMES[open.month]} ${year}, ${open.row.name} ${open.row.surname}`}
          style={popoverStyle}
          className={`fixed z-50 popup ${open.pinned ? '' : 'pointer-events-none'}`}
        >
          <MonthBreakdown row={open.row} month={open.month} year={year} rosterTo={rosterLink(open.month)} pinned={open.pinned} onClose={open.pinned ? () => setOpen(null) : null} onCancelLeave={onCancelLeave ? r => { setOpen(null); onCancelLeave(r) } : null} onOpenLeave={(r, rect) => { setOpen(null); onOpenRequest(r, rect) }} />
        </div>,
        document.body,
      )}
      {open && !isDesktop && (
        <ActionSheet title="Month" onClose={() => setOpen(null)}>
          <div className="px-3 pb-3 pt-1">
            <MonthBreakdown row={open.row} month={open.month} year={year} rosterTo={rosterLink(open.month)} onCancelLeave={onCancelLeave ? r => { setOpen(null); onCancelLeave(r) } : null} onOpenLeave={r => { setOpen(null); onOpenRequest(r, null) }} />
          </div>
        </ActionSheet>
      )}
    </>
  )
}

// Under the table: the four shades, and what "Long" means.
export function ByMonthLegend({ longBreakDays }) {
  return (
    <div className="space-y-2 text-sm text-ink" data-testid="by-month-legend">
      <ul className="flex flex-col gap-2" aria-label="Days on leave in a month">
        {MONTH_SHADES.map(s => (
          <li key={s.step} className="flex items-center gap-2">
            <span aria-hidden="true" className="inline-block h-3.5 w-3.5 rounded border border-slate-line" style={shadeStyle(s.step)} />
            {s.label}
          </li>
        ))}
        <li className="text-ink-muted">Hover or tap a month for its leave.</li>
      </ul>
      <p>
        <span className="chip-amber mr-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-medium">Long</span>
        More than {longBreakDays} days since a break of 5 or more days of annual leave in a row.
      </p>
    </div>
  )
}
