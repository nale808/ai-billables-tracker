import { ipcMain, dialog } from 'electron'
import { getDb, generateId, today } from './db'
import type { Client, Matter, TimeEntry } from '../shared/types'
import fs from 'fs'
import path from 'path'

// ─── Clients ──────────────────────────────────────────────────────────────────

ipcMain.handle('clients:list', () => {
  const db = getDb()
  return db.prepare('SELECT id, name, created_at as createdAt FROM clients ORDER BY name').all()
})

ipcMain.handle('clients:create', (_e, { name }: { name: string }) => {
  const db = getDb()
  const id = generateId()
  db.prepare('INSERT INTO clients (id, name) VALUES (?, ?)').run(id, name.trim())
  return db.prepare('SELECT id, name, created_at as createdAt FROM clients WHERE id = ?').get(id) as Client
})

ipcMain.handle('clients:delete', (_e, { id }: { id: string }) => {
  getDb().prepare('DELETE FROM clients WHERE id = ?').run(id)
})

// ─── Matters ──────────────────────────────────────────────────────────────────

ipcMain.handle('matters:list', (_e, { clientId }: { clientId?: string } = {}) => {
  const db = getDb()
  const sql = `
    SELECT m.id, m.client_id as clientId, c.name as clientName,
           m.name, m.number, m.rate, m.status, m.created_at as createdAt
    FROM matters m
    JOIN clients c ON c.id = m.client_id
    ${clientId ? 'WHERE m.client_id = ?' : ''}
    ORDER BY c.name, m.name
  `
  return clientId
    ? db.prepare(sql).all(clientId)
    : db.prepare(sql).all()
})

ipcMain.handle('matters:create', (_e, { clientId, name, number, rate }: { clientId: string; name: string; number?: string; rate?: number }) => {
  const db = getDb()
  const id = generateId()
  db.prepare('INSERT INTO matters (id, client_id, name, number, rate) VALUES (?, ?, ?, ?, ?)').run(id, clientId, name.trim(), number ?? null, rate ?? null)
  return db.prepare(`
    SELECT m.id, m.client_id as clientId, c.name as clientName,
           m.name, m.number, m.rate, m.status, m.created_at as createdAt
    FROM matters m JOIN clients c ON c.id = m.client_id WHERE m.id = ?
  `).get(id) as Matter
})

