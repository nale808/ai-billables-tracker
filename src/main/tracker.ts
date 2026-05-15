import { app } from 'electron'
import path from 'path'
import fs from 'fs'
import { getDb, generateId, today } from './db'
import { callVisionLLM, modelSupportsVision } from './llm'
import type { AppSettings } from '../shared/types'

const IGNORED_PROCESSES = new Set([
  'electron.exe', 'explorer.exe', 'LockApp.exe', 'ShellHost.exe',
  'SearchHost.exe', 'StartMenuExperienceHost.exe', 'ApplicationFrameHost.exe',
  'SystemSettings.exe', 'TextInputHost.exe', 'RuntimeBroker.exe'
])

// Map process names to activity types
function processToType(name: string): 'document' | 'email' | 'browser' | 'app' {
  const n = name.toLowerCase()
  if (['winword.exe', 'excel.exe', 'powerpnt.exe', 'acrord32.exe', 'acrobat.exe', 'foxitreader.exe'].includes(n)) return 'document'
  if (n === 'outlook.exe') return 'email'
  if (['chrome.exe', 'msedge.exe', 'firefox.exe', 'brave.exe'].includes(n)) return 'browser'
  return 'app'
}

interface WindowState {
  processName: string
  windowTitle: string
  url?: string
  startedAt: Date
}

interface ScreenshotResult {
  title: string
  context: string
}

export class Tracker {
  private windowPollTimer: ReturnType<typeof setInterval> | null = null
  private screenshotTimer: ReturnType<typeof setInterval> | null = null
  private currentSession: string = ''
  private currentWindow: WindowState | null = null
  private settings: AppSettings | null = null
  private lastError: string | null = null
  private screenshotCountdown: number = 0

  start(settings: AppSettings): void {
    this.settings = settings
    this.currentSession = generateId()
    this.currentWindow = null
    this.lastError = null

    this.cleanOldScreenshots()

    if (settings.captureWindowTitle) {
      const intervalMs = (settings.windowPollIntervalSeconds || 10) * 1000
      this.windowPollTimer = setInterval(() => this.pollWindow().catch(e => {
        this.lastError = String(e)
      }), intervalMs)
    }

    if (settings.captureScreenshots) {
      const intervalMs = (settings.screenshotIntervalMinutes || 5) * 60 * 1000
      this.screenshotCountdown = intervalMs
      this.screenshotTimer = setInterval(() => this.takeAndAnalyzeScreenshot().catch(e => {
        this.lastError = String(e)
      }), intervalMs)
    }

    console.log('[tracker] Started session', this.currentSession)
  }

  stop(): void {
    if (this.windowPollTimer) { clearInterval(this.windowPollTimer); this.windowPollTimer = null }
    if (this.screenshotTimer) { clearInterval(this.screenshotTimer); this.screenshotTimer = null }

    // Flush the current window before stopping
    if (this.currentWindow) {
      this.writeActivity(this.currentWindow, new Date())
      this.currentWindow = null
    }

    console.log('[tracker] Stopped session', this.currentSession)
  }

  getStatus(): { active: boolean; currentWindow: string | null; lastError: string | null } {
    return {
      active: this.windowPollTimer !== null || this.screenshotTimer !== null,
      currentWindow: this.currentWindow
        ? `${this.currentWindow.processName} — ${this.currentWindow.windowTitle}`
        : null,
      lastError: this.lastError
    }
  }

  private async pollWindow(): Promise<void> {
    // Dynamic import — active-win is ESM-only in v9+, use v8 for CJS compat
    let activeWin: () => Promise<{ title: string; owner: { name: string }; url?: string } | undefined>
    try {
      const mod = await import('active-win')
      activeWin = mod.default as typeof activeWin
    } catch {
      return
    }

    const win = await activeWin()
    if (!win) return

    const processName = win.owner.name
    if (IGNORED_PROCESSES.has(processName)) return

    const windowTitle = win.title || processName
    const url = win.url

    const isSame = this.currentWindow &&
      this.currentWindow.processName === processName &&
      this.currentWindow.windowTitle === windowTitle

    if (!isSame) {
      // Flush old window
      if (this.currentWindow) {
        this.writeActivity(this.currentWindow, new Date())
      }
      this.currentWindow = { processName, windowTitle, url, startedAt: new Date() }

      // Record observation
      const db = getDb()
      db.prepare(`
        INSERT INTO window_observations (process_name, window_title, url, observed_at, session_id)
        VALUES (?, ?, ?, ?, ?)
      `).run(processName, windowTitle, url ?? null, new Date().toISOString(), this.currentSession)
    }
  }

