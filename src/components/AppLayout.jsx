import { Suspense, useCallback, useEffect, useRef, useState } from 'react'
import OnCallSwitch from './OnCallSwitch'
import { NavLink, Outlet, useNavigate, useLocation } from 'react-router-dom'
import { useSwipeNavigation } from '../lib/swipeNavigation'
import { useBackTarget, BackTargetContext, drawsOwnBack } from '../lib/backNav'
import BackLink from './BackLink'
import PageLoading from './PageLoading'
import { UsersRound, NotebookTabs, UserCog, Grid2x2Check } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { useLiveRefresh } from '../lib/useLiveRefresh'
import { onBadgesChanged } from '../lib/navBadges'
import { countAwaitingAdmin, countNeedingMyReply } from '../lib/swapRequests'
import RotaCat from '../components/RotaCat'
import ProfileAvatar, { StatusPicker } from '../components/ProfileAvatar'
import { CATEGORY_LABELS } from '../lib/categoryLabels'
import LogoutIcon from './icons/LogoutIcon'
import WhatsNewToast from './WhatsNewToast'
import { versionLabel } from '../lib/appVersion'

// ── Nav sets per role ──────────────────────────────────────
// Each role sees a tailored nav — preserving the original
// adminNav / doctorNav pattern and extending it for locum + clerk.

// Order is the same story in every role: where am I (Dashboard), what am I
// working (Roster), what am I asking for (Planners / Open shifts / Swaps),
// who else is there (Staff), then me (Account). Staff sits second-from-last
// because it is a contact list — looked up occasionally, not worked in.
const adminNav = [
  { to: '/',       label: 'Dashboard',   icon: HomeIcon,      end: true },
  { to: '/roster', label: 'Roster',      icon: CalendarIcon },
  { to: '/leave',  label: 'Planners',    icon: NotebookTabs },
  { to: '/swaps',  label: 'Swaps',       icon: SwapIcon },
  { to: '/staff',  label: 'Staff',       icon: UsersRound },
  { to: '/account', label: 'Account',    icon: UserCog },
]

// Every doctor category gets the same read-only Staff list (contact list)
// access as Locums and Clerks — see AuthContext's canViewStaffList.
const doctorNav = [
  { to: '/',       label: 'Dashboard',   icon: HomeIcon,      end: true },
  { to: '/roster', label: 'Roster',      icon: CalendarIcon },
  { to: '/leave',  label: 'Planners',    icon: NotebookTabs },
  { to: '/swaps',  label: 'Swaps',       icon: SwapIcon },
  { to: '/staff',  label: 'Staff',       icon: UsersRound },
  { to: '/account', label: 'Account',    icon: UserCog },
]

// Locums: see roster and open shifts, plus the same read-only Staff list
// access as Clerks and doctors. No leave, no weekend grid (enforced via
// canViewWeekendGrid in those pages).
//
// Swaps is deliberately off this bar: Open shifts is how a locum picks up
// work, and a second "ask someone else" entry beside it was one nav slot
// for the rarer half of that pair. The /swaps route itself is untouched and
// still open to them — this is which doors are signposted, not which exist.
const locumNav = [
  { to: '/',       label: 'Dashboard',   icon: HomeIcon,      end: true },
  { to: '/roster', label: 'Roster',      icon: CalendarIcon },
  { to: '/shifts', label: 'Open shifts', icon: ShiftIcon },
  { to: '/staff',  label: 'Staff',       icon: UsersRound },
  { to: '/account', label: 'Account',    icon: UserCog },
]

// Clerks: read-only. Roster, Staff (contact list), and Planner (Annual /
// Special / Weekends, "all" view only — no personal leave of their own) —
// reuses the same /leave route as everyone else's Planners tab group.
const clerkNav = [
  { to: '/',       label: 'Dashboard',   icon: HomeIcon,      end: true },
  { to: '/roster', label: 'Roster',      icon: CalendarIcon },
  { to: '/leave',  label: 'Planner',     icon: NotebookTabs },
  { to: '/staff',  label: 'Staff',       icon: UsersRound },
  { to: '/account', label: 'Account',    icon: UserCog },
]

// The sidebar shows the signed-in user's own role, where a couple of labels
// read better in longer form than the shared category map's — so it extends
// CATEGORY_LABELS rather than restating it.
const ROLE_CATEGORY_LABEL = {
  ...CATEGORY_LABELS,
  MO:          'EC Medical Officer',
  COSMOPsych:  'COSMO Psych',                // legacy value
  COSMO_Psych: 'OT Intern / COSMO (Psych)',  // legacy value, only used here
}

