// The app's "working on it" ring: a pale circle with a darker quarter that
// goes round. The same drawing as the Generate roster screen's spinner.
// Takes its colour from the text colour; the caller adds the spin.
export default function SpinnerRing(props) {
  return (
    <svg fill="none" viewBox="0 0 24 24" {...props}>
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
    </svg>
  )
}
