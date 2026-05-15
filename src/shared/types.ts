// ─── Domain types shared between main and renderer ───────────────────────────

export interface Client {
  id: string
  name: string
  createdAt: string
}

export interface Matter {
  id: string
  clientId: string
  clientName?: string   // joined
  name: string
  number: string | null
  rate: number | null
  status: 'active' | 'inactive'
  confidential: boolean
  createdAt: string
}

export interface MatterSignal {
  id: number
  matterId: string
  signalType: 'email_address' | 'email_domain' | 'folder_path' | 'document_pattern' | 'keyword' | 'participant'
  signalValue: string
  confidence: number
}

export interface Activity {
  id: number
  type: 'email' | 'document' | 'calendar' | 'browser' | 'app' | 'manual'
  source: string
  title: string
  metadata: Record<string, unknown>
  startedAt: string
  endedAt: string | null
  durationSeconds: number | null
  matterId: string | null
  classificationConfidence: number | null
  screenshotAnalysisId: number | null
  status: 'pending' | 'classified' | 'merged'
  createdAt: string
}

export interface TimeEntry {
  id: number
  matterId: string | null
  clientName?: string    // joined
  matterName?: string    // joined
  matterNumber?: string | null  // joined
  date: string
  description: string
  hours: number
  activityIds: number[]
  source: 'auto' | 'manual' | 'live'
  status: 'draft' | 'approved' | 'exported' | 'dismissed'
  editedByUser: boolean
  splitFrom: number | null
  createdAt: string
  updatedAt: string
  approvedAt: string | null
  exportedAt: string | null
}

export interface TimeEntryEdit {
  id: number
  entryId: number
  fieldName: string
  oldValue: string | null
  newValue: string | null
  editedAt: string
}

// ─── IPC channel types ────────────────────────────────────────────────────────

export interface IpcChannels {
  // Clients
  'clients:list': { req: void; res: Client[] }
  'clients:create': { req: { name: string }; res: Client }
  'clients:delete': { req: { id: string }; res: void }

  // Matters
  'matters:list': { req: { clientId?: string }; res: Matter[] }
  'matters:create': { req: { clientId: string; name: string; number?: string; rate?: number }; res: Matter }
  'matters:update': { req: { id: string; name?: string; number?: string; rate?: number; status?: string; confidential?: boolean }; res: Matter }
  'matters:delete': { req: { id: string }; res: void }

  // Time entries
  'entries:list': { req: { date?: string; matterId?: string }; res: TimeEntry[] }
  'entries:create': { req: Omit<TimeEntry, 'id' | 'createdAt' | 'updatedAt' | 'approvedAt' | 'exportedAt' | 'clientName' | 'matterName'>; res: TimeEntry }
  'entries:update': { req: { id: number } & Partial<TimeEntry>; res: TimeEntry }
  'entries:delete': { req: { ids: number[] }; res: void }
  'entries:approve': { req: { ids: number[] }; res: void }
  'entries:export-csv': { req: { ids: number[]; date?: string }; res: string }  // returns file path
  'entries:generate-description': { req: { entryId: number }; res: { description: string | null } }

  // Activities
  'activities:list': { req: { limit?: number }; res: Activity[] }

  // Tracking
  'tracking:status': { req: void; res: { active: boolean; currentWindow: string | null } }
  'tracking:screenshot-now': { req: void; res: void }
  'tracking:flush-day': { req: { date: string }; res: void }
  'tracking:clear-screenshots': { req: void; res: void }
}

// ─── LLM provider config ─────────────────────────────────────────────────────

export type LLMProviderType = 'openai' | 'anthropic' | 'google' | 'ollama' | 'openrouter' | 'custom'

export interface LLMConfig {
  provider: LLMProviderType
  apiKey?: string
  baseUrl?: string
  model: string
}

export interface AppSettings {
  llm: LLMConfig
  roundingIncrement: 6 | 10 | 15    // minutes
  defaultRate: number
  watchedFolders: string[]
  autoStart: boolean
  dailyTargetHours: number
  captureWindowTitle: boolean
  captureScreenshots: boolean
  screenshotIntervalMinutes: number
  windowPollIntervalSeconds: number
  minActivityDurationSeconds: number
  roundUpToTenth: boolean           // always ceil to nearest 0.1 hr when true
  ignoredProcesses: string[]        // process names to skip during window tracking
}

// ─── IPC channel extensions ───────────────────────────────────────────────────