// Remembers the last non-account page visited, so the Account Settings
// page can offer a "Back to X" link even on a fresh page load.
export const LAST_PATH_KEY = 'rotacat:lastNonAccountPath'

// Profile picture if set, otherwise initials — shown with the doctor's
// identity colour + pattern (matches the Staff list / Account Settings avatar).
// The status badge in the corner is read-only here — is_active is an
// admin-only scheduling-eligibility flag, not something to flip from a
// sidebar badge (see AccountSettingsPage/StaffListPage for the admin-gated
// ways to actually change it).
function UserAvatar({ profile, size = 40, onLeave = false }) {
  if (!profile) return null
  return (
    <div className="relative flex-shrink-0" style={{ width: size, height: size }}>
      <ProfileAvatar profile={profile} size={size} />
      <StatusPicker
        active={profile.is_active !== false}
        onLeave={onLeave}
        size={Math.max(12, Math.round(size * 0.35))}
      />
    </div>
  )
}

// Mobile top-bar avatar — just the photo/initials plus its status badge; the
// header's own "Welcome, X" text already identifies who's logged in, so this
// no longer needs its own tooltip. Read-only status badge, same reasoning as
// UserAvatar above.
function MobileAvatar({ profile, size, onLeave }) {
  if (!profile) return null
  return (
    <div className="relative flex-shrink-0" style={{ width: size, height: size }}>
      <ProfileAvatar profile={profile} size={size} />
      <StatusPicker
        active={profile.is_active !== false}
        onLeave={onLeave}
        size={Math.max(12, Math.round(size * 0.35))}
      />
    </div>
  )
}

