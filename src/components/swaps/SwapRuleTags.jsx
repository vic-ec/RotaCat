import { Check, TriangleAlert } from 'lucide-react'
import Tag from '../Tag'
import { findingTags } from '../../lib/swapRequests'

// "No rules broken", or one warning tag per rule finding.
export default function SwapRuleTags({ findings, kind }) {
  const labels = findingTags(findings)
  if (kind === 'cover' && !labels.includes('Cover only')) labels.unshift('Cover only')
  if (labels.length === 0) {
    return <Tag variant="status" tone="success" className="gap-1"><Check className="h-3.5 w-3.5" aria-hidden="true" />No rules broken</Tag>
  }
  return (
    <span className="flex flex-wrap gap-1">
      {labels.map(l => (
        <Tag key={l} variant="status" tone="warning" className="gap-1"><TriangleAlert className="h-3.5 w-3.5" aria-hidden="true" />{l}</Tag>
      ))}
    </span>
  )
}
