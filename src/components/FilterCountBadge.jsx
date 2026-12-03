// How many filters are on, as a small round number inside a Filter button
// (the one FilterPanel has always shown). Used by every filter trigger:
// FilterPanel, a Toolbar filter facet, the phone's Filters button and the
// floating menu's Filter button. Nothing when no filter is on.
export default function FilterCountBadge({ count, className = '' }) {
  if (!count) return null
  return (
    <span className={`flex h-4 min-w-[1rem] flex-shrink-0 items-center justify-center rounded-full bg-white/25 px-1 text-[10px] font-semibold ${className}`}>
      {count}
    </span>
  )
}
