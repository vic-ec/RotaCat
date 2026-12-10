import Modal from '../Modal'
import { RULE_NEXT } from '../../lib/swapRequests'

// The popup behind every alert: each rule in one sentence, what this
// particular swap would do to it, and what happens next.
// `alerts` come from ruleAlerts(); `context` picks the last line.
export default function SwapRuleExplainer({ alerts, context = 'ask', onClose }) {
  const one = alerts.length === 1
  return (
    <Modal
      title={one ? alerts[0].title : 'Needs admin approval'}
      onClose={onClose}
      maxWidthClassName="md:max-w-[440px]"
      footer={<button type="button" className="btn-secondary w-full justify-center" onClick={onClose}>Got it</button>}
    >
      <div className="space-y-3" data-testid="rule-explainer">
        <p className="text-xs font-semibold text-flagAmber">{context === 'admin' ? 'Why this needs your approval' : 'Why this needs admin approval'}</p>
        {alerts.map(a => (
          <div key={a.code} className={one ? 'space-y-3' : 'space-y-2 rounded-lg border border-slate-line p-3'}>
            {!one && <p className="text-sm font-semibold text-ink">{a.title}</p>}
            <div>
              <p className="label-text">The rule</p>
              <p className="text-sm text-ink">{a.rule}</p>
            </div>
            {a.effects.length > 0 && (
              <div>
                <p className="label-text">What this swap would do</p>
                {a.effects.map(e => <p key={e} className="text-sm text-ink">{e}</p>)}
              </div>
            )}
          </div>
        ))}
        <p className="rounded-lg bg-canvas-cool px-3 py-2 text-sm text-ink">{RULE_NEXT[context] || RULE_NEXT.ask}</p>
      </div>
    </Modal>
  )
}
