// The app's version, worked out when it is built — nobody types it in.
//
// Every change reaches main as a merged pull request, and GitHub puts that
// request's number in the commit title ("… (#526)"). The number is the
// version: #526 is v1.526. Vercel hands the build the commit title
// (VERCEL_GIT_COMMIT_MESSAGE); a local build reads it from git. A preview
// build (a branch, not main) or a commit with no number is labelled as
// such rather than given a version it does not have.
import { execSync } from 'node:child_process'

export function pullNumberFromTitle(message) {
  const title = String(message || '').split('\n')[0]
  const m = title.match(/\(#(\d+)\)\s*$/) || title.match(/^Merge pull request #(\d+)\b/)
  return m ? Number(m[1]) : null
}

function git(command) {
  try { return execSync(command, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() } catch { return '' }
}

export function resolveAppVersion(env = process.env, now = new Date()) {
  const sha = (env.VERCEL_GIT_COMMIT_SHA || git('git rev-parse HEAD')).slice(0, 7)
  const number = pullNumberFromTitle(env.VERCEL_GIT_COMMIT_MESSAGE || git('git log -1 --pretty=%s'))
  const preview = env.VERCEL_ENV === 'preview'
  const label = preview ? `preview ${sha}` : number ? `v1.${number}` : sha ? `dev ${sha}` : 'dev'
  return { label, number: preview ? null : number, sha, builtAt: now.toISOString() }
}
