import React, { useEffect, useState } from 'react'
import { CheckCircle, XCircle, Loader, X, AlertTriangle, ShieldCheck } from 'lucide-react'
import { Button } from '../components/Button'
import { ipc } from '../lib/utils'
import type { AppSettings, LLMProviderType } from '../../../shared/types'

const DEFAULT_IGNORED_PROCESSES = [
  'electron.exe', 'explorer.exe', 'LockApp.exe', 'ShellHost.exe',
  'SearchHost.exe', 'StartMenuExperienceHost.exe', 'ApplicationFrameHost.exe',
  'SystemSettings.exe', 'TextInputHost.exe', 'RuntimeBroker.exe'
]

const DEFAULT_SETTINGS: AppSettings = {
  llm: { provider: 'openai', apiKey: '', model: 'gpt-4o', baseUrl: '' },
  roundingIncrement: 6,
  roundUpToTenth: true,
  defaultRate: 350,
  watchedFolders: [],
  autoStart: false,
  dailyTargetHours: 6,
  captureWindowTitle: true,
  captureScreenshots: true,
  screenshotIntervalMinutes: 5,
  windowPollIntervalSeconds: 10,
  minActivityDurationSeconds: 60,
  ignoredProcesses: DEFAULT_IGNORED_PROCESSES
}

const PROVIDER_MODELS: Record<LLMProviderType, string[]> = {
  openai:     ['gpt-4o', 'gpt-4o-mini', 'o3-mini'],
  anthropic:  ['claude-sonnet-4-6', 'claude-haiku-4-5-20251001'],
  google:     ['gemini-2.5-pro', 'gemini-2.0-flash'],
  ollama:     ['llama3.1:8b', 'llama3.1:70b', 'mistral', 'phi3'],
  openrouter: ['openai/gpt-4o', 'anthropic/claude-3-5-sonnet', 'google/gemini-pro-1.5'],
  custom:     []
}

const PROVIDER_LABELS: Record<LLMProviderType, string> = {
  openai:     'OpenAI',
  anthropic:  'Anthropic (Claude)',
  google:     'Google (Gemini)',
  ollama:     'Local (Ollama)',
  openrouter: 'OpenRouter',
  custom:     'Custom endpoint'
}

type TestStatus = 'idle' | 'testing' | 'ok' | 'error'