export default function AppLayout() {
  const { profile, signOut, isAdmin, isLocum, isClerk, canSubmitLeave } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [staffBadgeCount, setStaffBadgeCount] = useState(0)
  const [pendingLeaveBadgeCount, setPendingLeaveBadgeCount] = useState(0)
  const [swapBadgeCount, setSwapBadgeCount] = useState(0)
  const [myOnLeave, setMyOnLeave] = useState(false)

  // Own on-leave status, for the status badge shown on the sidebar/top-bar
  // avatar — mirrors the same approved-leave lookup used on the Account and
  // Staff list pages.
  useEffect(() => {
    if (!profile?.id) { setMyOnLeave(false); return }
    let cancelled = false
    supabase.rpc('get_current_leave_profile_ids').then(({ data }) => {
      if (!cancelled) setMyOnLeave((data || []).some(r => r.profile_id === profile.id))
    })
    return () => { cancelled = true }
  }, [profile?.id])

  useEffect(() => {
    if (!location.pathname.startsWith('/account')) {
      sessionStorage.setItem(LAST_PATH_KEY, location.pathname)
    }
  }, [location.pathname])

  // The two "needs admin attention" nav badges: Staff (new registrations
  // awaiting approval plus pending account change requests) and Planners
  // (pending leave requests). Read when an admin's layout mounts, then
  // quietly once a minute and on return to the app (useLiveRefresh) — not
  // on every page change — and straight after an admin decides one of
  // those (notifyBadgesChanged, lib/navBadges).
  const badgesLive = useRef(true)
  const profileId = profile?.id
  const loadBadges = useCallback(() => {
    // Swaps: requests waiting on this person's reply, plus, for an admin,
    // those waiting for approval.
    if (profileId && !isLocum && !isClerk) {
      Promise.all([countNeedingMyReply(profileId), isAdmin ? countAwaitingAdmin() : 0])
        .then(([mine, approvals]) => { if (badgesLive.current) setSwapBadgeCount(mine + approvals) })
        .catch(() => {})
    }
    if (!isAdmin) return
    Promise.all([
      supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('is_approved', false).eq('is_rejected', false),
      supabase.from('account_change_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
      supabase.from('leave_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
    ]).then(([pendingRes, requestsRes, leaveRes]) => {
      if (!badgesLive.current) return
      setStaffBadgeCount((pendingRes.count || 0) + (requestsRes.count || 0))
      setPendingLeaveBadgeCount(leaveRes.count || 0)
    }).catch(() => {})
  }, [isAdmin, isLocum, isClerk, profileId])
  useEffect(() => {
    badgesLive.current = true
    if (!isAdmin) { setStaffBadgeCount(0); setPendingLeaveBadgeCount(0) }
    if (!profileId) { setSwapBadgeCount(0); return undefined }
    loadBadges()
    // A bulk approve decides several in a row; one re-read covers them.
    let timer = null
    const off = onBadgesChanged(() => {
      clearTimeout(timer)
      timer = setTimeout(loadBadges, 250)
    })
    return () => { badgesLive.current = false; off(); clearTimeout(timer) }
  }, [isAdmin, profileId, loadBadges])
  useLiveRefresh(loadBadges, { enabled: Boolean(profileId) })

  const navItems = isAdmin  ? adminNav
                 : isLocum  ? locumNav
                 : isClerk  ? clerkNav
                 : doctorNav
  // My Year sits under Dashboard in the desktop sidebar, for anyone who has
  // a year page (doctors, and admins who are doctors). Not on the phone tab
  // bar — five tabs is its limit; the phone Dashboard has a My Year button.
  const withYear = canSubmitLeave
    ? [navItems[0], { to: '/my-year', label: 'My Year', icon: Grid2x2Check }, ...navItems.slice(1)]
    : navItems
  const sidebarItems = withYear
  const swipe = useSwipeNavigation(navItems)
  // Where this page was opened from, for the standard "‹ <page>" back.
  const backTarget = useBackTarget()
  const isDashboard = location.pathname === '/'

  // Subtitle under the name in the sidebar
  const subtitle = isAdmin  ? 'Admin'
                 : isLocum  ? 'Locum'
                 : isClerk  ? 'Clerk'
                 : ROLE_CATEGORY_LABEL[profile?.category] || profile?.category || 'Doctor'

  async function handleSignOut() {
    await signOut()
    navigate('/login')
  }

  return (
    <div className="flex min-h-dvh bg-canvas">
      {/* Sidebar — desktop + tablet. Tablet (md, 768-1023px) collapses to an
          icon-only rail (labels hidden, `lg:inline`/`lg:block` gate them
          back in at >=1024px) per docs/design/layout-spec.md §15 — nothing
          is removed at that width, nav items keep a `title` tooltip and
          stay fully clickable, just narrower. */}
      <aside data-app-chrome className="sticky top-0 hidden h-dvh w-16 flex-col border-r border-accent/50 bg-canvas-raised md:flex lg:w-60">
        <div className="px-3 py-6 lg:px-5">
          <div className="flex items-center justify-center gap-2 lg:justify-start">
            <UserAvatar profile={profile} size={40} onLeave={myOnLeave} />
            <h1 className="hidden font-serif text-2xl font-semibold text-ink lg:block"><RotaCat /></h1>
          </div>
          {profile && (
            <p className="mt-3 hidden text-center text-xs text-ink-muted lg:block">
              {profile.name} {profile.surname} · {subtitle}
            </p>
          )}
          {!profile?.is_approved && (
            <p className="mt-1 hidden text-center text-xs text-flagAmber lg:block">Pending approval</p>
          )}
        </div>

        <nav className="flex-1 space-y-1 px-2 lg:px-3">
          {sidebarItems.map((item) => (
            <NavLink
            state={{ navTab: true }}
              key={item.to}
              to={item.to}
              end={item.end ?? false}
              title={item.label}
              className={({ isActive }) =>
                `flex items-center justify-center gap-3 rounded px-3 py-2.5 text-sm font-medium transition-colors lg:justify-start ${
                  isActive
                    ? 'bg-accent text-on-fill'
                    : 'text-ink-light hover:bg-accent-light hover:text-ink-light active:bg-accent active:text-on-fill'
                }`
              }
            >
              <span className="relative inline-flex">
                <item.icon className="h-[18px] w-[18px]" />
                {item.to === '/staff' && staffBadgeCount > 0 && (
                  <NavBadge count={staffBadgeCount} />
                )}
                {item.to === '/leave' && pendingLeaveBadgeCount > 0 && (
                  <NavBadge count={pendingLeaveBadgeCount} />
                )}
                {item.to === '/swaps' && swapBadgeCount > 0 && (
                  <NavBadge count={swapBadgeCount} />
                )}
              </span>
              <span className="hidden lg:inline">{item.label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="border-t border-accent/25 p-2 lg:p-3">
          <button
            onClick={handleSignOut}
            title="Sign out"
            className="flex w-full items-center justify-center gap-3 rounded px-3 py-2.5 text-sm font-medium text-ink-light transition-colors hover:bg-accent-light hover:text-ink-light active:bg-accent active:text-on-fill lg:justify-start"
          >
            <LogoutIcon className="h-[18px] w-[18px]" />
            <span className="hidden lg:inline">Sign out</span>
          </button>
          {/* Version: the wide sidebar only; everyone has it on Account → About RotaCat. */}
          <p className="mt-1 hidden px-3 text-[11px] text-ink-muted lg:block">{versionLabel()}</p>
        </div>
      </aside>

      {/* Main content */}
      {/* The swipe surface: on a phone, a flat sideways swipe anywhere on
          the page moves to the neighbouring bottom-bar screen (see
          lib/swipeNavigation). overflow-x-clip (not hidden — clip makes no
          scroll container, so the sticky header keeps working) contains the
          few pixels the incoming screen slides in from. */}
      {/* Installed on an iPhone, the page is drawn under the status bar
          (clock, signal, battery), which hid the top of every page. The
          content starts below it (pt = the status bar's height, which is 0
          in a browser and on desktop, so nothing moves there), and a strip
          in the page colour is kept over that band so scrolled content
          never shows through behind the clock. The Dashboard needs no
          strip: its sheen header runs up under the status bar instead. */}
      {!isDashboard && (
        <div aria-hidden="true" className="fixed inset-x-0 top-0 z-[36] h-[var(--status-safe)] bg-canvas md:hidden" />
      )}
      <div ref={swipe.ref} data-app-shell className={`flex min-w-0 flex-1 flex-col overflow-x-clip ${isDashboard ? 'pt-[var(--status-safe)]' : 'pt-[calc(var(--status-safe)+var(--page-top-gap))]'} pb-[calc(54px+var(--tabbar-safe))] md:pb-0`}>
        {/* Top bar — mobile only, and Dashboard-only: every other mobile
            page starts straight into its own content/nav instead, the same
            way a native app only brands its home tab. Sign-out lives on the
            Account page now (see AccountSettingsPage.jsx's own "Sign out"
            row) rather than up here, freeing this down to just the identity
            row Dashboard's "Welcome, X" heading doesn't already say.
            `sticky` (in-flow), not `fixed`: a fixed header is positioned
            against the *layout* viewport, which iOS Safari can desync from
            the *visual* viewport when the on-screen keyboard opens and the
            browser auto-scrolls the focused input into view — the header
            would visually detach/jump as a result. Sticky keeps it anchored
            within the normal scroll flow instead, which tracks the visual
            viewport correctly through that. */}
        {isDashboard && (
          <header className="sheen sheen-pinned sticky top-0 z-10 mt-[calc(var(--status-safe)*-1)] flex items-center justify-between gap-2 px-4 pb-2 pt-[calc(0.5rem+var(--status-safe))] md:hidden">
            {/* Chrome role (docs/app-theme/SPEC.md): sheen, wordmark left,
                avatar with its status dot right, no page title. Same
                height as before. */}
            <span className="font-serif text-xl font-semibold text-on-sheen"><RotaCat onSheen /></span>
            {/* The on-call switch (consultants only) sits to the avatar's left. */}
            <span className="flex items-center gap-2.5">
              <OnCallSwitch />
              <MobileAvatar profile={profile} size={32} onLeave={myOnLeave} />
            </span>
          </header>
        )}

        {/* Content padding follows the spec's 32/24/16px desktop/tablet/
            mobile scale (§15) — md (768-1023px, tablet) sits at 24px,
            lg (>=1024px, desktop) at the original 32px. */}
        {/* Keyed on the swipe count so a screen reached by swiping replays
            the slide-in from the side it came from; a tap on the bar leaves
            the count alone and arrives without one, as it always has. */}
        <main
          data-app-main
          key={swipe.arrival.count}
          className={`min-w-0 flex-1 px-4 pb-6 pt-4 md:px-6 md:pb-8 md:pt-5 lg:px-8 ${
            swipe.arrival.direction ? `swipe-arrive-${swipe.arrival.direction}` : ''
          }`}
        >
          <BackTargetContext.Provider value={backTarget}>
            {!drawsOwnBack(location.pathname) && <BackLink target={backTarget} />}
            {/* Pages load on first visit (App.jsx); the nav stays while one does. */}
            <Suspense fallback={<PageLoading />}>
              <Outlet />
            </Suspense>
          </BackTargetContext.Provider>
        </main>
      </div>

      {/* Bottom nav — mobile, primary navigation only.

          The safe-area inset is padding on the bar rather than an offset:
          the fill still reaches the bottom of the screen (an offset would
          leave a strip of page showing under it) while the items sit above
          the home indicator instead of behind it. Resolves to 0 on a device
          without one, so nothing changes elsewhere. Matches what
          MobileFiltersSheet, ActionSheet and the FAB already do. */}
      {/* Chrome role (docs/app-theme/SPEC.md): sheen with a rounded top
          edge and its lift shadow; labels on-sheen-2, the active tab's
          icon and label in mint inside one flat translucent mint box — a selected
          tab is a state, not a button, so it takes no bevel (a deliberate
          departure from the spec's "mint filled square with the bevel").
          Icons unchanged. */}
      {/* z-[25]: above the roster's pinned date column (z-20), which
          otherwise drew over the bar's left end; below the + button and
          the edit bar. */}
      {/* Exactly 54px of bar (plus --tabbar-safe under it): the edit bar,
          toasts and the + button above it are all positioned against that
          number, and a taller bar sat under the roster's edit bar. */}
      <nav data-app-chrome className="sheen sheen-pinned fixed inset-x-0 bottom-0 z-[25] flex rounded-t-[22px] pb-[var(--tabbar-safe)] shadow-tabbar md:hidden">
        {navItems.map((item) => (
          <NavLink
            state={{ navTab: true }}
            key={item.to}
            to={item.to}
            end={item.end ?? false}
            className={({ isActive }) =>
              `flex h-[54px] min-w-0 flex-1 items-center justify-center text-[11px] leading-tight transition-colors ${
                isActive ? 'font-semibold text-on-sheen-accent' : 'font-medium text-on-sheen-2'
              }`
            }
          >
            {({ isActive }) => (
              // The selected tab: one tinted box around the icon and its
              // label, both in the same mint.
              <span className={`flex flex-col items-center gap-0.5 whitespace-nowrap rounded-xl px-1 py-1 transition-colors ${isActive ? 'bg-on-sheen-accent/20' : ''}`}>
                <span className="relative inline-flex h-6 w-9 items-center justify-center">
                  <item.icon className="h-5 w-5" />
                  {item.to === '/staff' && staffBadgeCount > 0 && (
                    <NavBadge count={staffBadgeCount} />
                  )}
                  {item.to === '/leave' && pendingLeaveBadgeCount > 0 && (
                    <NavBadge count={pendingLeaveBadgeCount} />
                  )}
                  {item.to === '/swaps' && swapBadgeCount > 0 && (
                    <NavBadge count={swapBadgeCount} />
                  )}
                </span>
                <span>{item.label}</span>
              </span>
            )}
          </NavLink>
        ))}
      </nav>
      {/* Once after an update that changed something users would notice. */}
      <WhatsNewToast />
    </div>
  )
}

// Small count badge overlapping the top-right corner of a nav icon —
// slightly smaller/thinner-ringed than a typical notification badge, so it
// reads as "N need attention" rather than competing for the same visual
// weight as the tab's own "you're here" active-state styling.
function NavBadge({ count }) {
  return (
    <span
      className="absolute -right-1.5 -top-1 flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-flagRed px-1 text-[9px] font-semibold leading-none text-on-fill ring-1 ring-canvas-raised"
      aria-label={`${count} pending`}
    >
      {count > 9 ? '9+' : count}
    </span>
  )
}

/* ── Inline icon components ─────────────────────────────── */

function HomeIcon(props) {
  return (
    <svg {...props} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 12l9-9 9 9M5 10v10a1 1 0 001 1h3a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1h3a1 1 0 001-1V10" />
    </svg>
  )
}
function CalendarIcon(props) {
  return (
    <svg {...props} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path strokeLinecap="round" d="M3 10h18M8 3v4M16 3v4" />
    </svg>
  )
}
function SwapIcon(props) {
  return (
    <svg {...props} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M4 7h13l-3-3M20 17H7l3 3" />
    </svg>
  )
}
function ShiftIcon(props) {
  return (
    <svg {...props} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
    </svg>
  )
}
