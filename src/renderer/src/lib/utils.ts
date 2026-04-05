import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function formatHours(h: number): string {
  return h.toFixed(1)
}

export function formatMoney(hours: number, rate: number): string {
  return '$' + (hours * rate).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })
}

export function today(): string {
  return new Date().toISOString().slice(0, 10)
}

export function formatDate(iso: string): string {
  return new Date(iso + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

// Round hours to nearest increment (6, 10, or 15 min)
export function roundHours(durationSeconds: number, incrementMinutes: 6 | 10 | 15 = 6): number {
  const incrementHours = incrementMinutes / 60
  return Math.max(incrementHours, Math.ceil((durationSeconds / 3600) / incrementHours) * incrementHours)
}

// Invoke IPC — typed helper (returns empty fallback when running in browser preview)
export async function ipc<T = unknown>(channel: string, ...args: unknown[]): Promise<T> {
  const api = (window as Window & { api?: { invoke: (ch: string, ...a: unknown[]) => Promise<T> } }).api
  if (!api?.invoke) return (Array.isArray([]) ? [] : {}) as T
  return api.invoke(channel, ...args)
}
