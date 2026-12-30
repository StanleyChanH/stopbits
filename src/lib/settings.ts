import { useCallback } from 'react'
import { DEFAULT_CUSTOM_FRAME, type CustomFrameConfig } from '../core/protocols'
import type { ProtocolMode } from '../core/Pipeline'
import { DEFAULT_SERIAL, type SerialSettings } from '../core/types'
import type { DemoFormat } from '../transport/DemoTransport'
import { createStore } from './store'

export type Theme = 'dark' | 'light' | 'system'
export type TimestampMode = 'none' | 'abs' | 'rel' | 'delta'
export type TermMode = 'text' | 'frames' | 'hex'
export type Axis = 'A' | 'B'

export interface ChannelPref {
  color?: string
  visible?: boolean
  axis?: Axis
  scale?: number
  offset?: number
  unit?: string
  label?: string
}

export interface Macro {
  id: string
  label: string
  payload: string
  hex: boolean
}

export interface DashboardWidget {
  type: 'readout' | 'bar' | 'gauge'
  channel: string
  min?: number
  max?: number
}

export interface DashboardControl {
  id: string
  type: 'slider' | 'button'
  label: string
  template: string
  min?: number
  max?: number
  step?: number
  value?: number
}

export interface Preset {
  name: string
  serial: SerialSettings
  protocol: ProtocolMode
  regex: string
  custom: CustomFrameConfig
  demo: { format: DemoFormat; rateHz: number }
}

export interface Settings {
  v: 1
  theme: Theme
  crt: boolean
  sound: boolean
  achievements: boolean
  serial: SerialSettings
  dtrOnOpen: boolean
  protocol: ProtocolMode
  regex: string
  custom: CustomFrameConfig
  terminal: {
    showTs: TimestampMode
    wrap: boolean
    showRx: boolean
    showTx: boolean
    showSys: boolean
    maxLines: number
    mode: TermMode
  }
  scope: { spanMs: number; stats: boolean; glow: boolean }
  channelPrefs: Record<string, ChannelPref>
  macros: Macro[]
  dashboard: { widgets: DashboardWidget[]; controls: DashboardControl[] }
  presets: Preset[]
  sendHistory: string[]
  lastTransport: 'webserial' | 'demo'
  lastPortId: string | null
  demo: { format: DemoFormat; rateHz: number }
}

export const DEFAULT_SETTINGS: Settings = {
  v: 1,
  theme: 'dark',
  crt: false,
  sound: false,
  achievements: true,
  serial: { ...DEFAULT_SERIAL },
  dtrOnOpen: true,
  protocol: 'auto',
  regex: '',
  custom: structuredClone(DEFAULT_CUSTOM_FRAME),
  terminal: {
    showTs: 'rel',
    wrap: false,
    showRx: true,
    showTx: true,
    showSys: true,
    maxLines: 20000,
    mode: 'text',
  },
  scope: { spanMs: 5000, stats: false, glow: true },
  channelPrefs: {},
  macros: [
    { id: 'm1', label: 'ping', payload: 'ping', hex: false },
    { id: 'm2', label: 'AT', payload: 'AT', hex: false },
  ],
  dashboard: { widgets: [], controls: [] },
  presets: [],
  sendHistory: [],
  lastTransport: 'webserial',
  lastPortId: null,
  demo: { format: 'csv', rateHz: 100 },
}

const KEY = 'stopbits.settings.v1'

function isObject(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x)
}

/** Shallow-merge two levels deep: enough for our settings shape, safe against schema drift. */
function merge<T>(base: T, patch: unknown): T {
  if (!isObject(base) || !isObject(patch)) return (patch === undefined ? base : patch) as T
  const out: Record<string, unknown> = { ...base }
  for (const k of Object.keys(patch)) {
    const b = (base as Record<string, unknown>)[k]
    const p = patch[k]
    out[k] = isObject(b) && isObject(p) ? merge(b, p) : p
  }
  return out as T
}

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return structuredClone(DEFAULT_SETTINGS)
    const parsed: unknown = JSON.parse(raw)
    if (!isObject(parsed) || parsed.v !== 1) return structuredClone(DEFAULT_SETTINGS)
    return merge(structuredClone(DEFAULT_SETTINGS), parsed)
  } catch {
    return structuredClone(DEFAULT_SETTINGS)
  }
}

let saveTimer: ReturnType<typeof setTimeout> | null = null
function persist(s: Settings): void {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(s))
    } catch {
      /* quota or privacy mode: settings simply won't persist */
    }
  }, 200)
}

export const settingsStore = createStore<{ value: Settings }>({ value: loadSettings() })

export function getSettings(): Settings {
  return settingsStore.get().value
}

/** Deep-ish patch: nested objects are merged one level, arrays replaced. */
export function updateSettings(patch: Partial<Settings>) {
  const next = merge(settingsStore.get().value, patch)
  settingsStore.set({ value: next })
  persist(next)
}

export function useSettings(): Settings {
  return settingsStore.use('value')
}

export function useSettingsUpdater(): (patch: Partial<Settings>) => void {
  return useCallback((patch: Partial<Settings>) => updateSettings(patch), [])
}
