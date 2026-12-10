# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

RotaCat is a shift scheduling PWA for the VHW Emergency Centre medical team, replacing a manual PDF-based rostering process. This repo currently contains only the **frontend**; the Python scheduling backend lives in a separate service (see Architecture below).

This repository is proprietary (see `LICENSE`) despite being public on GitHub — it is not open-source. Never replace `LICENSE` with an open-source license, remove the copyright notice, or add contribution/redistribution language implying otherwise, unless vic-ec explicitly asks for it.

## Commands

```bash
npm install          # install dependencies
npm run dev           # start Vite dev server at http://localhost:5173
npm run build          # production build
npm run preview         # preview the production build locally
npm run lint           # eslint . --ext js,jsx --report-unused-disable-directives --max-warnings 0
```

Tests are Vitest (`npm run test`); component tests mock `src/lib/supabase`.

Local setup requires `.env.local` (copy from `.env.example`) with `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, and `VITE_SCHEDULER_URL`. The Supabase client (`src/lib/supabase.js`) throws at import time if the Supabase vars are missing, so the app won't boot without them.

## Architecture

**Stack split across three services:**
- Frontend: React + Vite + Tailwind, this repo, deployed on Vercel
- Scheduling engine: Python FastAPI + OR-Tools, deployed on Render (separate repo/service — not in this codebase; called only via `VITE_SCHEDULER_URL`)
- Supabase: Postgres database, auth, and RLS policies — the source of truth for all data. The frontend talks to Supabase directly via `@supabase/supabase-js` for all reads/writes except roster generation.

**Two backend touchpoints from the frontend:**
1. `src/lib/supabase.js` — direct Postgres access (staff, rosters, leave, entries) via the Supabase JS client, gated by RLS policies configured in the Supabase project itself (not visible in this repo).
2. Roster generation — a background job, not a web request. `src/lib/rosterGeneration.js` calls the `roster-generation` Edge Function (`supabase/functions/roster-generation`), which inserts a `roster_generation_jobs` row and starts the `generate-roster` GitHub Actions workflow in the RotaCatScheduler repo. The runner writes progress and the outcome back to the row; the Generate page polls it (admins read it via RLS, only the service role writes it). `src/lib/schedulerApi.js` still holds the old direct call to the Render FastAPI service (`POST /generate-roster`), kept as an unused fallback while the GitHub path is piloted — don't add new callers.

**Auth flow** (`src/context/AuthContext.jsx` + `src/components/ProtectedRoute.jsx`):
- Supabase auth session drives a `profiles` table lookup (role, `is_approved`, name/surname/category) — the profile row, not the auth user, is what the rest of the app reads from `useAuth()`.
- New signups aren't usable until an admin sets `is_approved = true` on their profile; unapproved users are routed to `/pending` regardless of what URL they hit (see the `PendingRoute` wrapper in `App.jsx`).
- `isAdmin` is derived from `profile.is_admin === true` (roles are `doctor`/`locum`/`clerk`; admin is a flag, checked in the database by `is_admin()`) and drives both route guarding (`ProtectedRoute adminOnly`) and which nav items render in `AppLayout` (`adminNav` vs `doctorNav`).

**Routing** (`src/App.jsx`): all authenticated routes nest under one `ProtectedRoute` + `AppLayout` shell. Unbuilt phases are wired up front with `PlaceholderPage` rather than left unrouted — follow that pattern when stubbing a future phase instead of omitting the route.

**Roster domain model** (see `src/pages/RosterGridPage.jsx` for the fullest picture): `roster_months` (one row per year+month, status `draft`/`published`/`archived`) has many `roster_entries` (date + position + profile_id + shift_type_id). Shift codes are day-type-dependent — weekday, weekend, and public-holiday days each have a different shift set (`WD_*`, `WE_*`, `PHW_*`, `PH_*`), looked up per-date against `public_holidays`. `staff_reference`/`profiles` carry scheduling constraints per doctor (`contract_type`, `min_hours`/`max_hours`, `weekend_day_saturday_only`, `no_weekend_nights`) that the OR-Tools backend consumes — the frontend mostly displays/edits these, it doesn't enforce them.

**My year** (`/my-year`, `/my-year/:profileId` for admins; `src/pages/MyYearPage.jsx`): one person's leave, shifts, public holidays, days in lieu and attendance for a year, all read from existing tables. Every figure is calculated in the pure module `src/lib/myYear.js` (components only format); `src/lib/myYearData.js` does the reads. Days in lieu are calculated (1 per public holiday shift worked on a published or archived roster, minus approved `time_off_in_lieu`) — Hours Summary reads the same helper; `ph_lieu_ledger` is unused. Not a nav item: reached from My leave, Account, All Leave and the Staff list.

**Capturing leave over rostered shifts** (`src/lib/leaveCover.js`, `src/components/LeaveCoverStep.jsx`): every admin "Capture leave" goes through `LeaveRequestForm`. When the dates touch a shift the doctor holds (draft or published roster), its button becomes "Next: cover" and a second panel asks what happens to each shift: the roster's Mark absent choices, carried out by the same `resolveVacancy()`, plus "Decide later" (the default), which leaves the roster alone and the shift under the Dashboard's Needs attention. Nothing is saved until the second panel's Capture leave; the leave is filed first, then each shift.

**Consultant on call** (`src/lib/onCall.js`, `src/components/OnCallSwitch.jsx`): who holds the call right now is answered by the database function `on_call_now()` — the roster's consultant from 07:30 South African time, changing only when the rostered name changes, or whoever it was last handed to (`on_call_handovers`, written only by `hand_over_call()`). Consultants (`profiles.category = 'Consultant'`, not the admin flag) see the switch on the Dashboard and Account pages; the Dashboard's shift cards and On shift panel show the current holder for the current call day. The roster grid still shows the rostered name.

**Versions and updates**: the version is never typed in. `scripts/appVersion.mjs` reads the merged pull request's number from the commit title at build time (#526 is `v1.526`; previews and local builds are labelled as such) and `vite.config.js` bakes it in as `__APP_VERSION__` (read via `src/lib/appVersion.js`) and publishes `/version.json`. It shows on Account → About RotaCat, the sign-in footer and the wide sidebar as version then build date, day.month.year (`v1.534.7.12.26`, `versionLabel()`). `src/lib/appUpdate.js` downloads a new build in the background and switches to it only at a safe moment (app just opened, a move to another page, or in the background with nothing typed) — the PWA is `registerType: 'prompt'` for that reason, don't put `autoUpdate` back. The "RotaCat Updates" list lives on the `updates` branch (`ROTACAT_UPDATES.md`, `updates.json`), written by `.github/workflows/record-update.yml` when a pull request labelled `user-facing` is merged; the What's new toast (`src/components/WhatsNewToast.jsx`) reads the same file. **When opening a pull request: give it the `user-facing` label if users will notice the change, and write its title as the one-line summary a doctor would understand — the title is what the list and the toast show.** Leave the label off behind-the-scenes work. The scheduler's version is shown on the generation report and in a failed run's technical details when the runner reports `summary.scheduler_version`.

**Staff swaps** (`/swaps`, `src/pages/SwapsPage.jsx`, `src/components/swaps/`; and on the roster, `src/pages/rosterGrid/useRosterSwapMode.js` and `SwapModeParts.jsx`): a doctor asks one or more colleagues to swap a shift or cover it, the first to accept gets it, and the roster changes at once unless a rule sends it to an administrator. The rules are one pure file, `supabase/functions/_shared/swapRules.js` (`checkSwap` returns `blocked` / `admin` / `clean`), run by the browser for display through `src/lib/swapRules.js` and by the `swap-requests` Edge Function at accept and at admin approve — the server's answer is the one that counts; never write the rules a second time. Rule values come from the `constraints` table. Doctors cannot write `swap_requests`, `swap_request_targets` or `roster_entries`: every state change goes through the function (`actions.js`), and the roster change itself is the database function `swap_apply` (one transaction, the same `roster_entry_changes` rows as the admin Edit-mode swap, so History and Undo work). A trigger on `roster_entries` cancels an open request when its shift is edited; one on `roster_entry_changes` closes the request when an admin undoes its batch. The page reads requests straight from the tables (RLS limits what each person sees) through `src/lib/swapRequests.js`, whose pure helpers do the sorting and wording; who could take a shift (`candidates`) and the live check (`review`) come from the function. Doctors get sections (Needs your reply, My requests, History), admins get tabs (For approval, In progress, All swaps) and a desktop-only sidebar item. On a published roster a rostered doctor's tap on their own upcoming shift offers "Request swap" (or "View swap request"), which puts the roster into swap mode: Rows view only, never together with Edit mode, chips lit, marked or dimmed from the server's `candidates` answer, a side panel on desktop and a bar plus the request sheet on a phone. A shift that changed hands shows a small arrows marker, read through the database function `swapped_entries` (anyone who can see the roster; never printed). Cover-only requests are no longer offered (the server refuses new ones; older ones still show): cover is arranged with an administrator, who edits the roster. Every alert on a request opens an explainer (`SwapRuleExplainer`: the rule from `RULE_INFO` in `src/lib/swapRequests.js`, what this swap would do from the server's finding, what happens next); administrators see the same written out. People are named in full with a short category (`nameAndCategory`), without avatars. Never tell a doctor why a colleague is unavailable (leave is private).

**Notifications**: rows are written to `notifications` (leave approve/reject/capture/cancel, account rejected) but nothing displays or emails them yet; the planned bell, events and email are in `docs/notifications/BUILD_PLAN.md`.

**Styling**: Tailwind with a custom design-token palette in `tailwind.config.js` — use the semantic tokens (`ink`, `canvas`, `accent`, `rose`, `flagRed`/`flagAmber`/`flagBlue`/`success`) rather than raw Tailwind colors. The `flag*`/`success` colors are reserved strictly for roster-state semantics (draft/published/conflict indicators) — don't reach for them as general-purpose UI colors. Shared component classes (`.btn-primary`, `.btn-secondary`, `.card`, `.input-field`, `.label-text`) are defined once in `src/styles/index.css` under `@layer components`; prefer reusing them over ad hoc utility strings for buttons/cards/inputs. There's also an unused/exploratory dark theme (`night`, `graphite` tokens) kept as its own namespace, not yet wired into any page.

**PWA**: configured in `vite.config.js`. Supabase REST responses are cached with a `NetworkFirst` strategy (24h expiry) so doctors can view shifts on poor hospital wifi — keep this in mind if changing Supabase query shapes, as stale cached shapes need to stay compatible for offline use.
