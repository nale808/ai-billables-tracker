import { app } from 'electron'
import path from 'path'
import fs from 'fs'
import { getDb, generateId, today } from './db'
import { callVisionLLM, modelSupportsVision } from './llm'
import type { AppSettings } from '../shared/types'

const DEFAULT_IGNORED_PROCESSES = [
  'electron.exe', 'explorer.exe', 'LockApp.exe', 'ShellHost.exe',
  'SearchHost.exe', 'StartMenuExperienceHost.exe', 'ApplicationFrameHost.exe',
  'SystemSettings.exe', 'TextInputHost.exe', 'RuntimeBroker.exe'
]

// Map process names to activity types
function processToType(name: string): 'document' | 'email' | 'browser' | 'app' {
  const n = name.toLowerCase()
  if (['winword.exe', 'excel.exe', 'powerpnt.exe', 'acrord32.exe', 'acrobat.exe', 'foxitreader.exe'].includes(n)) return 'document'
  if (n === 'outlook.exe') return 'email'
  if (['chrome.exe', 'msedge.exe', 'firefox.exe', 'brave.exe'].includes(n)) return 'browser'
  return 'app'
}

// Friendly display name for a process
function friendlyProcessName(name: string): string {
  const map: Record<string, string> = {
    'winword.exe': 'Word',
    'excel.exe': 'Excel',
    'powerpnt.exe': 'PowerPoint',
    'acrord32.exe': 'Acrobat Reader',
    'acrobat.exe': 'Acrobat',
    'foxitreader.exe': 'Foxit Reader',
    'outlook.exe': 'Outlook',
    'chrome.exe': 'Chrome',
    'msedge.exe': 'Edge',
    'firefox.exe': 'Firefox',
    'brave.exe': 'Brave',
    'claude.exe': 'Claude',
    'teams.exe': 'Teams',
    'slack.exe': 'Slack',
    'zoom.exe': 'Zoom',
    'code.exe': 'VS Code',
    'notepad.exe': 'Notepad',
    'notepad++.exe': 'Notepad++',
  }
  return map[name.toLowerCase()] ?? name.replace(/\.exe$/i, '')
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

const LIVE_FLUSH_INTERVAL_MS = 6 * 60 * 1000   // 6 min = 0.1 hr

export class Tracker {
  private windowPollTimer: ReturnType<typeof setInterval> | null = null
  private screenshotTimer: ReturnType<typeof setInterval> | null = null
  private liveFlushTimer: ReturnType<typeof setInterval> | null = null
  private currentSession: string = ''
  private currentWindow: WindowState | null = null
  private settings: AppSettings | null = null
  private lastError: string | null = null
  private screenshotCountdown: number = 0
  // Maps (matterId | '__none__') → time_entry DB id for live entries
  private liveEntryIds = new Map<string, number>()

  start(settings: AppSettings): void {
    this.settings = settings
    this.currentSession = generateId()
    this.currentWindow = null
    this.lastError = null
    this.liveEntryIds = new Map()

    // Delete any draft live entries left over from a previous session today
    // so stale "Tracking in progress…" entries never survive a restart
    try {
      getDb().prepare(`DELETE FROM time_entries WHERE source = 'live' AND status = 'draft' AND date = ?`).run(today())
    } catch { /* db may not be ready in tests */ }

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

    // Live entry flush — runs immediately then every 6 min
    this.liveFlushTimer = setInterval(() => this.liveFlush().catch(e => {
      this.lastError = String(e)
    }), LIVE_FLUSH_INTERVAL_MS)
    // First flush after a short delay so the first window is captured
    setTimeout(() => this.liveFlush().catch(() => { /* ignore */ }), 5000)

    console.log('[tracker] Started session', this.currentSession)
  }

  stop(): void {
    if (this.windowPollTimer) { clearInterval(this.windowPollTimer); this.windowPollTimer = null }
    if (this.screenshotTimer) { clearInterval(this.screenshotTimer); this.screenshotTimer = null }
    if (this.liveFlushTimer) { clearInterval(this.liveFlushTimer); this.liveFlushTimer = null }

    // Flush the current window before stopping
    if (this.currentWindow) {
      this.writeActivity(this.currentWindow, new Date())
      this.currentWindow = null
    }

    this.liveEntryIds = new Map()
    console.log('[tracker] Stopped session', this.currentSession)
  }

  getStatus(): { active: boolean; currentWindow: string | null; currentMatterId: string | null; lastError: string | null } {
    const matched = this.currentWindow
      ? this.matchMatterSignals(this.currentWindow.windowTitle + ' ' + (this.currentWindow.url ?? ''))
      : null
    return {
      active: this.windowPollTimer !== null || this.screenshotTimer !== null || this.liveFlushTimer !== null,
      currentWindow: this.currentWindow
        ? Tracker.formatWindowLabel(this.currentWindow.processName, this.currentWindow.windowTitle)
        : null,
      currentMatterId: matched?.matterId ?? null,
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
    const windowTitle = win.title || processName
    const url = win.url

    // Switching to an ignored process (e.g. AutoBiller itself, Explorer):
    // still flush the previous window so its time is counted, but don't start
    // tracking the ignored window.
    const ignoredSet = new Set(
      (this.settings?.ignoredProcesses ?? DEFAULT_IGNORED_PROCESSES).map(p => p.toLowerCase())
    )
    if (ignoredSet.has(processName.toLowerCase())) {
      if (this.currentWindow) {
        this.writeActivity(this.currentWindow, new Date())
        this.currentWindow = null
        this.liveFlush().catch(e => { this.lastError = String(e) })
      }
      return
    }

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

      // Immediately update live entries so the timesheet reflects the switch
      this.liveFlush().catch(e => { this.lastError = String(e) })
    }
  }

  private writeActivity(win: WindowState, endedAt: Date): void {
    const durationSeconds = Math.round((endedAt.getTime() - win.startedAt.getTime()) / 1000)
    const minDuration = this.settings?.minActivityDurationSeconds ?? 60
    if (durationSeconds < minDuration) return

    const db = getDb()
    const type = processToType(win.processName)
    const matterId = this.matchMatterSignals(win.windowTitle + ' ' + (win.url ?? ''))
    const friendlyTitle = Tracker.formatWindowLabel(win.processName, win.windowTitle)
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
      friendlyTitle,
      metadata,
      win.startedAt.toISOString(),
      endedAt.toISOString(),
      durationSeconds,
      matterId?.matterId ?? null,
      matterId?.confidence ?? null
    )
  }

  private isMatterConfidential(matterId: string | null): boolean {
    if (!matterId) return false
    const db = getDb()
    const row = db.prepare('SELECT confidential FROM matters WHERE id = ?').get(matterId) as { confidential: number } | undefined
    return (row?.confidential ?? 0) === 1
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

    // Skip AI analysis if the current window is matched to a confidential matter
    const currentMatterId = this.currentWindow
      ? this.matchMatterSignals(this.currentWindow.windowTitle + ' ' + (this.currentWindow.url ?? ''))?.matterId ?? null
      : null
    if (this.isMatterConfidential(currentMatterId)) {
      console.log('[tracker] Screenshot suppressed — confidential matter')
      return
    }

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

  /** Formats a process + window title into a friendly single string */
  private static formatWindowLabel(processName: string, windowTitle: string): string {
    const appLabel = friendlyProcessName(processName)
    const titleClean = windowTitle?.trim()
    // Avoid "Chrome · Chrome" when title matches the friendly app name
    if (!titleClean || titleClean === processName || titleClean === appLabel) return appLabel
    return `${appLabel} · ${titleClean}`
  }

  /**
   * Builds a description for a live entry.
   * matterId: the legal matter (or null for unassigned)
   * processName: when non-null, restrict to this specific app (unassigned entries are per-app)
   * date: today's date string
   */
  private buildLiveDescription(matterId: string | null, processName: string | null, date: string): string {
    const db = getDb()
    const seen = new Set<string>()
    const titles: string[] = []

    const addTitle = (t: string) => {
      const clean = t?.trim()
      if (clean && !seen.has(clean) && titles.length < 3) { seen.add(clean); titles.push(clean) }
    }

    // 1. Current open window — highest priority
    if (this.currentWindow) {
      const matched = this.matchMatterSignals(
        this.currentWindow.windowTitle + ' ' + (this.currentWindow.url ?? '')
      )
      const windowMatter = matched?.matterId ?? null
      const windowProcess = this.currentWindow.processName
      const matchesMatter = windowMatter === matterId
      // For unassigned entries, also require the process to match
      const matchesProcess = matterId !== null || processName === null || windowProcess === processName
      if (matchesMatter && matchesProcess) {
        addTitle(Tracker.formatWindowLabel(windowProcess, this.currentWindow.windowTitle))
      }
    }

    // 2. Persisted pending activities — filter by process when unassigned
    const actRows = matterId !== null
      ? db.prepare(`
          SELECT title FROM activities
          WHERE date(started_at) = ? AND status = 'pending' AND matter_id IS ?
          ORDER BY started_at DESC LIMIT 5
        `).all(date, matterId) as Array<{ title: string }>
      : db.prepare(`
          SELECT title FROM activities
          WHERE date(started_at) = ? AND status = 'pending' AND matter_id IS NULL
            AND json_extract(metadata, '$.processName') = ?
          ORDER BY started_at DESC LIMIT 5
        `).all(date, processName) as Array<{ title: string }>

    for (const { title } of actRows) addTitle(title)

    // 3. Fall back to recent window_observations for this process
    if (titles.length === 0) {
      const obsRows = processName
        ? db.prepare(`
            SELECT process_name, window_title FROM window_observations
            WHERE session_id = ? AND process_name = ? ORDER BY observed_at DESC LIMIT 5
          `).all(this.currentSession, processName) as Array<{ process_name: string; window_title: string }>
        : db.prepare(`
            SELECT process_name, window_title FROM window_observations
            WHERE session_id = ? ORDER BY observed_at DESC LIMIT 5
          `).all(this.currentSession) as Array<{ process_name: string; window_title: string }>
      for (const obs of obsRows) {
        addTitle(Tracker.formatWindowLabel(obs.process_name, obs.window_title))
      }
    }

    return titles.slice(0, 2).join(' · ') || 'Working…'
  }

  /** Called every 6 min while tracking — creates/updates lightweight "live" time entries */
  private async liveFlush(): Promise<void> {
    const settings = this.settings
    if (!settings) return
    const db = getDb()
    const date = today()
    const minDuration = settings.minActivityDurationSeconds ?? 60

    // Group by (matter_id, process_name).
    // Assigned matters: process_name is NULL (all apps for that matter merge into one entry).
    // Unassigned:       process_name is set   (each app gets its own entry).
    const rows = db.prepare(`
      SELECT
        matter_id,
        CASE WHEN matter_id IS NULL THEN json_extract(metadata, '$.processName') ELSE NULL END AS process_name,
        SUM(duration_seconds) AS total_seconds
      FROM activities
      WHERE date(started_at) = ? AND status = 'pending'
      GROUP BY matter_id,
               CASE WHEN matter_id IS NULL THEN json_extract(metadata, '$.processName') ELSE NULL END
    `).all(date) as Array<{ matter_id: string | null; process_name: string | null; total_seconds: number }>

    // Map: compound key → { matterId, processName, seconds }
    const groups = new Map<string, { matterId: string | null; processName: string | null; seconds: number }>()
    for (const row of rows) {
      const key = `${row.matter_id ?? 'null'}::${row.process_name ?? ''}`
      groups.set(key, { matterId: row.matter_id, processName: row.process_name, seconds: row.total_seconds })
    }

    // Add elapsed time for the currently-open window
    if (this.currentWindow) {
      const elapsedSeconds = Math.round((Date.now() - this.currentWindow.startedAt.getTime()) / 1000)
      if (elapsedSeconds >= minDuration) {
        const matched = this.matchMatterSignals(
          this.currentWindow.windowTitle + ' ' + (this.currentWindow.url ?? '')
        )
        const matterId = matched?.matterId ?? null
        const processName = matterId === null ? this.currentWindow.processName : null
        const key = `${matterId ?? 'null'}::${processName ?? ''}`
        const existing = groups.get(key)
        if (existing) {
          existing.seconds += elapsedSeconds
        } else {
          groups.set(key, { matterId, processName, seconds: elapsedSeconds })
        }
      }
    }

    if (groups.size === 0) return

    for (const [mapKey, { matterId, processName, seconds }] of groups) {
      const rawHours = seconds / 3600
      let hours: number
      if (settings.roundUpToTenth) {
        hours = Math.ceil(rawHours * 10) / 10
      } else {
        const incHours = (settings.roundingIncrement ?? 6) / 60
        hours = Math.ceil(rawHours / incHours) * incHours
      }
      hours = Math.max(0.1, Math.round(hours * 10) / 10)

      const existingId = this.liveEntryIds.get(mapKey)
      const isConfidential = this.isMatterConfidential(matterId)
      const description = isConfidential
        ? 'Confidential matter — description withheld'
        : this.buildLiveDescription(matterId, processName, date)

      if (existingId) {
        db.prepare(`
          UPDATE time_entries
          SET hours = ?, description = ?, updated_at = CURRENT_TIMESTAMP
          WHERE id = ? AND source = 'live'
        `).run(hours, description, existingId)
      } else {
        const result = db.prepare(`
          INSERT INTO time_entries (matter_id, date, description, hours, activity_ids, source, status)
          VALUES (?, ?, ?, ?, '[]', 'live', 'draft')
        `).run(matterId ?? null, date, description, hours)
        this.liveEntryIds.set(mapKey, Number(result.lastInsertRowid))
      }
    }

    console.log(`[tracker] Live flush: ${groups.size} group(s) updated`)
  }

  async flushDayToEntries(date: string): Promise<void> {
    const db = getDb()
    const settings = this.settings
    const roundingMinutes = settings?.roundingIncrement ?? 6
    const minDuration = settings?.minActivityDurationSeconds ?? 60

    // Remove any still-draft live entries — we'll replace them with proper auto entries below
    const liveIds = [...this.liveEntryIds.values()]
    if (liveIds.length > 0) {
      const placeholders = liveIds.map(() => '?').join(',')
      db.prepare(`DELETE FROM time_entries WHERE id IN (${placeholders}) AND source = 'live' AND status = 'draft'`)
        .run(...liveIds)
    }
    this.liveEntryIds = new Map()

    // Get all pending activities for this date
    const activities = db.prepare(`
      SELECT id, type, title, metadata, started_at, ended_at, duration_seconds,
             matter_id, classification_confidence, screenshot_analysis_id,
             json_extract(metadata, '$.processName') AS process_name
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
      process_name: string | null
    }>

    if (activities.length === 0) return

    // Group consecutive activities by (matter_id, process_name) within 15-min gap.
    // Assigned matters: process_name is ignored (all apps for that matter merge).
    // Unassigned:       process_name must match (each app stays separate).
    const groups: typeof activities[] = []
    let current: typeof activities = []

    const groupKey = (act: (typeof activities)[0]) =>
      act.matter_id !== null
        ? `matter::${act.matter_id}`
        : `none::${act.process_name ?? ''}`

    for (const act of activities) {
      if (current.length === 0) {
        current.push(act)
        continue
      }

      const lastAct = current[current.length - 1]
      const lastEnd = new Date(lastAct.ended_at).getTime()
      const nextStart = new Date(act.started_at).getTime()
      const gapMinutes = (nextStart - lastEnd) / 60000
      const sameGroup = groupKey(lastAct) === groupKey(act)

      if (gapMinutes <= 15 && sameGroup) {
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

      // Round up to nearest increment (or nearest 0.1 if roundUpToTenth is enabled)
      let hours: number
      if (settings?.roundUpToTenth) {
        hours = Math.ceil(rawHours * 10) / 10
      } else {
        const incrementHours = roundingMinutes / 60
        hours = Math.ceil(rawHours / incrementHours) * incrementHours
      }

      const matterId = group[0].matter_id
      const activityIds = group.map(a => a.id)

      // Build description from screenshot contexts and titles (deduplicated)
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

      const isConfidential = this.isMatterConfidential(matterId)
      const description = isConfidential
        ? 'Confidential matter — description withheld'
        : contextParts.join('; ')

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
