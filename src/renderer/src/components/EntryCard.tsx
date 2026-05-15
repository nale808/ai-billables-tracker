import React, { useState, useRef, useEffect } from 'react'
import { MoreHorizontal, Trash2, Check, RefreshCw, ChevronDown, Loader } from 'lucide-react'
import type { TimeEntry, Matter } from '../../../shared/types'
import { useStore } from '../store'
import { cn, formatHours, ipc } from '../lib/utils'
import { StatusBadge, ConfidenceBadge } from './Badge'

interface EntryCardProps {
  entry: TimeEntry
  matters: Matter[]
  isSelected: boolean
  onToggleSelect: () => void
  isActiveLive?: boolean
  currentWindowLabel?: string
}

export function EntryCard({ entry, matters, isSelected, onToggleSelect, isActiveLive = false, currentWindowLabel }: EntryCardProps) {
  const { updateEntry, deleteEntries, approveEntries } = useStore()

  const [editingDesc, setEditingDesc] = useState(false)
  const [editingHours, setEditingHours] = useState(false)
  const [descValue, setDescValue] = useState(entry.description)
  const [hoursValue, setHoursValue] = useState(String(entry.hours))
  const [showMatterPicker, setShowMatterPicker] = useState(false)
  const [showMenu, setShowMenu] = useState(false)
  const [matterSearch, setMatterSearch] = useState('')
  const [isRegenerating, setIsRegenerating] = useState(false)

  const descRef = useRef<HTMLTextAreaElement>(null)
  const hoursRef = useRef<HTMLInputElement>(null)
  const matterPickerRef = useRef<HTMLDivElement>(null)

  // Sync from store when entry updates externally
  useEffect(() => { setDescValue(entry.description) }, [entry.description])
  useEffect(() => { setHoursValue(String(entry.hours)) }, [entry.hours])

  // Auto-focus
  useEffect(() => { if (editingDesc) descRef.current?.focus() }, [editingDesc])
  useEffect(() => { if (editingHours) { hoursRef.current?.focus(); hoursRef.current?.select() } }, [editingHours])

  // Close matter picker on outside click
  useEffect(() => {
    if (!showMatterPicker) return
    const handler = (e: MouseEvent) => {
      if (!matterPickerRef.current?.contains(e.target as Node)) setShowMatterPicker(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [showMatterPicker])

  function saveDesc() {
    setEditingDesc(false)
    if (descValue.trim() && descValue !== entry.description) {
      updateEntry(entry.id, { description: descValue.trim() })
    } else {
      setDescValue(entry.description)
    }
  }

  function saveHours() {
    setEditingHours(false)
    const parsed = parseFloat(hoursValue)
    if (!isNaN(parsed) && parsed > 0 && parsed !== entry.hours) {
      updateEntry(entry.id, { hours: Math.round(parsed * 10) / 10 })
    } else {
      setHoursValue(String(entry.hours))
    }
  }

  async function handleRegenerate() {
    setIsRegenerating(true)
    setShowMenu(false)
    try {
      const result = await ipc<{ description: string | null }>('entries:generate-description', { entryId: entry.id })
      if (result.description) {
        await updateEntry(entry.id, { description: result.description })
      }
    } catch (e) {
      console.error('Regenerate failed:', e)
    } finally {
      setIsRegenerating(false)
    }
  }

  function assignMatter(matterId: string | null) {
    setShowMatterPicker(false)
    setMatterSearch('')
    updateEntry(entry.id, { matterId })
  }

  const filteredMatters = matters.filter(m =>
    m.status === 'active' &&
    (matterSearch === '' ||
      m.name.toLowerCase().includes(matterSearch.toLowerCase()) ||
      (m.clientName ?? '').toLowerCase().includes(matterSearch.toLowerCase()))
  )

  const confidence = (entry as TimeEntry & { classificationConfidence?: number }).classificationConfidence ?? 1

  return (
    <div className={cn(
      'group relative flex items-start gap-3 px-4 py-3.5 border rounded-card bg-white transition-shadow',
      isActiveLive
        ? 'border-sage-400 border-l-4 bg-sage-50/60 shadow-card'
        : isSelected
          ? 'border-sage-300 shadow-card bg-sage-50'
          : 'border-gray-200 shadow-card hover:shadow-card-hover',
      entry.status === 'approved' && !isSelected && !isActiveLive && 'bg-sage-50/50',
    )}>
      {/* Checkbox */}
      <div className="pt-0.5 shrink-0">
        <input
          type="checkbox"
          checked={isSelected}
          onChange={onToggleSelect}
          className="w-3.5 h-3.5 rounded border-gray-300 accent-sage-500 cursor-pointer"
        />
      </div>

      {/* Main content */}
      <div className="flex-1 min-w-0">
        {/* Active window strip — shown only on the currently recording entry */}
        {isActiveLive && (
          <div className="flex items-center gap-2 mb-2 px-2.5 py-1.5 -mx-2.5 rounded bg-sage-100 border border-sage-200">
            <span className="relative flex h-2 w-2 shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-sage-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-sage-500" />
            </span>
            <span className="text-[11px] font-semibold text-sage-700 tracking-wide">Recording</span>
            {currentWindowLabel && (
              <span className="text-[11px] text-sage-600 truncate" title={currentWindowLabel}>
                — {currentWindowLabel}
              </span>
            )}
          </div>
        )}

        {/* Top row: matter chip + confidence + hours + status */}
        <div className="flex items-center gap-2 mb-1.5 flex-wrap">
          {/* Matter picker */}
          <div className="relative" ref={matterPickerRef}>
            <button
              onClick={() => setShowMatterPicker(v => !v)}
              className={cn(
                'flex items-center gap-1 text-xs px-2 py-0.5 rounded-full border transition-colors cursor-pointer',
                entry.matterId
                  ? 'bg-white border-gray-200 text-gray-700 hover:border-sage-300 hover:text-sage-700'
                  : 'bg-amber-50 border-amber-200 text-amber-600 hover:bg-amber-100'
              )}
            >
              {entry.matterId ? (
                <span>
                  {entry.matterName}
                  {entry.matterNumber ? <span className="text-gray-400 ml-1">#{entry.matterNumber}</span> : null}
                </span>
              ) : (
                <span>Unassigned</span>
              )}
              <ChevronDown size={10} />
            </button>

            {showMatterPicker && (
              <div className="absolute left-0 top-full mt-1 z-50 w-64 bg-white border border-gray-200 rounded-card shadow-lg overflow-hidden">
                <div className="p-2 border-b border-gray-100">
                  <input
                    autoFocus
                    value={matterSearch}
                    onChange={e => setMatterSearch(e.target.value)}
                    placeholder="Search matters..."
                    className="w-full text-xs px-2 py-1.5 border border-gray-200 rounded focus:outline-none focus:border-sage-400"
                  />
                </div>
                <div className="max-h-48 overflow-y-auto scrollbar-thin">
                  {filteredMatters.length === 0 && (
                    <p className="text-xs text-gray-400 px-3 py-2">No matters found</p>
                  )}
                  {filteredMatters.map(m => (
                    <button
                      key={m.id}
                      onClick={() => assignMatter(m.id)}
                      className={cn(
                        'w-full text-left px-3 py-2 text-xs hover:bg-sage-50 cursor-pointer transition-colors',
                        entry.matterId === m.id && 'bg-sage-50 text-sage-700 font-medium'
                      )}
                    >
                      <span className="text-gray-400">{m.clientName} / </span>{m.name}
                    </button>
                  ))}
                  <div className="border-t border-gray-100">
                    <button
                      onClick={() => assignMatter(null)}
                      className="w-full text-left px-3 py-2 text-xs text-gray-400 hover:bg-gray-50 cursor-pointer"
                    >
                      Clear assignment
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          <ConfidenceBadge confidence={confidence} />
          <div className="flex-1" />

          {/* Hours — click to edit */}
          {editingHours ? (
            <input
              ref={hoursRef}
              type="number"
              step="0.1"
              min="0.1"
              value={hoursValue}
              onChange={e => setHoursValue(e.target.value)}
              onBlur={saveHours}
              onKeyDown={e => { if (e.key === 'Enter') saveHours(); if (e.key === 'Escape') { setEditingHours(false); setHoursValue(String(entry.hours)) } }}
              className="w-16 text-right text-xs font-mono border border-sage-300 rounded px-1.5 py-0.5 focus:outline-none focus:border-sage-500"
            />
          ) : (
            <button
              onClick={() => setEditingHours(true)}
              title="Click to edit hours"
              className="text-xs font-mono text-gray-600 hover:text-sage-600 hover:underline cursor-pointer"
            >
              {formatHours(entry.hours)} hrs
            </button>
          )}

          <StatusBadge status={entry.status} />
        </div>

        {/* Description — click to edit */}
        {editingDesc ? (
          <textarea
            ref={descRef}
            value={descValue}
            onChange={e => setDescValue(e.target.value)}
            onBlur={saveDesc}
            onKeyDown={e => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) saveDesc()
              if (e.key === 'Escape') { setEditingDesc(false); setDescValue(entry.description) }
            }}
            rows={2}
            className="w-full text-sm text-gray-800 leading-snug border border-sage-300 rounded px-2 py-1 resize-none focus:outline-none focus:border-sage-500"
          />
        ) : (
          <p
            onClick={() => setEditingDesc(true)}
            title="Click to edit description"
            className="text-sm text-gray-800 leading-snug cursor-text hover:text-gray-900 min-h-[1.4em]"
          >
            {entry.description || <span className="text-gray-400 italic">Click to add description…</span>}
          </p>
        )}

        {/* Source label */}
        {isActiveLive ? (
          <span className="mt-1.5 inline-flex items-center gap-1.5">
            <span className="relative flex h-1.5 w-1.5 shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-sage-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-sage-500" />
            </span>
            <span className="text-[11px] font-semibold text-sage-600 tracking-wide">Recording now</span>
          </span>
        ) : (
          <p className="mt-1 text-[11px] text-gray-400">
            {entry.source === 'manual' ? 'Manual entry' : entry.source === 'live' ? 'Live (tracking)' : 'Auto-captured'}
          </p>
        )}
      </div>

      {/* Action buttons — appear on hover */}
      <div className={cn(
        'flex items-center gap-1 shrink-0 transition-opacity',
        showMenu ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
      )}>
        {entry.status === 'draft' && (
          <button
            onClick={() => approveEntries([entry.id])}
            title="Approve"
            className="p-1 rounded hover:bg-sage-100 text-sage-500 cursor-pointer transition-colors"
          >
            <Check size={14} />
          </button>
        )}
        <button
          onClick={() => setShowMenu(v => !v)}
          title="More options"
          className="p-1 rounded hover:bg-gray-100 text-gray-400 cursor-pointer transition-colors"
        >
          <MoreHorizontal size={14} />
        </button>
        {showMenu && (
          <div className="absolute right-3 top-10 z-50 bg-white border border-gray-200 rounded-card shadow-lg min-w-[140px] py-1">
            {entry.status === 'draft' && (
              <button onClick={() => { approveEntries([entry.id]); setShowMenu(false) }}
                className="w-full text-left px-3 py-1.5 text-xs text-gray-700 hover:bg-gray-50 flex items-center gap-2 cursor-pointer">
                <Check size={12} className="text-sage-500" /> Approve
              </button>
            )}
            <button onClick={handleRegenerate} disabled={isRegenerating}
              className="w-full text-left px-3 py-1.5 text-xs text-gray-700 hover:bg-gray-50 flex items-center gap-2 cursor-pointer disabled:opacity-50">
              {isRegenerating ? <Loader size={12} className="animate-spin" /> : <RefreshCw size={12} />}
              Regenerate description
            </button>
            <div className="border-t border-gray-100 mt-1 pt-1">
              <button onClick={() => { deleteEntries([entry.id]); setShowMenu(false) }}
                className="w-full text-left px-3 py-1.5 text-xs text-red-600 hover:bg-red-50 flex items-center gap-2 cursor-pointer">
                <Trash2 size={12} /> Delete
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
