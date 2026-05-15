import Database from 'better-sqlite3'
import { app } from 'electron'
import path from 'path'
import fs from 'fs'

let db: Database.Database

export function getDb(): Database.Database {
  if (!db) throw new Error('Database not initialized')
  return db
}

export function initDb(): void {
  const userDataPath = app.getPath('userData')
  const dbPath = path.join(userDataPath, 'billables.db')

  // Ensure directory exists
  if (!fs.existsSync(userDataPath)) fs.mkdirSync(userDataPath, { recursive: true })

  db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')

  migrate(db)
}

function migrate(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS clients (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS matters (
      id TEXT PRIMARY KEY,
      client_id TEXT REFERENCES clients(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      number TEXT,
      rate REAL,
      status TEXT DEFAULT 'active',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS matter_signals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      matter_id TEXT REFERENCES matters(id) ON DELETE CASCADE,
      signal_type TEXT NOT NULL,
      signal_value TEXT NOT NULL,
      confidence REAL DEFAULT 1.0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(matter_id, signal_type, signal_value)
    );

    CREATE TABLE IF NOT EXISTS activities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      source TEXT,
      title TEXT,
      metadata TEXT DEFAULT '{}',
      started_at DATETIME NOT NULL,
      ended_at DATETIME,
      duration_seconds INTEGER,
      matter_id TEXT REFERENCES matters(id),
      classification_confidence REAL,
      status TEXT DEFAULT 'pending',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS time_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      matter_id TEXT REFERENCES matters(id),
      date DATE NOT NULL,
      description TEXT NOT NULL,
      hours REAL NOT NULL,
      activity_ids TEXT DEFAULT '[]',
      source TEXT DEFAULT 'auto',
      status TEXT DEFAULT 'draft',
      edited_by_user INTEGER DEFAULT 0,
      split_from INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      approved_at DATETIME,
      exported_at DATETIME
    );

    CREATE TABLE IF NOT EXISTS time_entry_edits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entry_id INTEGER REFERENCES time_entries(id) ON DELETE CASCADE,
      field_name TEXT NOT NULL,
      old_value TEXT,
      new_value TEXT,
      edited_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT
    );

    CREATE TABLE IF NOT EXISTS window_observations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      process_name TEXT NOT NULL,
      window_title TEXT NOT NULL,
      url TEXT,
      observed_at DATETIME NOT NULL,
      session_id TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS screenshot_analyses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL,
      screenshot_path TEXT,
      llm_response TEXT,
      extracted_title TEXT,
      extracted_context TEXT,
      matter_id TEXT REFERENCES matters(id),
      confidence REAL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `)

  // Version-gated schema additions
  const version = db.pragma('user_version', { simple: true }) as number
  if (version < 2) {
    db.exec(`ALTER TABLE activities ADD COLUMN screenshot_analysis_id INTEGER REFERENCES screenshot_analyses(id)`)
    db.pragma('user_version = 2')
  }
  if (version < 3) {
    db.exec(`ALTER TABLE matters ADD COLUMN confidential INTEGER DEFAULT 0`)
    db.pragma('user_version = 3')
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

export function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7)
}

export function today(): string {
  return new Date().toISOString().slice(0, 10)
}
