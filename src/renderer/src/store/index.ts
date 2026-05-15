import { create } from 'zustand'
import type { Client, Matter, TimeEntry } from '../../../shared/types'
import { ipc, today } from '../lib/utils'

interface AppState {
  // Data
  clients: Client[]
  matters: Matter[]
  entries: TimeEntry[]
  selectedDate: string

  // UI state
  selectedIds: Set<number>
  filterMatterId: string       // '' = all, 'unassigned' = unassigned
  sortOrder: 'newest' | 'oldest' | 'az' | 'za'
  searchQuery: string
  isLoading: boolean
  isTracking: boolean

  // Actions — data
  loadClients: () => Promise<void>
  loadMatters: () => Promise<void>
  loadEntries: (date?: string) => Promise<void>
  createClient: (name: string) => Promise<Client>
  createMatter: (clientId: string, name: string, number?: string, rate?: number) => Promise<Matter>
  updateMatter: (id: string, fields: Partial<Matter>) => Promise<void>
  deleteMatter: (id: string) => Promise<void>
  createEntry: (fields: Partial<TimeEntry>) => Promise<TimeEntry>
  updateEntry: (id: number, fields: Partial<TimeEntry>) => Promise<void>
  deleteEntries: (ids: number[]) => Promise<void>
  approveEntries: (ids: number[]) => Promise<void>
  unapproveEntries: (ids: number[]) => Promise<void>
  exportCsv: (ids: number[]) => Promise<void>
  exportByDateRange: (dateFrom: string, dateTo: string) => Promise<void>

  // Actions — UI
  setSelectedDate: (d: string) => void
  toggleSelect: (id: number) => void
  toggleSelectAll: () => void
  clearSelection: () => void
  setFilterMatterId: (id: string) => void
  setSortOrder: (o: AppState['sortOrder']) => void
  setSearchQuery: (q: string) => void
  startTracking: () => Promise<void>
  stopTracking: () => Promise<void>

  // Derived
  visibleEntries: () => TimeEntry[]
  totalHours: () => number
}

