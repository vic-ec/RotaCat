// Copyright line shown at the bottom of every unauthenticated auth screen.
// `onLight` switches to dark secondary text (`ink-light`, 7.6:1 on white)
// for use on a light panel or the mobile bottom sheet; the default
// (on-fill/70) is for the desktop accent background, which is teal in the
// light theme and near-black in the dark one -- hence the token rather
// than a literal white. `topGap` lets a caller match this line's
// margin-top to its own bottom padding, so the space above and below the
// footer line reads as equal instead of defaulting to a small fixed gap.
// `compact` drops the size below the usual text-xs, for pages where it
// should read as quieter than nearby helper text (e.g. "Already have an
// account?"). The login page leaves it off: 12px is the floor the
// redesign sets for this line.
// `onSheen` is for the phone sheet, which sits directly on the auth pages'
// deep brushed ground: the sheet's own muted ink, which stays light in both
// themes (on-fill inverts to near-black on the dark theme and would vanish).
// It is also a size down there (11px, one above the version line), to keep
// the short sheet quiet.
import { versionLabel } from '../lib/appVersion'

export default function AuthFooter({ onLight = false, onSheen = false, topGap = 'mt-3', compact = false }) {
  const tone = onSheen ? 'text-auth-sheet-ink-light' : onLight ? 'text-ink-light' : 'text-on-fill/70'
  return (
    <p className={`${topGap} text-center ${compact ? 'text-[10px]' : onSheen ? 'text-[11px]' : 'text-xs'} ${tone}`}>
      © {new Date().getFullYear()} vic-ec. All rights reserved.
      {/* Which version this device is running — asked for when someone can't
          sign in. A size down and dimmer than the copyright line, so it reads
          as a footnote to it rather than a second line of the same weight. */}
      <span className="mt-0.5 block text-[10px] opacity-60" data-testid="app-version">RotaCat {versionLabel()}</span>
    </p>
  )
}
