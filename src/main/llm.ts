import type { LLMConfig } from '../shared/types'

const VISION_CAPABLE_MODELS = new Set([
  'gpt-4o', 'gpt-4o-mini', 'gpt-4-turbo', 'gpt-4-vision-preview',
  'claude-sonnet-4-6', 'claude-sonnet-4-5', 'claude-opus-4-5',
  'claude-haiku-4-5-20251001',
  'gemini-2.5-pro', 'gemini-2.0-flash',
])

export function modelSupportsVision(config: LLMConfig): boolean {
  if (config.provider === 'ollama') return false
  if (config.provider === 'openrouter') return true
  return VISION_CAPABLE_MODELS.has(config.model)
}

export async function callLLM(config: LLMConfig, prompt: string): Promise<string> {
  if (config.provider === 'anthropic') {
    return callAnthropic(config, [{ role: 'user', content: prompt }])
  }
  if (config.provider === 'google') {
    return callGoogle(config, prompt)
  }
  // OpenAI-compatible (openai, ollama, openrouter, custom)
  return callOpenAICompat(config, [{ role: 'user', content: prompt }])
}

export async function callVisionLLM(config: LLMConfig, imageBuffer: Buffer, prompt: string): Promise<string> {
  if (!modelSupportsVision(config)) {
    throw new Error('vision_not_supported')
  }

  const base64 = imageBuffer.toString('base64')

  if (config.provider === 'anthropic') {
    return callAnthropic(config, [{
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/png', data: base64 } },
        { type: 'text', text: prompt }
      ]
    }])
  }

  if (config.provider === 'google') {
    return callGoogleVision(config, base64, prompt)
  }

  // OpenAI-compatible vision
  return callOpenAICompat(config, [{
    role: 'user',
    content: [
      { type: 'image_url', image_url: { url: `data:image/png;base64,${base64}` } },
      { type: 'text', text: prompt }
    ]
  }])
}

async function callOpenAICompat(config: LLMConfig, messages: unknown[]): Promise<string> {
  const base = config.provider === 'ollama'
    ? (config.baseUrl || 'http://localhost:11434') + '/v1'
    : config.provider === 'openrouter'
    ? 'https://openrouter.ai/api/v1'
    : config.provider === 'custom'
    ? (config.baseUrl || 'https://api.openai.com/v1')
    : 'https://api.openai.com/v1'

  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (config.apiKey) headers['Authorization'] = `Bearer ${config.apiKey}`

  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ model: config.model, messages, max_tokens: 512, temperature: 0.3 })
  })

  if (!res.ok) throw new Error(`LLM API error ${res.status}: ${await res.text()}`)
  const json = await res.json() as { choices: Array<{ message: { content: string } }> }
  return json.choices[0]?.message?.content?.trim() ?? ''
}

async function callAnthropic(config: LLMConfig, messages: unknown[]): Promise<string> {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': config.apiKey ?? '',
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json'
    },
    body: JSON.stringify({ model: config.model, max_tokens: 512, messages })
  })

  if (!res.ok) throw new Error(`Anthropic API error ${res.status}: ${await res.text()}`)
  const json = await res.json() as { content: Array<{ type: string; text: string }> }
  return json.content.find(c => c.type === 'text')?.text?.trim() ?? ''
}

async function callGoogle(config: LLMConfig, prompt: string): Promise<string> {
  const model = config.model || 'gemini-2.0-flash'
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${config.apiKey}`

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { maxOutputTokens: 512, temperature: 0.3 } })
  })

  if (!res.ok) throw new Error(`Google API error ${res.status}: ${await res.text()}`)
  const json = await res.json() as { candidates: Array<{ content: { parts: Array<{ text: string }> } }> }
  return json.candidates[0]?.content?.parts[0]?.text?.trim() ?? ''
}

async function callGoogleVision(config: LLMConfig, base64: string, prompt: string): Promise<string> {
  const model = config.model || 'gemini-2.0-flash'
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${config.apiKey}`

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{
        parts: [
          { inline_data: { mime_type: 'image/png', data: base64 } },
          { text: prompt }
        ]
      }],
      generationConfig: { maxOutputTokens: 512, temperature: 0.3 }
    })
  })

  if (!res.ok) throw new Error(`Google Vision API error ${res.status}: ${await res.text()}`)
  const json = await res.json() as { candidates: Array<{ content: { parts: Array<{ text: string }> } }> }
  return json.candidates[0]?.content?.parts[0]?.text?.trim() ?? ''
}

export function buildDescriptionPrompt(opts: {
  hours: number
  matterName?: string
  clientName?: string
  contextLines: string[]
  isManual: boolean
}): string {
  const matterLine = opts.clientName && opts.matterName
    ? `Matter: ${opts.clientName} / ${opts.matterName}`
    : opts.matterName
    ? `Matter: ${opts.matterName}`
    : 'Matter: Unassigned'

  const contextSection = opts.contextLines.length > 0
    ? opts.contextLines.join('\n')
    : opts.isManual
    ? 'Manual entry — no auto-capture context available.'
    : 'No activity context available.'

  return `You are a legal billing assistant. Write a professional billing entry description.

${matterLine}
Hours: ${opts.hours.toFixed(1)}
Activity context:
${contextSection}

Rules:
- Use past tense active voice: "Reviewed...", "Drafted...", "Conferred...", "Analyzed...", "Researched..."
- Be specific based on the context provided
- 1-2 sentences, under 120 characters total
- Do not invent facts not present in the context
- If context is minimal, use a generic but appropriate legal billing phrase
- Output only the description text, no explanation, no quotes

Description:`
}