export const useStore = create<AppState>((set, get) => ({
  clients: [],
  matters: [],
  entries: [],
  selectedDate: today(),
  selectedIds: new Set(),
  filterMatterId: '',
  sortOrder: 'newest',
  searchQuery: '',
  isLoading: false,
  isTracking: false,

  loadClients: async () => {
    const clients = await ipc<Client[]>('clients:list')
    set({ clients })
  },

  loadMatters: async () => {
    const matters = await ipc<Matter[]>('matters:list')
    set({ matters })
  },

  loadEntries: async (date?: string) => {
    const d = date || get().selectedDate
    set({ isLoading: true })
    const entries = await ipc<TimeEntry[]>('entries:list', { date: d, matterId: undefined })
    set({ entries, isLoading: false })
  },

  createClient: async (name) => {
    const client = await ipc<Client>('clients:create', { name })
    set(s => ({ clients: [...s.clients, client].sort((a, b) => a.name.localeCompare(b.name)) }))
    return client
  },

  createMatter: async (clientId, name, number, rate) => {
    const matter = await ipc<Matter>('matters:create', { clientId, name, number, rate })
    set(s => ({ matters: [...s.matters, matter] }))
    return matter
  },

  updateMatter: async (id, fields) => {
    const updated = await ipc<Matter>('matters:update', { id, ...fields })
    set(s => ({ matters: s.matters.map(m => m.id === id ? updated : m) }))
  },

  deleteMatter: async (id) => {
    await ipc('matters:delete', { id })
    set(s => ({ matters: s.matters.filter(m => m.id !== id) }))
  },

  createEntry: async (fields) => {
    const entry = await ipc<TimeEntry>('entries:create', {
      matterId: null, date: get().selectedDate, description: '', hours: 0.1,
      activityIds: [], source: 'manual', status: 'draft', editedByUser: true, splitFrom: null,
      ...fields
    })
    set(s => ({ entries: [entry, ...s.entries] }))
    return entry
  },

  updateEntry: async (id, fields) => {
    const updated = await ipc<TimeEntry>('entries:update', { id, ...fields, editedByUser: true })
    set(s => ({ entries: s.entries.map(e => e.id === id ? updated : e) }))
  },

  deleteEntries: async (ids) => {
    await ipc('entries:delete', { ids })
    set(s => ({
      entries: s.entries.filter(e => !ids.includes(e.id)),
      selectedIds: new Set([...s.selectedIds].filter(id => !ids.includes(id)))
    }))
  },

  approveEntries: async (ids) => {
    await ipc('entries:approve', { ids })
    set(s => ({
      entries: s.entries.map(e => ids.includes(e.id) ? { ...e, status: 'approved' as const } : e),
      selectedIds: new Set()
    }))
  },

  unapproveEntries: async (ids) => {
    await ipc('entries:unapprove', { ids })
    set(s => ({
      entries: s.entries.map(e => ids.includes(e.id) ? { ...e, status: 'draft' as const } : e),
      selectedIds: new Set()
    }))
  },

  exportCsv: async (ids) => {
    await ipc('entries:export-csv', { ids, date: get().selectedDate })
  },

  exportByDateRange: async (dateFrom, dateTo) => {
    await ipc('entries:export-csv', { ids: [], dateFrom, dateTo })
  },

  setSelectedDate: (selectedDate) => {
    set({ selectedDate, selectedIds: new Set(), searchQuery: '' })
    get().loadEntries(selectedDate)
  },

  toggleSelect: (id) => {
    set(s => {
      const next = new Set(s.selectedIds)
      next.has(id) ? next.delete(id) : next.add(id)
      return { selectedIds: next }
    })
  },

  toggleSelectAll: () => {
    const visible = get().visibleEntries().map(e => e.id)
    const all = visible.every(id => get().selectedIds.has(id))
    set({ selectedIds: all ? new Set() : new Set(visible) })
  },

  clearSelection: () => set({ selectedIds: new Set() }),

  setFilterMatterId: (filterMatterId) => set({ filterMatterId }),
  setSortOrder: (sortOrder) => set({ sortOrder }),
  setSearchQuery: (searchQuery) => set({ searchQuery }),

  startTracking: async () => {
    await ipc('tracking:start')
    set({ isTracking: true })
  },

  stopTracking: async () => {
    await ipc('tracking:stop')
    set({ isTracking: false })
  },

  visibleEntries: () => {
    const { entries, filterMatterId, sortOrder, searchQuery } = get()
    let list = entries.filter(e => e.status !== 'dismissed')

    if (filterMatterId === 'unassigned') list = list.filter(e => !e.matterId)
    else if (filterMatterId) list = list.filter(e => e.matterId === filterMatterId)

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase()
      list = list.filter(e =>
        e.description.toLowerCase().includes(q) ||
        (e.clientName ?? '').toLowerCase().includes(q) ||
        (e.matterName ?? '').toLowerCase().includes(q)
      )
    }

    return list.sort((a, b) => {
      if (sortOrder === 'newest') return b.createdAt.localeCompare(a.createdAt)
      if (sortOrder === 'oldest') return a.createdAt.localeCompare(b.createdAt)
      if (sortOrder === 'az') return a.description.localeCompare(b.description)
      return b.description.localeCompare(a.description)
    })
  },

  totalHours: () => {
    return get().entries.filter(e => e.status !== 'dismissed').reduce((s, e) => s + e.hours, 0)
  }
}))

// ─── Live polling while tracking ─────────────────────────────────────────────
// Refreshes the entry list every 15 seconds while tracking is active so that
// live time entries (created by the main-process live flush) appear in the UI.

let liveRefreshTimer: ReturnType<typeof setInterval> | null = null

function startLiveRefresh() {
  if (liveRefreshTimer) return
  liveRefreshTimer = setInterval(() => {
    useStore.getState().loadEntries()
  }, 5_000)
}

function stopLiveRefresh() {
  if (liveRefreshTimer) { clearInterval(liveRefreshTimer); liveRefreshTimer = null }
}

// Patch startTracking / stopTracking to manage the refresh interval
const _origStart = useStore.getState().startTracking
const _origStop  = useStore.getState().stopTracking

useStore.setState({
  startTracking: async () => {
    await _origStart()
    startLiveRefresh()
  },
  stopTracking: async () => {
    stopLiveRefresh()
    await _origStop()
    // Reload entries after flush so auto entries replace the live ones
    await useStore.getState().loadEntries()
  }
})

// Expose store for dev preview data injection
if (import.meta.env.DEV) {
  ;(window as Window & { __store__?: typeof useStore }).__store__ = useStore
}