  private writeActivity(win: WindowState, endedAt: Date): void {
    const durationSeconds = Math.round((endedAt.getTime() - win.startedAt.getTime()) / 1000)
    const minDuration = this.settings?.minActivityDurationSeconds ?? 60
    if (durationSeconds < minDuration) return

    const db = getDb()
    const type = processToType(win.processName)
    const matterId = this.matchMatterSignals(win.windowTitle + ' ' + (win.url ?? ''))
    const metadata = JSON.stringify({
      processName: win.processName,
      windowTitle: win.windowTitle,
      url: win.url ?? null
    })

    db.prepare(`
      INSERT INTO activities (type, source, title, metadata, started_at, ended_at, duration_seconds, matter_id, classification_confidence, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')
    `).run(
      type,
      'window-tracker',
      win.windowTitle,
      metadata,
      win.startedAt.toISOString(),
      endedAt.toISOString(),
      durationSeconds,
      matterId?.matterId ?? null,
      matterId?.confidence ?? null
    )
  }

  private matchMatterSignals(text: string): { matterId: string; confidence: number } | null {
    const db = getDb()
    const signals = db.prepare('SELECT * FROM matter_signals').all() as Array<{
      matter_id: string
      signal_type: string
      signal_value: string
      confidence: number
    }>

    const scores: Record<string, number> = {}
    const lowerText = text.toLowerCase()

    for (const sig of signals) {
      const val = sig.signal_value.toLowerCase()
      let matched = false

      if (sig.signal_type === 'keyword' || sig.signal_type === 'email_address') {
        matched = lowerText.includes(val)
      } else if (sig.signal_type === 'email_domain' || sig.signal_type === 'document_pattern' || sig.signal_type === 'folder_path') {
        try { matched = new RegExp(val, 'i').test(text) } catch { matched = lowerText.includes(val) }
      } else if (sig.signal_type === 'participant') {
        matched = lowerText.includes(val)
      }

      if (matched) {
        scores[sig.matter_id] = (scores[sig.matter_id] ?? 0) + sig.confidence
      }
    }

    const entries = Object.entries(scores)
    if (entries.length === 0) return null

    const [matterId, score] = entries.reduce((a, b) => a[1] > b[1] ? a : b)
    return { matterId, confidence: Math.min(score, 1.0) }
  }

