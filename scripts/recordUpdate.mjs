// Adds a merged pull request to the "RotaCat Updates" list.
//
// Run by .github/workflows/record-update.yml when a pull request labelled
// "user-facing" is merged into main. The list lives on the repository's
// `updates` branch, never on main, so nothing but pull requests writes to
// main. Two files, the same rows:
//   ROTACAT_UPDATES.md — the table people read on GitHub;
//   updates.json       — what the app's "What's new" toast reads
//                        (src/lib/whatsNew.js).
// The pull request's title is the one-line summary.
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const SAST = 'Africa/Johannesburg'

/** Title without the trailing "(#526)" GitHub adds, on one line. */
export function summaryFromTitle(title) {
  return String(title || '').replace(/\s+/g, ' ').replace(/\s*\(#\d+\)\s*$/, '').trim()
}

/** The list with this pull request in it once, newest merge first. */
export function addUpdate(entries, { number, title, mergedAt }) {
  const entry = { number, version: `v1.${number}`, mergedAt, summary: summaryFromTitle(title) }
  return [...(entries || []).filter(e => e.number !== number), entry]
    .sort((a, b) => (a.mergedAt < b.mergedAt ? 1 : -1))
}

function cell(text) {
  return String(text).replace(/\|/g, '\\|').replace(/[<>]/g, c => (c === '<' ? '&lt;' : '&gt;'))
}

export function renderMarkdown(entries) {
  const rows = entries.map(e => {
    const d = new Date(e.mergedAt)
    const date = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: SAST })
    const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: SAST })
    return `| ${e.version} | ${date} | ${time} | ${cell(e.summary)} |`
  })
  return [
    '# RotaCat Updates',
    '',
    'Changes to RotaCat that users will notice, newest first. Added automatically when a change goes live. Times are South African time.',
    '',
    '| Version | Date | Time | Summary |',
    '|---|---|---|---|',
    ...rows,
    '',
  ].join('\n')
}

function main() {
  const dir = process.argv[2] || '.'
  const number = Number(process.env.PR_NUMBER)
  const mergedAt = process.env.PR_MERGED_AT
  if (!number || !mergedAt) throw new Error('PR_NUMBER and PR_MERGED_AT are required')
  const file = join(dir, 'updates.json')
  const before = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : []
  const entries = addUpdate(before, { number, title: process.env.PR_TITLE, mergedAt })
  writeFileSync(file, JSON.stringify(entries, null, 2) + '\n')
  writeFileSync(join(dir, 'ROTACAT_UPDATES.md'), renderMarkdown(entries))
  // This branch holds a list, not the app: tell Vercel not to try to deploy it.
  writeFileSync(join(dir, 'vercel.json'), JSON.stringify({ git: { deploymentEnabled: false } }, null, 2) + '\n')
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main()
