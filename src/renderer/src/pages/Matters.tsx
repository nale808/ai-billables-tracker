import React, { useEffect, useState } from 'react'
import { Plus, Trash2, ChevronDown, ChevronRight, Pencil, Check, X, Lock, LockOpen } from 'lucide-react'
import { useStore } from '../store'
import { Button } from '../components/Button'
import { cn } from '../lib/utils'
import type { Client, Matter } from '../../../shared/types'

export function Matters() {
  const { clients, matters, loadClients, loadMatters, createClient, createMatter, updateMatter, deleteMatter } = useStore()
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [newClientName, setNewClientName] = useState('')
  const [addingClient, setAddingClient] = useState(false)
  const [addingMatterFor, setAddingMatterFor] = useState<string | null>(null)
  const [newMatter, setNewMatter] = useState({ name: '', number: '', rate: '' })
  const [editing, setEditing] = useState<{ id: string; field: string; value: string } | null>(null)

  useEffect(() => { loadClients(); loadMatters() }, [])

  function toggle(clientId: string) {
    setExpanded(s => {
      const n = new Set(s)
      n.has(clientId) ? n.delete(clientId) : n.add(clientId)
      return n
    })
  }

  async function handleCreateClient() {
    if (!newClientName.trim()) return
    const client = await createClient(newClientName.trim())
    setNewClientName('')
    setAddingClient(false)
    setExpanded(s => new Set([...s, client.id]))
    setAddingMatterFor(client.id)
  }

  async function handleCreateMatter(clientId: string) {
    if (!newMatter.name.trim()) return
    await createMatter(
      clientId,
      newMatter.name.trim(),
      newMatter.number.trim() || undefined,
      newMatter.rate ? parseFloat(newMatter.rate) : undefined
    )
    setNewMatter({ name: '', number: '', rate: '' })
    setAddingMatterFor(null)
  }

  async function saveEdit() {
    if (!editing) return
    const [type, id] = editing.id.split('::')
    if (type === 'matter') {
      const fields: Partial<Matter> = {}
      if (editing.field === 'name') fields.name = editing.value
      if (editing.field === 'number') fields.number = editing.value
      if (editing.field === 'rate') fields.rate = editing.value ? parseFloat(editing.value) : null
      await updateMatter(id, fields)
    }
    setEditing(null)
  }

  const clientMatters = (clientId: string) => matters.filter(m => m.clientId === clientId)

  return (
    <div className="flex flex-col h-full">
      <div className="px-6 py-4 border-b border-gray-200 flex items-center justify-between shrink-0">
        <div>
          <h2 className="text-base font-semibold text-gray-900">Clients & Matters</h2>
          <p className="text-xs text-gray-500 mt-0.5">{clients.length} client{clients.length !== 1 ? 's' : ''}, {matters.filter(m => m.status === 'active').length} active matters</p>
        </div>
        <Button variant="primary" size="sm" onClick={() => setAddingClient(true)}>
          <Plus size={13} /> New Client
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-thin px-6 py-4 space-y-2">
        {/* Add client form */}
        {addingClient && (
          <div className="border border-sage-200 rounded-card bg-sage-50 px-4 py-3 flex items-center gap-2">
            <input
              autoFocus
              value={newClientName}
              onChange={e => setNewClientName(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') handleCreateClient(); if (e.key === 'Escape') setAddingClient(false) }}
              placeholder="Client name…"
              className="flex-1 text-sm bg-white border border-gray-200 rounded px-2 py-1.5 focus:outline-none focus:border-sage-400"
            />
            <Button size="sm" variant="primary" onClick={handleCreateClient}>Add</Button>
            <Button size="sm" variant="ghost" onClick={() => setAddingClient(false)}><X size={13} /></Button>
          </div>
        )}

        {clients.length === 0 && !addingClient && (
          <div className="flex flex-col items-center justify-center h-48 text-center">
            <p className="text-sm text-gray-400">No clients yet.</p>
            <Button variant="primary" size="sm" className="mt-4" onClick={() => setAddingClient(true)}>
              <Plus size={13} /> Add Your First Client
            </Button>
          </div>
        )}

        {clients.map(client => {
          const cms = clientMatters(client.id)
          const isOpen = expanded.has(client.id)
          return (
            <div key={client.id} className="border border-gray-200 rounded-card overflow-hidden bg-white shadow-card">
              {/* Client header */}
              <div
                className="flex items-center gap-2 px-4 py-2.5 cursor-pointer hover:bg-gray-50 transition-colors"
                onClick={() => toggle(client.id)}
              >
                {isOpen ? <ChevronDown size={14} className="text-gray-400 shrink-0" /> : <ChevronRight size={14} className="text-gray-400 shrink-0" />}
                <span className="text-sm font-medium text-gray-900 flex-1">{client.name}</span>
                <span className="text-xs text-gray-400">{cms.length} matter{cms.length !== 1 ? 's' : ''}</span>
                <Button size="sm" variant="ghost" onClick={e => { e.stopPropagation(); setExpanded(s => new Set([...s, client.id])); setAddingMatterFor(client.id) }}>
                  <Plus size={12} /> Matter
                </Button>
              </div>

              {/* Matters list */}
              {isOpen && (
                <div className="border-t border-gray-100">
                  {cms.map(m => (
                    <div key={m.id} className="flex items-center gap-3 px-5 py-2 border-b border-gray-50 last:border-0 hover:bg-gray-50 group">
                      {/* Matter name */}
                      <div className="flex-1 min-w-0">
                        {editing?.id === `matter::${m.id}` && editing.field === 'name' ? (
                          <input autoFocus value={editing.value}
                            onChange={e => setEditing({ ...editing, value: e.target.value })}
                            onBlur={saveEdit}
                            onKeyDown={e => { if (e.key === 'Enter') saveEdit(); if (e.key === 'Escape') setEditing(null) }}
                            className="text-sm w-full border border-sage-300 rounded px-1.5 py-0.5 focus:outline-none" />
                        ) : (
                          <span className="text-sm text-gray-800 cursor-pointer hover:text-sage-700"
                            onClick={() => setEditing({ id: `matter::${m.id}`, field: 'name', value: m.name })}>
                            {m.name}
                          </span>
                        )}
                      </div>

                      {/* Matter number */}
                      <div className="w-24">
                        {editing?.id === `matter::${m.id}` && editing.field === 'number' ? (
                          <input autoFocus value={editing.value}
                            onChange={e => setEditing({ ...editing, value: e.target.value })}
                            onBlur={saveEdit}
                            onKeyDown={e => { if (e.key === 'Enter') saveEdit(); if (e.key === 'Escape') setEditing(null) }}
                            placeholder="No."
                            className="text-xs w-full border border-sage-300 rounded px-1.5 py-0.5 focus:outline-none" />
                        ) : (
                          <span className="text-xs text-gray-400 cursor-pointer hover:text-gray-600"
                            onClick={() => setEditing({ id: `matter::${m.id}`, field: 'number', value: m.number ?? '' })}>
                            {m.number || <span className="italic text-gray-300">No #</span>}
                          </span>
                        )}
                      </div>

                      {/* Rate */}
                      <div className="w-24 text-right">
                        {editing?.id === `matter::${m.id}` && editing.field === 'rate' ? (
                          <input autoFocus value={editing.value} type="number" min="0"
                            onChange={e => setEditing({ ...editing, value: e.target.value })}
                            onBlur={saveEdit}
                            onKeyDown={e => { if (e.key === 'Enter') saveEdit(); if (e.key === 'Escape') setEditing(null) }}
                            placeholder="$/hr"
                            className="text-xs w-full border border-sage-300 rounded px-1.5 py-0.5 text-right focus:outline-none" />
                        ) : (
                          <span className="text-xs text-gray-500 cursor-pointer hover:text-gray-700"
                            onClick={() => setEditing({ id: `matter::${m.id}`, field: 'rate', value: m.rate ? String(m.rate) : '' })}>
                            {m.rate ? `$${m.rate}/hr` : <span className="italic text-gray-300">No rate</span>}
                          </span>
                        )}
                      </div>

                      {/* Confidential toggle */}
                      <button
                        title={m.confidential ? 'Confidential — AI suppressed. Click to remove.' : 'Mark as confidential (suppresses AI & screenshots)'}
                        onClick={() => updateMatter(m.id, { confidential: !m.confidential })}
                        className={cn('p-1 rounded transition-colors cursor-pointer',
                          m.confidential
                            ? 'text-amber-500 hover:text-amber-600'
                            : 'text-gray-200 hover:text-gray-400 opacity-0 group-hover:opacity-100')}>
                        {m.confidential ? <Lock size={13} /> : <LockOpen size={13} />}
                      </button>

                      {/* Status toggle */}
                      <button
                        onClick={() => updateMatter(m.id, { status: m.status === 'active' ? 'inactive' : 'active' })}
                        className={cn('text-[11px] px-2 py-0.5 rounded-full border transition-colors cursor-pointer',
                          m.status === 'active'
                            ? 'bg-sage-50 text-sage-600 border-sage-200 hover:bg-red-50 hover:text-red-500 hover:border-red-200'
                            : 'bg-gray-50 text-gray-400 border-gray-200 hover:bg-sage-50 hover:text-sage-600')}>
                        {m.status}
                      </button>

                      {/* Delete */}
                      <button onClick={() => deleteMatter(m.id)}
                        className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-red-50 text-gray-300 hover:text-red-400 transition-all cursor-pointer">
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}

                  {/* Add matter form */}
                  {addingMatterFor === client.id ? (
                    <div className="px-5 py-3 bg-gray-50 border-t border-gray-100 flex items-center gap-2">
                      <input
                        autoFocus
                        value={newMatter.name}
                        onChange={e => setNewMatter(p => ({ ...p, name: e.target.value }))}
                        onKeyDown={e => { if (e.key === 'Enter') handleCreateMatter(client.id); if (e.key === 'Escape') setAddingMatterFor(null) }}
                        placeholder="Matter name…"
                        className="flex-1 text-xs bg-white border border-gray-200 rounded px-2 py-1.5 focus:outline-none focus:border-sage-400"
                      />
                      <input
                        value={newMatter.number}
                        onChange={e => setNewMatter(p => ({ ...p, number: e.target.value }))}
                        placeholder="Matter #"
                        className="w-20 text-xs bg-white border border-gray-200 rounded px-2 py-1.5 focus:outline-none focus:border-sage-400"
                      />
                      <input
                        type="number" min="0"
                        value={newMatter.rate}
                        onChange={e => setNewMatter(p => ({ ...p, rate: e.target.value }))}
                        placeholder="$/hr"
                        className="w-20 text-xs bg-white border border-gray-200 rounded px-2 py-1.5 focus:outline-none focus:border-sage-400"
                      />
                      <Button size="sm" variant="primary" onClick={() => handleCreateMatter(client.id)}>Add</Button>
                      <Button size="sm" variant="ghost" onClick={() => setAddingMatterFor(null)}><X size={13} /></Button>
                    </div>
                  ) : (
                    <button
                      onClick={() => setAddingMatterFor(client.id)}
                      className="w-full text-left px-5 py-2 text-xs text-gray-400 hover:text-sage-600 hover:bg-gray-50 transition-colors cursor-pointer flex items-center gap-1.5">
                      <Plus size={11} /> Add matter
                    </button>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
