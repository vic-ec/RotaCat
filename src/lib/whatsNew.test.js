import { describe, it, expect } from 'vitest'
import { unseenUpdates } from './whatsNew'
import { versionLabel } from './appVersion'
import { pullNumberFromTitle, resolveAppVersion } from '../../scripts/appVersion.mjs'
import { addUpdate, renderMarkdown, summaryFromTitle } from '../../scripts/recordUpdate.mjs'

const entries = [
  { number: 3, mergedAt: '2026-12-03T08:00:00Z', summary: 'Three' },
  { number: 5, mergedAt: '2026-12-02T08:00:00Z', summary: 'Five, merged before three' },
  { number: 1, mergedAt: '2026-12-01T08:00:00Z', summary: 'One' },
]

describe('unseenUpdates', () => {
  it('lists what was merged since this device last looked, newest first', () => {
    const got = unseenUpdates(entries, '2026-12-01T12:00:00Z', '2026-12-03T08:05:00Z')
    expect(got.map(e => e.number)).toEqual([3, 5])
  })
  it('leaves out changes this build does not contain yet', () => {
    const got = unseenUpdates(entries, '2026-12-01T12:00:00Z', '2026-12-02T08:05:00Z')
    expect(got.map(e => e.number)).toEqual([5])
  })
  it('is empty on a first run or a bad list', () => {
    expect(unseenUpdates(entries, null, '2026-12-03T08:05:00Z')).toEqual([])
    expect(unseenUpdates({ message: 'Not Found' }, '2026-12-01T00:00:00Z', '2026-12-03T00:00:00Z')).toEqual([])
  })
})

describe('app version', () => {
  it('reads the pull request number from the commit title', () => {
    expect(pullNumberFromTitle('Tidy run cards on phones (#524)\n\nbody (#1)')).toBe(524)
    expect(pullNumberFromTitle('Merge pull request #77 from x/y')).toBe(77)
    expect(pullNumberFromTitle('Fix #12 properly')).toBe(null)
  })
  it('names a production build after its pull request', () => {
    const v = resolveAppVersion(
      { VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_SHA: 'abcdef1234', VERCEL_GIT_COMMIT_MESSAGE: 'Something (#526)' },
      new Date('2026-12-06T10:00:00Z'),
    )
    expect(v).toEqual({ label: 'v1.526', number: 526, sha: 'abcdef1', builtAt: '2026-12-06T10:00:00.000Z' })
    expect(versionLabel(v)).toBe('v1.526 · 6 Dec 2026')
  })
  it('does not give a preview build a version', () => {
    const v = resolveAppVersion({ VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_SHA: 'abcdef1234', VERCEL_GIT_COMMIT_MESSAGE: 'Something (#526)' })
    expect(v.label).toBe('preview abcdef1')
    expect(v.number).toBe(null)
  })
})

describe('recording an update', () => {
  it('adds the pull request once, newest first, with the title as the summary', () => {
    let list = addUpdate([], { number: 1, title: 'First thing (#1)', mergedAt: '2026-12-01T08:00:00Z' })
    list = addUpdate(list, { number: 2, title: 'Second | thing', mergedAt: '2026-12-02T21:30:00Z' })
    list = addUpdate(list, { number: 2, title: 'Second | thing', mergedAt: '2026-12-02T21:30:00Z' })
    expect(list.map(e => e.version)).toEqual(['v1.2', 'v1.1'])
    expect(summaryFromTitle('  Spaced\nout (#9) ')).toBe('Spaced out')
    const md = renderMarkdown(list)
    expect(md).toContain('| v1.2 | 2 Dec 2026 | 23:30 | Second \\| thing |')
    expect(md).toContain('| v1.1 | 1 Dec 2026 | 10:00 | First thing |')
  })
})
