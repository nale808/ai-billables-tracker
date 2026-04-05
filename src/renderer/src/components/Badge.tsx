import React from 'react'
import { cn } from '../lib/utils'

type Status = 'draft' | 'approved' | 'exported' | 'dismissed'

const styles: Record<Status, string> = {
  draft:     'bg-gray-100 text-gray-500 border border-gray-200',
  approved:  'bg-sage-100 text-sage-700 border border-sage-200',
  exported:  'bg-sage-50 text-sage-600 border border-sage-200',
  dismissed: 'bg-gray-50 text-gray-400 line-through border border-gray-100'
}

export function StatusBadge({ status }: { status: Status }) {
  return (
    <span className={cn('inline-flex items-center px-1.5 py-0.5 rounded text-xs font-medium', styles[status])}>
      {status.charAt(0).toUpperCase() + status.slice(1)}
    </span>
  )
}

export function ConfidenceBadge({ confidence }: { confidence: number }) {
  if (confidence >= 0.8) return null   // high confidence — show nothing
  return (
    <span title={`Classification confidence: ${Math.round(confidence * 100)}%`}
      className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-amber-100 text-amber-600 text-[10px] font-bold cursor-help">
      ?
    </span>
  )
}