  async takeAndAnalyzeScreenshot(): Promise<void> {
    const settings = this.settings
    if (!settings) return

    let screenshotBuf: Buffer
    try {
      const screenshotDesktop = await import('screenshot-desktop')
      screenshotBuf = await screenshotDesktop.default() as Buffer
    } catch (e) {
      console.error('[tracker] screenshot-desktop failed:', e)
      return
    }

    // Save to disk
    const screenshotsDir = path.join(app.getPath('userData'), 'screenshots')
    if (!fs.existsSync(screenshotsDir)) fs.mkdirSync(screenshotsDir, { recursive: true })
    const screenshotPath = path.join(screenshotsDir, `${Date.now()}.png`)
    fs.writeFileSync(screenshotPath, screenshotBuf)

    const db = getDb()

    // Check if vision is supported
    if (!modelSupportsVision(settings.llm)) {
      db.prepare(`
        INSERT INTO screenshot_analyses (session_id, screenshot_path, llm_response, extracted_title, extracted_context)
        VALUES (?, ?, ?, ?, ?)
      `).run(this.currentSession, screenshotPath, null, null, null)
      return
    }

    const prompt = `You are a legal billing assistant. Look at this screenshot of a lawyer's desktop.
Describe what legal work is visible. Include any case names, client names, document titles, or matter references.
If nothing work-related is visible, output: {"title":"no billable activity","context":""}
Output JSON only, no markdown: {"title": string, "context": string}`

    let result: ScreenshotResult = { title: 'no billable activity', context: '' }
    let llmResponse = ''

    try {
      llmResponse = await callVisionLLM(settings.llm, screenshotBuf, prompt)
      // Strip markdown code fences if present
      const cleaned = llmResponse.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
      result = JSON.parse(cleaned) as ScreenshotResult
    } catch (e) {
      console.error('[tracker] Vision LLM failed:', e)
    }

    const matterId = result.title !== 'no billable activity'
      ? this.matchMatterSignals(result.title + ' ' + result.context)
      : null

    const analysisId = (db.prepare(`
      INSERT INTO screenshot_analyses (session_id, screenshot_path, llm_response, extracted_title, extracted_context, matter_id, confidence)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      this.currentSession,
      screenshotPath,
      llmResponse,
      result.title,
      result.context,
      matterId?.matterId ?? null,
      matterId?.confidence ?? null
    )).lastInsertRowid

    // Update the most recent pending activity with screenshot context
    if (result.title !== 'no billable activity') {
      const recentActivity = db.prepare(`
        SELECT id, metadata FROM activities
        WHERE status = 'pending' AND started_at >= ?
        ORDER BY id DESC LIMIT 1
      `).get(new Date(Date.now() - 10 * 60 * 1000).toISOString()) as { id: number; metadata: string } | undefined

      if (recentActivity) {
        let existingMeta: Record<string, unknown> = {}
        try { existingMeta = JSON.parse(recentActivity.metadata || '{}') } catch { /* ignore */ }
        const updatedMeta = JSON.stringify({ ...existingMeta, screenshotContext: result.context })

        db.prepare(`
          UPDATE activities
          SET screenshot_analysis_id = ?,
              metadata = ?,
              matter_id = COALESCE(matter_id, ?),
              classification_confidence = COALESCE(classification_confidence, ?)
          WHERE id = ?
        `).run(
          analysisId,
          updatedMeta,
          matterId?.matterId ?? null,
          matterId?.confidence ?? null,
          recentActivity.id
        )
      }
    }
  }

  async flushDayToEntries(date: string): Promise<void> {
    const db = getDb()
    const settings = this.settings
    const roundingMinutes = settings?.roundingIncrement ?? 6
    const minDuration = settings?.minActivityDurationSeconds ?? 60

    // Get all pending activities for this date
    const activities = db.prepare(`
      SELECT id, type, title, metadata, started_at, ended_at, duration_seconds,
             matter_id, classification_confidence, screenshot_analysis_id
      FROM activities
      WHERE date(started_at) = ? AND status = 'pending' AND duration_seconds >= ?
      ORDER BY started_at ASC
    `).all(date, minDuration) as Array<{
      id: number
      type: string
      title: string
      metadata: string
      started_at: string
      ended_at: string
      duration_seconds: number
      matter_id: string | null
      classification_confidence: number | null
      screenshot_analysis_id: number | null
    }>

    if (activities.length === 0) return

    // Group consecutive activities by matter within 15-min gap tolerance
    const groups: typeof activities[] = []
    let current: typeof activities = []

    for (const act of activities) {
      if (current.length === 0) {
        current.push(act)
        continue
      }

      const lastEnd = new Date(current[current.length - 1].ended_at).getTime()
      const nextStart = new Date(act.started_at).getTime()
      const gapMinutes = (nextStart - lastEnd) / 60000
      const sameMatter = current[current.length - 1].matter_id === act.matter_id

      if (gapMinutes <= 15 && sameMatter) {
        current.push(act)
      } else {
        groups.push(current)
        current = [act]
      }
    }
    if (current.length > 0) groups.push(current)

    // Create time entries for each group
    for (const group of groups) {
      const totalSeconds = group.reduce((s, a) => s + a.duration_seconds, 0)
      const rawHours = totalSeconds / 3600

      // Round up to nearest increment
      const incrementHours = roundingMinutes / 60
      const hours = Math.ceil(rawHours / incrementHours) * incrementHours

      const matterId = group[0].matter_id
      const activityIds = group.map(a => a.id)

      // Build description from screenshot contexts
      const contextParts = group
        .map(a => {
          try {
            const meta = JSON.parse(a.metadata) as Record<string, string>
            return meta.screenshotContext || a.title
          } catch {
            return a.title
          }
        })
        .filter(Boolean)
        .filter((v, i, arr) => arr.indexOf(v) === i)
        .slice(0, 3)

      const description = contextParts.join('; ')

      db.prepare(`
        INSERT INTO time_entries (matter_id, date, description, hours, activity_ids, source, status)
        VALUES (?, ?, ?, ?, ?, 'auto', 'draft')
      `).run(
        matterId ?? null,
        date,
        description,
        Math.round(hours * 10) / 10,
        JSON.stringify(activityIds)
      )

      // Mark activities as merged
      const placeholders = activityIds.map(() => '?').join(',')
      db.prepare(`UPDATE activities SET status = 'merged' WHERE id IN (${placeholders})`).run(...activityIds)
    }

    console.log(`[tracker] Flushed ${activities.length} activities → ${groups.length} entries for ${date}`)
  }

  private cleanOldScreenshots(): void {
    const screenshotsDir = path.join(app.getPath('userData'), 'screenshots')
    if (!fs.existsSync(screenshotsDir)) return

    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000
    try {
      for (const file of fs.readdirSync(screenshotsDir)) {
        const filePath = path.join(screenshotsDir, file)
        const stat = fs.statSync(filePath)
        if (stat.mtimeMs < cutoff) fs.unlinkSync(filePath)
      }
    } catch (e) {
      console.error('[tracker] Screenshot cleanup failed:', e)
    }
  }

  clearScreenshots(): void {
    const screenshotsDir = path.join(app.getPath('userData'), 'screenshots')
    if (!fs.existsSync(screenshotsDir)) return
    try {
      for (const file of fs.readdirSync(screenshotsDir)) {
        fs.unlinkSync(path.join(screenshotsDir, file))
      }
    } catch (e) {
      console.error('[tracker] Clear screenshots failed:', e)
    }
  }
}

export const tracker = new Tracker()
