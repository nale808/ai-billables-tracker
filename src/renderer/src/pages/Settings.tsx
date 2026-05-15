import React, { useEffect, useState } from 'react'
import { CheckCircle, XCircle, Loader } from 'lucide-react'
import { Button } from '../components/Button'
import { ipc } from '../lib/utils'
import type { AppSettings, LLMProviderType } from '../../../shared/types'

const DEFAULT_SETTINGS: AppSettings = {
  llm: { provider: 'openai', apiKey: '', model: 'gpt-4o', baseUrl: '' },
  roundingIncrement: 6,
  defaultRate: 350,
  watchedFolders: [],
  autoStart: false,
  dailyTargetHours: 6,
  captureWindowTitle: true,
  captureScreenshots: true,
  screenshotIntervalMinutes: 5,
  windowPollIntervalSeconds: 10,
  minActivityDurationSeconds: 60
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

  useEffect(() => {
    ipc<Record<string, unknown>>('settings:get').then(raw => {
      if (raw.llm) setSettings(s => ({ ...s, ...(raw as Partial<AppSettings>), llm: { ...s.llm, ...(raw.llm as object) } }))
    })
  }, [])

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
  const models = PROVIDER_MODELS[settings.llm.provider]

  return (
    <div className="flex flex-col h-full">
      <div className="px-6 py-4 border-b border-gray-200 shrink-0">
        <h2 className="text-base font-semibold text-gray-900">Settings</h2>
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-thin px-6 py-6 space-y-8 max-w-xl">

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

            {needsBaseUrl && (
              <div>
                <label className="text-xs text-gray-500 block mb-1">
                  {settings.llm.provider === 'ollama' ? 'Ollama URL' : 'Base URL'}
                </label>
                <input
                  value={settings.llm.baseUrl ?? ''}
                  onChange={e => setLlm({ baseUrl: e.target.value })}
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
                  placeholder="sk-…"
                  className="w-full text-sm border border-gray-200 rounded px-3 py-1.5 focus:outline-none focus:border-sage-400 font-mono"
                />
              </div>
            )}

            <div>
              <label className="text-xs text-gray-500 block mb-1">Model</label>
              {models.length > 0 ? (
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
                  placeholder="model name…"
                  className="w-full text-sm border border-gray-200 rounded px-3 py-1.5 focus:outline-none focus:border-sage-400"
                />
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