ipcMain.handle('matters:update', (_e, { id, ...fields }: { id: string; name?: string; number?: string; rate?: number; status?: string }) => {
  const db = getDb()
  const allowed: Record<string, string> = { name: 'name', number: 'number', rate: 'rate', status: 'status' }
  const sets: string[] = []
  const vals: unknown[] = []
  for (const [k, col] of Object.entries(allowed)) {
    if (fields[k as keyof typeof fields] !== undefined) {
      sets.push(`${col} = ?`)
      vals.push(fields[k as keyof typeof fields])
    }
  }
  if (sets.length) db.prepare(`UPDATE matters SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id)
  return db.prepare(`
    SELECT m.id, m.client_id as clientId, c.name as clientName,
           m.name, m.number, m.rate, m.status, m.created_at as createdAt
    FROM matters m JOIN clients c ON c.id = m.client_id WHERE m.id = ?
  `).get(id) as Matter
})

ipcMain.handle('matters:delete', (_e, { id }: { id: string }) => {
  getDb().prepare('DELETE FROM matters WHERE id = ?').run(id)
})

// ─── Time entries ─────────────────────────────────────────────────────────────

const ENTRY_SELECT = `
  SELECT e.id, e.matter_id as matterId, c.name as clientName, m.name as matterName, m.number as matterNumber,
         e.date, e.description, e.hours, e.activity_ids as activityIds,
         e.source, e.status, e.edited_by_user as editedByUser, e.split_from as splitFrom,
         e.created_at as createdAt, e.updated_at as updatedAt,
         e.approved_at as approvedAt, e.exported_at as exportedAt
  FROM time_entries e
  LEFT JOIN matters m ON m.id = e.matter_id
  LEFT JOIN clients c ON c.id = m.client_id
`

function mapEntry(row: Record<string, unknown>): TimeEntry {
  return {
    ...row,
    activityIds: JSON.parse((row.activityIds as string) || '[]'),
    editedByUser: Boolean(row.editedByUser)
  } as TimeEntry
}

ipcMain.handle('entries:list', (_e, { date, matterId }: { date?: string; matterId?: string } = {}) => {
  const db = getDb()
  const wheres: string[] = []
  const vals: unknown[] = []
  if (date) { wheres.push("e.date = ?"); vals.push(date) }
  if (matterId === 'unassigned') { wheres.push("e.matter_id IS NULL") }
  else if (matterId) { wheres.push("e.matter_id = ?"); vals.push(matterId) }
  const where = wheres.length ? ' WHERE ' + wheres.join(' AND ') : ''
  const rows = db.prepare(ENTRY_SELECT + where + " AND e.status != 'dismissed' ORDER BY e.created_at DESC").all(...vals) as Record<string, unknown>[]
  return rows.map(mapEntry)
})

ipcMain.handle('entries:create', (_e, entry: Omit<TimeEntry, 'id' | 'createdAt' | 'updatedAt' | 'approvedAt' | 'exportedAt'>) => {
  const db = getDb()
  const stmt = db.prepare(`
    INSERT INTO time_entries (matter_id, date, description, hours, activity_ids, source, status, edited_by_user, split_from)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)
  const result = stmt.run(
    entry.matterId ?? null,
    entry.date || today(),
    entry.description,
    entry.hours,
    JSON.stringify(entry.activityIds || []),
    entry.source || 'manual',
    entry.status || 'draft',
    entry.editedByUser ? 1 : 0,
    entry.splitFrom ?? null
  )
  const rows = db.prepare(ENTRY_SELECT + " WHERE e.id = ?").all(result.lastInsertRowid) as Record<string, unknown>[]
  return mapEntry(rows[0])
})

