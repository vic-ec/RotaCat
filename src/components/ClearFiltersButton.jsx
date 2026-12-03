// The app's one "clear the search and filters" control: a round (x) after
// the Filter button, shown only while something is actually narrowing the
// list. Toolbar renders it on every list page that uses it; a page that
// builds its own toolbar row (All Leave, All Requests) renders this same
// button rather than a text link of its own. Named by its hover/tap label.
export default function ClearFiltersButton({ onClick, className = '' }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Clear all filters"
      title="Clear all filters"
      className={`toolbar-clear-btn flex-shrink-0 ${className}`}
    >
      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="m9.5 9.5 5 5m0-5-5 5" />
      </svg>
    </button>
  )
}
