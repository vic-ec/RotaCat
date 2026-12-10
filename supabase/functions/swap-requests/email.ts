// The one email every swap event sends: a heading, a sentence or two, and a
// button to the request. Layout, palette, dark mode and the SMTP transport
// live in ../_shared/email.ts. The wording comes from actions.js (the same
// title and body as the in-app notification), so the two never differ.

import { renderEmail, escapeHtml, adminLink, sendEmail, panelLabel, panelValue, ADMIN_EMAIL } from '../_shared/email.ts'

export type SwapEmailInput = {
  to: string
  firstName: string
  /** Also the subject, e.g. "Swap request: Sat 19 Dec 08:00–20:00". */
  title: string
  body: string
  /** Label and value pairs for the inset panel, e.g. ["You would give", "Wed 13 Jan 2027 07:30–17:00"]. */
  detail?: [string, string][] | null
  appUrl: string | null
  requestId: string
}

export function swapLink(appUrl: string | null, requestId: string): string | null {
  if (!appUrl) return null
  return `${appUrl.replace(/\/+$/, '')}/swaps?request=${encodeURIComponent(requestId)}`
}

export function buildSwapHtml({ firstName, title, body, detail, appUrl, requestId }: Omit<SwapEmailInput, 'to'>): string {
  const link = swapLink(appUrl, requestId)
  return renderEmail({
    preheader: escapeHtml(body),
    heading: escapeHtml(title),
    greeting: `Hi ${escapeHtml(firstName)},`,
    intro: escapeHtml(body),
    panel: detail?.length
      ? detail.map(([label, value], i) => panelLabel(escapeHtml(label)) + panelValue(escapeHtml(value), { last: i === detail.length - 1, prose: true })).join('')
      : undefined,
    button: link ? { label: 'Open in RotaCat', href: escapeHtml(link) } : undefined,
    footnote: `If anything looks wrong, please ${adminLink()}.`,
  })
}

export function buildSwapText({ firstName, body, detail, appUrl, requestId }: Omit<SwapEmailInput, 'to'>): string {
  const link = swapLink(appUrl, requestId)
  return [
    `Hi ${firstName},`,
    '',
    body,
    '',
    ...(detail?.length ? [...detail.map(([label, value]) => `${label}: ${value}`), ''] : []),
    link ? `Open in RotaCat: ${link}` : '',
    '',
    `If anything looks wrong, please contact your administrator at ${ADMIN_EMAIL}.`,
    '',
    `RotaCat — vic-ec © ${new Date().getFullYear()}`,
  ].join('\n')
}

export async function sendSwapEmail(input: SwapEmailInput): Promise<void> {
  await sendEmail({ to: input.to, subject: input.title, text: buildSwapText(input), html: buildSwapHtml(input) })
}
