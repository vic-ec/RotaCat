import { useState } from 'react'
import { CircleHelp } from 'lucide-react'
import Modal from './Modal'
import InfoPopover from './InfoPopover'

// "Create roster" (§1.7-1.8): asks which of the two roster-creation flows
// the admin wants. The app's standard sheet: a choice, then Continue on the
// left and Cancel on the right. What each choice does is behind its (?),
// which sits outside the label so opening it never picks the choice.
const OPTIONS = [
  { value: 'generate', label: 'Generate one for me', hint: 'A complete roster will be created' },
  { value: 'build', label: 'Build my own', hint: 'A blank roster will be created' },
]

export default function CreateRosterModal({ onClose, onGenerate, onBuild }) {
  const [choice, setChoice] = useState('generate')
  return (
    <Modal
      title="Create roster"
      onClose={onClose}
      maxWidthClassName="md:max-w-[420px]"
      footer={
        <>
          <button type="button" onClick={choice === 'generate' ? onGenerate : onBuild} className="btn-primary btn-sheet">Continue</button>
          <button type="button" onClick={onClose} className="btn-secondary btn-sheet">Cancel</button>
        </>
      }
    >
      <fieldset>
        <legend className="label-text">Which roster do you want to create?</legend>
        {OPTIONS.map(o => (
          <div key={o.value} className="flex items-center">
            <label className="flex min-h-[44px] min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-sm font-medium text-ink md:min-h-[36px]">
              <input
                type="radio"
                name="create-roster"
                value={o.value}
                checked={choice === o.value}
                onChange={() => setChoice(o.value)}
                className="h-4 w-4 flex-shrink-0 accent-[rgb(var(--color-accent))]"
              />
              {o.label}
            </label>
            <InfoPopover icon={<CircleHelp className="h-4 w-4" aria-hidden="true" />} title={o.label} label={`About ${o.label}`} hover>
              <p className="text-sm text-ink">{o.hint}</p>
            </InfoPopover>
          </div>
        ))}
      </fieldset>
    </Modal>
  )
}
