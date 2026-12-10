import { useState } from 'react'
import { Check, Info } from 'lucide-react'
import Tag from '../Tag'
import SwapRuleExplainer from './SwapRuleExplainer'
import { ruleAlerts } from '../../lib/swapRequests'

// "No rules affected", or one alert per rule. Each alert is a button that
// opens its explainer: why it appeared and what happens next.
// `context`: 'ask' | 'reply' | 'waiting' | 'admin'. `who`: { viewerId,
// people, admin }, for the wording (see ruleAlerts).
export default function SwapRuleTags({ findings, kind, context = 'waiting', who = {} }) {
  const [open, setOpen] = useState(null)
  const alerts = ruleAlerts(findings, kind, who)
  if (alerts.length === 0) {
    return <Tag variant="status" tone="success" className="gap-1"><Check className="h-3.5 w-3.5" aria-hidden="true" />No rules affected</Tag>
  }
  return (
    <span className="flex flex-wrap gap-1.5" onClick={e => e.stopPropagation()}>
      {alerts.map(a => (
        <button key={a.code} type="button" onClick={() => setOpen(a)} aria-haspopup="dialog" className="rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
          <Tag variant="status" tone="warning" className="min-h-[28px] cursor-pointer gap-1">{a.title}<Info className="h-3.5 w-3.5" aria-hidden="true" /></Tag>
        </button>
      ))}
      {open && <SwapRuleExplainer alerts={[open]} context={context} onClose={() => setOpen(null)} />}
    </span>
  )
}

// The same alerts collapsed to one info button, for a tight list row.
export function SwapRuleIcon({ findings, kind, context = 'ask', label = 'Needs admin approval: see why', who = {} }) {
  const [open, setOpen] = useState(false)
  const alerts = ruleAlerts(findings, kind, who)
  const shown = alerts.length ? alerts : ruleAlerts([{ code: 'other', tier: 'admin' }])
  return (
    <>
      <button
        type="button" aria-label={label} title="Needs admin approval" aria-haspopup="dialog"
        onClick={e => { e.preventDefault(); e.stopPropagation(); setOpen(true) }}
        className="flex h-11 w-11 flex-shrink-0 items-center justify-center md:h-9 md:w-9"
      >
        <span aria-hidden="true" className="flex h-6 w-6 items-center justify-center rounded-full bg-flagAmber-bg text-flagAmber"><Info className="h-3.5 w-3.5" /></span>
      </button>
      {open && <SwapRuleExplainer alerts={shown} context={context} onClose={() => setOpen(false)} />}
    </>
  )
}
