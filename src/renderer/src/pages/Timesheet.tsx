import React, { useEffect, useRef, useState } from 'react'
import {
  Search, Plus, CheckCheck, Trash2, Download,
  ChevronDown, SlidersHorizontal, AlertTriangle,
  CirclePlay, CircleStop, Calendar
} from 'lucide-react'
import { useStore } from '../store'
import { Button } from '../components/Button'
import { EntryCard } from '../components/EntryCard'
import { cn, formatHours, today, ipc } from '../lib/utils'
import type { TimeEntry } from '../../../shared/types'

export function Timesheet() {
  const {
    entries, matters, selectedDate, selectedIds, filterMatterId, sortOrder, searchQuery, isLoading,
    isTracking, startTracking, stopTracking,
    loadEntries, loadMatters, createEntry,
    toggleSelect, toggleSelectAll, clearSelection,
    setFilterMatterId, setSortOrder, setSearchQuery, setSelectedDate,
    deleteEntries, approveEntries, unapproveEntries, exportCsv, exportByDateRange,
    visibleEntries, totalHours
  } = useStore()

  const [currentWindow, setCurrentWindow] = useState<string | null>(null)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [showSortMenu, setShowSortMenu] = useState(false)
  const [showFilterMenu, setShowFilterMenu] = useState(false)
  const [showExportMenu, setShowExportMenu] = useState(false)
  const [exportFrom, setExportFrom] = useState('')
  const [exportTo, setExportTo] = useState('')
  const exportMenuRef = useRef<HTMLDivElement>(null)

  // Close export menu on outside click
  useEffect(() => {
    if (!showExportMenu) return
    const handler = (e: MouseEvent) => {
      if (!exportMenuRef.current?.contains(e.target as Node)) setShowExportMenu(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [showExportMenu])

  async function handleDateRangeExport() {
    if (!exportFrom || !exportTo) return
    await exportByDateRange(exportFrom, exportTo)
    setShowExportMenu(false)
  }

  useEffect(() => {
    loadMatters()
    loadEntries()
  }, [])

  // Poll tracking status for current window display
  useEffect(() => {
    if (!isTracking) { setCurrentWindow(null); return }
    const poll = async () => {
      try {
        const status = await ipc<{ active: boolean; currentWindow: string | null }>('tracking:status')
        setCurrentWindow(status.currentWindow)
      } catch { /* ignore */ }
    }
    poll()
    const timer = setInterval(poll, 5000)
    return () => clearInterval(timer)
  }, [isTracking])

  const visible = visibleEntries()
  const allVisibleSelected = visible.length > 0 && visible.every(e => selectedIds.has(e.id))
  const selectedArr = Array.from(selectedIds)
  const hasSelection = selectedArr.length > 0

  async function handleAddEntry() {
    await createEntry({
      matterId: filterMatterId && filterMatterId !== 'unassigned' ? filterMatterId : null,
      date: selectedDate,
      description: '',
      hours: 0.1,
      source: 'manual',
      status: 'draft'
    })
  }

  async function handleDeleteSelected() {
    await deleteEntries(selectedArr)
    setShowDeleteConfirm(false)
  }

  const sortLabels: Record<string, string> = {
    newest: 'Newest first', oldest: 'Oldest first', az: 'A → Z', za: 'Z → A'
  }

  const hours = totalHours()
  const unapproved = entries.filter(e => e.status === 'draft').length

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="px-6 py-4 border-b border-gray-200 flex items-center justify-between gap-4 shrink-0">
        <div>
          <h2 className="text-base font-semibold text-gray-900">Timesheet</h2>
          <p className="text-xs text-gray-500 mt-0.5 flex items-center gap-2">
            {formatHours(hours)} hrs tracked
            {unapproved > 0 && <span className="text-amber-500">· {unapproved} draft{unapproved !== 1 ? 's' : ''}</span>}
            {isTracking && (
              <span className="flex items-center gap-1 text-sage-600 max-w-xs">
                <span className="relative flex h-2 w-2 shrink-0">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-sage-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-sage-500" />
                </span>
                Tracking
                {currentWindow && (
                  <span className="text-gray-400 truncate" title={currentWindow}>· {currentWindow}</span>
                )}
              </span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {/* Start / Stop tracking */}
          {isTracking ? (
            <button
              onClick={stopTracking}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-[6px] bg-red-600 text-white hover:bg-red-700 transition-colors cursor-pointer shadow-sm"
            >
              <CircleStop size={13} /> Stop Tracking
            </button>
          ) : (
            <button
              onClick={startTracking}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-[6px] bg-sage-600 text-white hover:bg-sage-700 transition-colors cursor-pointer shadow-sm"
            >
              <CirclePlay size={13} /> Start Tracking
            </button>
          )}
          <input
            type="date"
            value={selectedDate}
            max={today()}
            onChange={e => setSelectedDate(e.target.value)}
            className="text-xs border border-gray-200 rounded px-2 py-1.5 text-gray-700 focus:outline-none focus:border-sage-400 cursor-pointer"
          />
          <Button variant="secondary" size="sm" onClick={handleAddEntry}>
            <Plus size={13} /> Add Entry
          </Button>
        </div>
      </div>

      {/* Toolbar */}
      <div className="px-6 py-2.5 border-b border-gray-100 flex items-center gap-2 shrink-0 bg-white">
        {/* Search */}
        <div className="relative flex-1 max-w-xs">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
          <input
            type="text"
            placeholder="Search entries…"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="w-full pl-7 pr-3 py-1.5 text-xs border border-gray-200 rounded focus:outline-none focus:border-sage-400 bg-white"
          />
          {searchQuery && (
            <button onClick={() => setSearchQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 cursor-pointer">×</button>
          )}
        </div>

        {/* Sort */}
        <div className="relative">
          <Button size="sm" variant="secondary" onClick={() => { setShowSortMenu(v => !v); setShowFilterMenu(false) }}>
            <SlidersHorizontal size={12} />
            {sortLabels[sortOrder]}
            <ChevronDown size={11} />
          </Button>
          {showSortMenu && (
            <div className="absolute left-0 top-full mt-1 z-50 bg-white border border-gray-200 rounded-card shadow-lg min-w-[150px] py-1">
              {Object.entries(sortLabels).map(([k, label]) => (
                <button key={k} onClick={() => { setSortOrder(k as 'newest'); setShowSortMenu(false) }}
                  className={cn('w-full text-left px-3 py-1.5 text-xs cursor-pointer hover:bg-gray-50',
                    sortOrder === k ? 'text-sage-700 font-medium' : 'text-gray-700')}>
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Filter by matter */}
        <div className="relative">
          <Button size="sm" variant="secondary" onClick={() => { setShowFilterMenu(v => !v); setShowSortMenu(false) }}>
            Matter: {filterMatterId === '' ? 'All' : filterMatterId === 'unassigned' ? 'Unassigned' : matters.find(m => m.id === filterMatterId)?.name ?? '…'}
            <ChevronDown size={11} />
          </Button>
          {showFilterMenu && (
            <div className="absolute left-0 top-full mt-1 z-50 bg-white border border-gray-200 rounded-card shadow-lg min-w-[200px] py-1 max-h-64 overflow-y-auto scrollbar-thin">
              {[
                { id: '', label: 'All matters' },
                { id: 'unassigned', label: 'Unassigned only' },
                ...matters.filter(m => m.status === 'active').map(m => ({ id: m.id, label: `${m.clientName} / ${m.name}` }))
              ].map(opt => (
                <button key={opt.id} onClick={() => { setFilterMatterId(opt.id); setShowFilterMenu(false) }}
                  className={cn('w-full text-left px-3 py-1.5 text-xs cursor-pointer hover:bg-gray-50',
                    filterMatterId === opt.id ? 'text-sage-700 font-medium' : 'text-gray-700')}>
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Export */}
        <div className="relative ml-auto" ref={exportMenuRef}>
          <Button size="sm" variant="secondary" onClick={() => { setShowExportMenu(v => !v); setShowSortMenu(false); setShowFilterMenu(false) }}>
            <Download size={12} /> Export
            <ChevronDown size={11} />
          </Button>
          {showExportMenu && (
            <div className="absolute right-0 top-full mt-1 z-50 bg-white border border-gray-200 rounded-card shadow-lg w-64 py-1">
              {/* Today / approved */}
              <button
                onClick={() => { exportCsv(entries.filter(e => e.status === 'approved').map(e => e.id)); setShowExportMenu(false) }}
                className="w-full text-left px-3 py-2 text-xs text-gray-700 hover:bg-gray-50 cursor-pointer flex items-center gap-2"
              >
                <Download size={11} className="text-gray-400" />
                Export today's approved entries
              </button>

              <div className="border-t border-gray-100 mt-1 pt-1 px-3 pb-2">
                <p className="text-[11px] text-gray-400 font-medium uppercase tracking-wide mb-2 mt-1">Date Range</p>
                <div className="flex items-center gap-1.5 mb-2">
                  <div className="flex-1">
                    <label className="text-[11px] text-gray-400 block mb-0.5">From</label>
                    <input
                      type="date"
                      value={exportFrom}
                      max={exportTo || today()}
                      onChange={e => setExportFrom(e.target.value)}
                      className="w-full text-xs border border-gray-200 rounded px-2 py-1 focus:outline-none focus:border-sage-400 cursor-pointer"
                    />
                  </div>
                  <div className="flex-1">
                    <label className="text-[11px] text-gray-400 block mb-0.5">To</label>
                    <input
                      type="date"
                      value={exportTo}
                      min={exportFrom}
                      max={today()}
                      onChange={e => setExportTo(e.target.value)}
                      className="w-full text-xs border border-gray-200 rounded px-2 py-1 focus:outline-none focus:border-sage-400 cursor-pointer"
                    />
                  </div>
                </div>
                <button
                  onClick={handleDateRangeExport}
                  disabled={!exportFrom || !exportTo}
                  className="w-full text-center py-1.5 text-xs font-semibold rounded-[6px] bg-sage-600 text-white hover:bg-sage-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  Export Range
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bulk action bar */}
      {hasSelection && (
        <div className="px-6 py-2 bg-sage-50 border-b border-sage-200 flex items-center gap-2 shrink-0">
          <span className="text-xs text-sage-700 font-medium mr-2">{selectedArr.length} selected</span>
          <Button size="sm" variant="primary" onClick={() => { approveEntries(selectedArr) }}>
            <CheckCheck size={12} /> Approve
          </Button>
          <Button size="sm" variant="secondary" onClick={() => exportCsv(selectedArr)}>
            <Download size={12} /> Export CSV
          </Button>
          <Button size="sm" variant="danger" onClick={() => setShowDeleteConfirm(true)}>
            <Trash2 size={12} /> Delete
          </Button>
          <button onClick={clearSelection} className="ml-auto text-xs text-sage-600 hover:text-sage-800 cursor-pointer">
            Clear selection
          </button>
        </div>
      )}

      {/* Delete confirmation */}
      {showDeleteConfirm && (
        <div className="px-6 py-3 bg-red-50 border-b border-red-200 flex items-center gap-3 shrink-0">
          <AlertTriangle size={14} className="text-red-500 shrink-0" />
          <span className="text-xs text-red-700 flex-1">
            Delete {selectedArr.length} {selectedArr.length === 1 ? 'entry' : 'entries'}? This cannot be undone.
          </span>
          <Button size="sm" variant="danger" onClick={handleDeleteSelected}>Delete</Button>
          <Button size="sm" variant="ghost" onClick={() => setShowDeleteConfirm(false)}>Cancel</Button>
        </div>
      )}

      {/* Entry list */}
      <div className="flex-1 overflow-y-auto scrollbar-thin px-6 py-4">
        {/* Select-all row */}
        {visible.length > 0 && (
          <div className="flex items-center gap-3 mb-3 px-1">
            <button
              onClick={toggleSelectAll}
              className="text-xs text-gray-500 hover:text-sage-700 font-medium cursor-pointer transition-colors"
            >
              {allVisibleSelected ? 'Deselect all' : 'Select all'}
            </button>
            <div className="flex-1" />
            {entries.filter(e => e.status === 'draft').length > 0 ? (
              <Button size="sm" variant="secondary"
                onClick={() => approveEntries(entries.filter(e => e.status === 'draft').map(e => e.id))}>
                <CheckCheck size={12} /> Approve All
              </Button>
            ) : entries.filter(e => e.status === 'approved').length > 0 ? (
              <Button size="sm" variant="secondary"
                onClick={() => unapproveEntries(entries.filter(e => e.status === 'approved').map(e => e.id))}>
                <CheckCheck size={12} /> Unapprove All
              </Button>
            ) : null}
            <Button size="sm" variant="secondary"
              onClick={() => exportCsv(entries.filter(e => e.status === 'approved').map(e => e.id))}>
              <Download size={12} /> Export Approved CSV
            </Button>
          </div>
        )}

        {isLoading && (
          <div className="flex items-center justify-center h-32 text-sm text-gray-400">Loading…</div>
        )}

        {!isLoading && visible.length === 0 && (
          <div className="flex flex-col items-center justify-center h-48 text-center">
            <p className="text-sm text-gray-400">No entries for this day.</p>
            <p className="text-xs text-gray-300 mt-1">Activities will appear here as they are captured, or add one manually.</p>
            <Button variant="primary" size="sm" className="mt-4" onClick={handleAddEntry}>
              <Plus size={13} /> Add Manual Entry
            </Button>
          </div>
        )}

        <div className="space-y-2">
          {visible.map(entry => (
            <EntryCard
              key={entry.id}
              entry={entry}
              matters={matters}
              isSelected={selectedIds.has(entry.id)}
              onToggleSelect={() => toggleSelect(entry.id)}
            />
          ))}
        </div>
      </div>
    </div>
  )
}