ipcMain.handle('entries:update', (_e, { id, ...fields }: { id: number } & Partial<TimeEntry>) => {
  const db = getDb()
  const allowed: Record<string, string> = {
    matterId: 'matter_id', description: 'description', hours: 'hours',
    status: 'status', editedByUser: 'edited_by_user'
  }

  // Record edits for undo history
  const current = db.prepare('SELECT * FROM time_entries WHERE id = ?').get(id) as Record<string, unknown> | undefined
  if (current) {
    const editStmt = db.prepare('INSERT INTO time_entry_edits (entry_id, field_name, old_value, new_value) VALUES (?, ?, ?, ?)')
    for (const k of Object.keys(fields)) {
      const col = allowed[k]
      if (col) {
        editStmt.run(id, k, String(current[col] ?? ''), String(fields[k as keyof typeof fields] ?? ''))
      }
    }
  }

  const sets: string[] = ['updated_at = CURRENT_TIMESTAMP']
  const vals: unknown[] = []
  for (const [k, col] of Object.entries(allowed)) {
    if (fields[k as keyof typeof fields] !== undefined) {
      sets.push(`${col} = ?`)
      const val = fields[k as keyof typeof fields]
      vals.push(k === 'editedByUser' ? (val ? 1 : 0) : val)
    }
  }
  if (sets.length > 1) db.prepare(`UPDATE time_entries SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id)

  const rows = db.prepare(ENTRY_SELECT + " WHERE e.id = ?").all(id) as Record<string, unknown>[]
  return mapEntry(rows[0])
})

ipcMain.handle('entries:delete', (_e, { ids }: { ids: number[] }) => {
  const db = getDb()
  const stmt = db.prepare('DELETE FROM time_entries WHERE id = ?')
  for (const id of ids) stmt.run(id)
})

ipcMain.handle('entries:approve', (_e, { ids }: { ids: number[] }) => {
  const db = getDb()
  const stmt = db.prepare("UPDATE time_entries SET status = 'approved', approved_at = CURRENT_TIMESTAMP WHERE id = ?")
  for (const id of ids) stmt.run(id)
})

ipcMain.handle('entries:unapprove', (_e, { ids }: { ids: number[] }) => {
  const db = getDb()
  const stmt = db.prepare("UPDATE time_entries SET status = 'draft', approved_at = NULL WHERE id = ?")
  for (const id of ids) stmt.run(id)
})

ipcMain.handle('entries:export-csv', async (_e, { ids, date, dateFrom, dateTo }: { ids: number[]; date?: string; dateFrom?: string; dateTo?: string }) => {
  const db = getDb()

  let wheres: string
  let params: unknown[]

  if (ids.length) {
    wheres = `WHERE e.id IN (${ids.map(() => '?').join(',')})`
    params = ids
  } else if (dateFrom && dateTo) {
    wheres = "WHERE e.date >= ? AND e.date <= ? AND e.status != 'dismissed'"
    params = [dateFrom, dateTo]
  } else if (date) {
    wheres = "WHERE e.date = ?"
    params = [date]
  } else {
    wheres = "WHERE e.status = 'approved'"
    params = []
  }

  const rows = db.prepare(ENTRY_SELECT + ' ' + wheres + ' ORDER BY e.date ASC, e.created_at ASC').all(...params) as Record<string, unknown>[]
  const entries = rows.map(mapEntry)

  const header = 'Date,Client,Matter,Description,Hours,Rate,Amount\n'
  const lines = entries.map(e => {
    const matter = e.matterId ? (db.prepare('SELECT rate FROM matters WHERE id = ?').get(e.matterId) as { rate: number } | undefined) : undefined
    const rate = matter?.rate ?? 0
    return [
      e.date,
      `"${(e.clientName ?? '').replace(/"/g, '""')}"`,
      `"${(e.matterName ?? 'Unassigned').replace(/"/g, '""')}"`,
      `"${e.description.replace(/"/g, '""')}"`,
      e.hours.toFixed(1),
      rate.toFixed(2),
      (e.hours * rate).toFixed(2)
    ].join(',')
  }).join('\n')

  const defaultName = dateFrom && dateTo
    ? `billables-${dateFrom}-to-${dateTo}.csv`
    : `billables-${date || today()}.csv`

  const { filePath } = await dialog.showSaveDialog({
    title: 'Export Billing Entries',
    defaultPath: defaultName,
    filters: [{ name: 'CSV', extensions: ['csv'] }]
  })

  if (filePath) {
    fs.writeFileSync(filePath, header + lines, 'utf-8')
    // Mark as exported
    const stmt = db.prepare("UPDATE time_entries SET status = 'exported', exported_at = CURRENT_TIMESTAMP WHERE id = ?")
    for (const e of entries) stmt.run(e.id)
    return path.basename(filePath)
  }
  return null
})

// ─── Settings ─────────────────────────────────────────────────────────────────

ipcMain.handle('settings:get', () => {
  const db = getDb()
  const rows = db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[]
  const out: Record<string, unknown> = {}
  for (const r of rows) {
    try { out[r.key] = JSON.parse(r.value) } catch { out[r.key] = r.value }
  }
  return out
})

ipcMain.handle('settings:set', (_e, settings: Record<string, unknown>) => {
  const db = getDb()
  const stmt = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)')
  for (const [k, v] of Object.entries(settings)) {
    stmt.run(k, JSON.stringify(v))
  }
})

// ─── Activity tracking ────────────────────────────────────────────────────────

let trackingActive = false

ipcMain.handle('tracking:start', () => {
  trackingActive = true
  // TODO: start watchers (Outlook, file system, window tracker)
  console.log('[tracking] Started')
})

ipcMain.handle('tracking:stop', () => {
  trackingActive = false
  // TODO: stop all watchers
  console.log('[tracking] Stopped')
})

ipcMain.handle('tracking:status', () => trackingActive)
