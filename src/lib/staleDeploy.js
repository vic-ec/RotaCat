// Keeps a browser that is still running the previous deploy from showing
// broken pieces of it. Each deploy renames the app's files (images, page
// code); the server answers a request for an old name with the app's
// start page, so an old copy kept by the offline cache asks for files
// that are no longer there — a blank login mascot, or a page that can't
// load. Two guards, the second one here:
//
// - lib/appUpdate.js: a new version downloaded in the background takes
//   over at a moment when nothing can be lost, and the old files stay
//   available until it does.
// - reloadOnMissingChunk: if a page's code fails to download (Vite's
//   `vite:preloadError`), reload once to pick up the current deploy.
//   Not twice in a row, so a real outage shows its error rather than
//   looping.
const RELOAD_KEY = 'rotacat:chunkReloadAt'
const RELOAD_GAP_MS = 10000

export function reloadOnMissingChunk(win = window) {
  win.addEventListener('vite:preloadError', event => {
    let last = 0
    try { last = Number(win.sessionStorage.getItem(RELOAD_KEY)) || 0 } catch { /* storage blocked */ }
    if (Date.now() - last < RELOAD_GAP_MS) return
    try { win.sessionStorage.setItem(RELOAD_KEY, String(Date.now())) } catch { /* storage blocked */ }
    event.preventDefault()
    win.location.reload()
  })
}
