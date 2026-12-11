import Modal from '../Modal'
import { RULE_NEXT } from '../../lib/swapRequests'

// The popup behind every alert: one sentence a rule on why it appeared,
// and one on what happens next. `alerts` come from ruleAlerts().
export default function SwapRuleExplainer({ alerts, context = 'ask', onClose }) {
  const one = alerts.length === 1
  const next = RULE_NEXT[context]
  return (
    <Modal
      title={one ? alerts[0].title : `${alerts.length} rules affected`}
      onClose={onClose}
      maxWidthClassName="md:max-w-[440px]"
      footer={<button type="button" className="btn-secondary w-full justify-center" onClick={onClose}>Got it</button>}
    >
      <div className="space-y-3" data-testid="rule-explainer">
        {alerts.map(a => (
          <div key={a.code}>
            {!one && <p className="text-sm font-semibold text-ink">{a.title}</p>}
            {a.lines.map(l => <p key={l} className="text-sm text-ink">{l}</p>)}
          </div>
        ))}
        {next && <p className="rounded-lg bg-canvas-cool px-3 py-2 text-sm text-ink">{next}</p>}
      </div>
    </Modal>
  )
}