export function Settings() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS)
  const [saved, setSaved] = useState(false)
  const [testStatus, setTestStatus] = useState<TestStatus>('idle')
  const [testError, setTestError] = useState('')
  const [newProcess, setNewProcess] = useState('')
  const [ollamaModels, setOllamaModels] = useState<string[]>([])
  const [ollamaFetching, setOllamaFetching] = useState(false)

  useEffect(() => {
    ipc<Record<string, unknown>>('settings:get').then(raw => {
      if (raw.llm) setSettings(s => ({ ...s, ...(raw as Partial<AppSettings>), llm: { ...s.llm, ...(raw.llm as object) } }))
    })
  }, [])

  // Auto-fetch Ollama models on load if Ollama is the active provider
  useEffect(() => {
    if (settings.llm.provider === 'ollama') fetchOllamaModels(settings.llm.baseUrl, settings.llm.apiKey)
  }, [settings.llm.provider]) // eslint-disable-line react-hooks/exhaustive-deps

  async function fetchOllamaModels(baseUrl?: string, apiKey?: string) {
    setOllamaFetching(true)
    try {
      const base = (baseUrl || 'http://localhost:11434').replace(/\/$/, '')
      const headers: Record<string, string> = {}
      if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`
      const res = await fetch(`${base}/api/tags`, { headers })
      if (!res.ok) throw new Error(`Status ${res.status}`)
      const data = await res.json() as { models?: Array<{ name: string }> }
      const names = (data.models ?? []).map(m => m.name).filter(Boolean).sort()
      setOllamaModels(names)
      // Pre-select first model if current selection isn't in the list
      if (names.length > 0 && !names.includes(settings.llm.model)) {
        setLlm({ model: names[0] })
      }
    } catch {
      setOllamaModels([])
    } finally {
      setOllamaFetching(false)
    }
  }

  function setLlm(patch: Partial<AppSettings['llm']>) {
    setSettings(s => ({ ...s, llm: { ...s.llm, ...patch } }))
  }

  async function save() {
    await ipc('settings:set', settings)
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  async function testConnection() {
    setTestStatus('testing')
    setTestError('')
    try {
      // Simple test: try to list models or ping the endpoint
      const { llm } = settings
      if (llm.provider === 'ollama') {
        const headers: Record<string, string> = {}
        if (llm.apiKey) headers['Authorization'] = `Bearer ${llm.apiKey}`
        const res = await fetch(`${llm.baseUrl || 'http://localhost:11434'}/api/tags`, { headers })
        if (!res.ok) throw new Error(`Status ${res.status}`)
      } else if (llm.provider === 'openai' || llm.provider === 'custom') {
        const base = llm.baseUrl || 'https://api.openai.com/v1'
        const res = await fetch(`${base}/models`, {
          headers: { 'Authorization': `Bearer ${llm.apiKey}` }
        })
        if (!res.ok) throw new Error(`Status ${res.status}: ${await res.text()}`)
      } else if (llm.provider === 'anthropic') {
        const res = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: { 'x-api-key': llm.apiKey ?? '', 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
          body: JSON.stringify({ model: llm.model, max_tokens: 10, messages: [{ role: 'user', content: 'hi' }] })
        })
        if (!res.ok) throw new Error(`Status ${res.status}`)
      }
      setTestStatus('ok')
    } catch (err) {
      setTestStatus('error')
      setTestError(err instanceof Error ? err.message : String(err))
    }
  }

  const needsApiKey = ['openai', 'anthropic', 'google', 'openrouter', 'custom', 'ollama'].includes(settings.llm.provider)
  const needsBaseUrl = ['ollama', 'custom'].includes(settings.llm.provider)
  const isOllama = settings.llm.provider === 'ollama'
  // For Ollama, use live-fetched models; for others use the static list
  const models = isOllama ? ollamaModels : PROVIDER_MODELS[settings.llm.provider]

  return (
    <div className="flex flex-col h-full">
      <div className="px-6 py-4 border-b border-gray-200 shrink-0">
        <h2 className="text-base font-semibold text-gray-900">Settings</h2>
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-thin px-6 py-6 space-y-8">

        {/* AI Model */}
        <section>
          <h3 className="text-sm font-semibold text-gray-900 mb-3">AI Model</h3>
          <div className="space-y-3">
            <div>
              <label className="text-xs text-gray-500 block mb-1">Provider</label>
              <select
                value={settings.llm.provider}
                onChange={e => setLlm({ provider: e.target.value as LLMProviderType, model: PROVIDER_MODELS[e.target.value as LLMProviderType][0] || '' })}
                className="w-full text-sm border border-gray-200 rounded px-3 py-1.5 focus:outline-none focus:border-sage-400 bg-white cursor-pointer"
              >
                {Object.entries(PROVIDER_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>{label}</option>
                ))}
              </select>
            </div>

            {/* Privacy notice */}
            {settings.llm.provider === 'ollama' ? (
              <div className="flex items-start gap-2 rounded bg-sage-50 border border-sage-200 px-3 py-2.5 text-xs text-sage-700">
                <ShieldCheck size={13} className="shrink-0 mt-0.5" />
                <span><strong>Maximum privacy.</strong> Ollama runs locally — no data ever leaves your machine. Recommended for privileged matters.</span>
              </div>
            ) : (
              <div className="flex items-start gap-2 rounded bg-amber-50 border border-amber-200 px-3 py-2.5 text-xs text-amber-800">
                <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                <span>
                  <strong>Data leaves your machine.</strong> Window titles and screenshot content are sent to {PROVIDER_LABELS[settings.llm.provider]} for AI analysis. Review your provider's data retention policy before using with privileged matters. Mark sensitive matters as <strong>Confidential</strong> in Clients &amp; Matters to suppress AI for those files.
                </span>
              </div>
            )}

            {needsBaseUrl && (
              <div>
                <label className="text-xs text-gray-500 block mb-1">
                  {settings.llm.provider === 'ollama' ? 'Ollama URL' : 'Base URL'}
                </label>
                <input
                  value={settings.llm.baseUrl ?? ''}
                  onChange={e => setLlm({ baseUrl: e.target.value })}
                  onBlur={e => { if (isOllama) fetchOllamaModels(e.target.value, settings.llm.apiKey) }}
                  placeholder={settings.llm.provider === 'ollama' ? 'http://localhost:11434' : 'https://…'}
                  className="w-full text-sm border border-gray-200 rounded px-3 py-1.5 focus:outline-none focus:border-sage-400"
                />
              </div>
            )}

            {needsApiKey && (
              <div>
                <label className="text-xs text-gray-500 block mb-1">
                  API Key{settings.llm.provider === 'ollama' ? ' (optional)' : ''}
                </label>
                <input
                  type="password"
                  value={settings.llm.apiKey ?? ''}
                  onChange={e => setLlm({ apiKey: e.target.value })}
                  onBlur={e => { if (isOllama) fetchOllamaModels(settings.llm.baseUrl, e.target.value) }}
                  placeholder="sk-…"
                  className="w-full text-sm border border-gray-200 rounded px-3 py-1.5 focus:outline-none focus:border-sage-400 font-mono"
                />
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs text-gray-500">Model</label>
                {isOllama && (
                  <button
                    onClick={() => fetchOllamaModels(settings.llm.baseUrl, settings.llm.apiKey)}
                    disabled={ollamaFetching}
                    className="flex items-center gap-1 text-[11px] text-sage-600 hover:text-sage-700 disabled:opacity-50 cursor-pointer"
                  >
                    <Loader size={10} className={ollamaFetching ? 'animate-spin' : ''} />
                    {ollamaFetching ? 'Loading…' : 'Refresh models'}
                  </button>
                )}
              </div>
              {isOllama && ollamaFetching ? (
                <div className="w-full text-sm border border-gray-200 rounded px-3 py-1.5 text-gray-400">Loading models…</div>
              ) : models.length > 0 ? (
                <select
                  value={settings.llm.model}
                  onChange={e => setLlm({ model: e.target.value })}
                  className="w-full text-sm border border-gray-200 rounded px-3 py-1.5 focus:outline-none focus:border-sage-400 bg-white cursor-pointer"
                >
                  {models.map(m => <option key={m} value={m}>{m}</option>)}
                </select>
              ) : (
                <input
                  value={settings.llm.model}
                  onChange={e => setLlm({ model: e.target.value })}
                  placeholder={isOllama ? 'Enter model name or click Refresh models' : 'model name…'}
                  className="w-full text-sm border border-gray-200 rounded px-3 py-1.5 focus:outline-none focus:border-sage-400"
                />
              )}
              {isOllama && !ollamaFetching && models.length === 0 && (
                <p className="text-xs text-gray-400 mt-1">Could not reach Ollama. Check the URL above and click Refresh models.</p>
              )}
            </div>

            {/* Test connection */}
            <div className="flex items-center gap-3 pt-1">
              <Button variant="secondary" size="sm" onClick={testConnection} disabled={testStatus === 'testing'}>
                {testStatus === 'testing' && <Loader size={12} className="animate-spin" />}
                Test Connection
              </Button>
              {testStatus === 'ok' && <span className="flex items-center gap-1 text-xs text-sage-600"><CheckCircle size={13} /> Connected</span>}
              {testStatus === 'error' && <span className="flex items-center gap-1 text-xs text-red-500"><XCircle size={13} /> {testError}</span>}
            </div>
          </div>
        </section>

        {/* Billing defaults */}
        <section>
          <h3 className="text-sm font-semibold text-gray-900 mb-3">Billing Defaults</h3>
          <div className="space-y-3">
            <div>
              <label className="text-xs text-gray-500 block mb-1">Time rounding increment</label>
              <select
                value={settings.roundingIncrement}
                onChange={e => setSettings(s => ({ ...s, roundingIncrement: Number(e.target.value) as 6 | 10 | 15 }))}
                className="text-sm border border-gray-200 rounded px-3 py-1.5 focus:outline-none focus:border-sage-400 bg-white cursor-pointer"
              >
                <option value={6}>6 minutes (0.1 hr) - standard</option>
                <option value={10}>10 minutes (1/6 hr)</option>
                <option value={15}>15 minutes (0.25 hr)</option>
              </select>
            </div>

            <div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.roundUpToTenth ?? true}
                  onChange={e => setSettings(s => ({ ...s, roundUpToTenth: e.target.checked }))}
                  className="w-3.5 h-3.5 rounded border-gray-300 accent-sage-500 cursor-pointer"
                />
                <span className="text-sm text-gray-700">Always round up to nearest 0.1 hr</span>
              </label>
              <p className="text-xs text-gray-400 mt-0.5 ml-5">If checked, any partial 6-minute block counts as a full 0.1 hr — you never lose a minute of billed time.</p>
            </div>

            <div>
              <label className="text-xs text-gray-500 block mb-1">Default hourly rate ($)</label>
              <input
                type="number" min="0"
                value={settings.defaultRate}
                onChange={e => setSettings(s => ({ ...s, defaultRate: parseFloat(e.target.value) || 0 }))}
                className="w-32 text-sm border border-gray-200 rounded px-3 py-1.5 focus:outline-none focus:border-sage-400"
              />
            </div>

            <div>
              <label className="text-xs text-gray-500 block mb-1">Daily billable hour target</label>
              <input
                type="number" min="1" max="16" step="0.5"
                value={settings.dailyTargetHours}
                onChange={e => setSettings(s => ({ ...s, dailyTargetHours: parseFloat(e.target.value) || 6 }))}
                className="w-24 text-sm border border-gray-200 rounded px-3 py-1.5 focus:outline-none focus:border-sage-400"
              />
            </div>
          </div>
        </section>

        {/* Activity Capture */}
        <section>
          <h3 className="text-sm font-semibold text-gray-900 mb-1">Activity Capture</h3>
          <p className="text-xs text-gray-400 mb-3">AutoBiller watches what you're working on and turns it into billing entries automatically.</p>
          <div className="space-y-4">

            <div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.captureWindowTitle ?? true}
                  onChange={e => setSettings(s => ({ ...s, captureWindowTitle: e.target.checked }))}
                  className="w-3.5 h-3.5 rounded border-gray-300 accent-sage-500 cursor-pointer"
                />
                <span className="text-sm text-gray-700">Track active window</span>
              </label>
              <p className="text-xs text-gray-400 mt-0.5 ml-5">Records which app and document you have open (e.g. "Word — Smith Contract.docx").</p>
            </div>

            <div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.captureScreenshots ?? true}
                  onChange={e => setSettings(s => ({ ...s, captureScreenshots: e.target.checked }))}
                  className="w-3.5 h-3.5 rounded border-gray-300 accent-sage-500 cursor-pointer"
                />
                <span className="text-sm text-gray-700">Periodic AI screenshots</span>
              </label>
              <p className="text-xs text-gray-400 mt-0.5 ml-5">Takes a screenshot every few minutes and asks your AI to describe what you're working on. Gives richer billing descriptions. Screenshots stay on your computer.</p>
            </div>

            {(settings.captureScreenshots ?? true) && (
              <div className="ml-5">
                <label className="text-xs text-gray-500 block mb-1">Screenshot every</label>
                <div className="flex items-center gap-2">
                  <input
                    type="number" min="1" max="60"
                    value={settings.screenshotIntervalMinutes ?? 5}
                    onChange={e => setSettings(s => ({ ...s, screenshotIntervalMinutes: parseInt(e.target.value) || 5 }))}
                    className="w-16 text-sm border border-gray-200 rounded px-3 py-1.5 focus:outline-none focus:border-sage-400"
                  />
                  <span className="text-xs text-gray-500">minutes</span>
                </div>
              </div>
            )}

            <div>
              <label className="text-xs text-gray-500 block mb-1">Check active window every</label>
              <div className="flex items-center gap-2">
                <input
                  type="number" min="5" max="60"
                  value={settings.windowPollIntervalSeconds ?? 10}
                  onChange={e => setSettings(s => ({ ...s, windowPollIntervalSeconds: parseInt(e.target.value) || 10 }))}
                  className="w-16 text-sm border border-gray-200 rounded px-3 py-1.5 focus:outline-none focus:border-sage-400"
                />
                <span className="text-xs text-gray-500">seconds</span>
              </div>
              <p className="text-xs text-gray-400 mt-1">How often AutoBiller checks what you have open. 10 seconds is a good default.</p>
            </div>

            <div>
              <label className="text-xs text-gray-500 block mb-1">Only record time spent over</label>
              <div className="flex items-center gap-2">
                <input
                  type="number" min="10" max="600"
                  value={settings.minActivityDurationSeconds ?? 60}
                  onChange={e => setSettings(s => ({ ...s, minActivityDurationSeconds: parseInt(e.target.value) || 60 }))}
                  className="w-16 text-sm border border-gray-200 rounded px-3 py-1.5 focus:outline-none focus:border-sage-400"
                />
                <span className="text-xs text-gray-500">seconds in a window</span>
              </div>
              <p className="text-xs text-gray-400 mt-1">Ignores quick window switches. Set to 60s to skip anything you were in for less than a minute.</p>
            </div>

            {/* Ignored processes */}
            <div>
              <label className="text-xs text-gray-500 block mb-1">Ignored apps</label>
              <p className="text-xs text-gray-400 mb-2">Time spent in these apps is never recorded. Add the exact process name (e.g. <span className="font-mono">slack.exe</span>).</p>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {(settings.ignoredProcesses ?? DEFAULT_IGNORED_PROCESSES).map(proc => (
                  <span key={proc} className="flex items-center gap-1 text-xs bg-gray-100 text-gray-600 rounded px-2 py-0.5 font-mono">
                    {proc}
                    <button
                      onClick={() => setSettings(s => ({ ...s, ignoredProcesses: (s.ignoredProcesses ?? DEFAULT_IGNORED_PROCESSES).filter(p => p !== proc) }))}
                      className="text-gray-400 hover:text-red-500 ml-0.5"
                    >
                      <X size={10} />
                    </button>
                  </span>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  value={newProcess}
                  onChange={e => setNewProcess(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && newProcess.trim()) {
                      const proc = newProcess.trim().toLowerCase()
                      setSettings(s => ({
                        ...s,
                        ignoredProcesses: [...new Set([...(s.ignoredProcesses ?? DEFAULT_IGNORED_PROCESSES), proc])]
                      }))
                      setNewProcess('')
                    }
                  }}
                  placeholder="notepad.exe"
                  className="flex-1 text-sm border border-gray-200 rounded px-3 py-1.5 focus:outline-none focus:border-sage-400 font-mono"
                />
                <Button variant="secondary" size="sm" onClick={() => {
                  const proc = newProcess.trim().toLowerCase()
                  if (!proc) return
                  setSettings(s => ({
                    ...s,
                    ignoredProcesses: [...new Set([...(s.ignoredProcesses ?? DEFAULT_IGNORED_PROCESSES), proc])]
                  }))
                  setNewProcess('')
                }}>Add</Button>
              </div>
            </div>

            <Button variant="secondary" size="sm" onClick={async () => {
              await ipc('tracking:clear-screenshots')
            }}>
              Clear Saved Screenshots
            </Button>
          </div>
        </section>

        {/* Save */}
        <div className="flex items-center gap-3">
          <Button variant="primary" onClick={save}>Save Settings</Button>
          {saved && <span className="text-xs text-sage-600 flex items-center gap-1"><CheckCircle size={13} /> Saved</span>}
        </div>
      </div>
    </div>
  )
}
