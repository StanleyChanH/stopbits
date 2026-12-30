/*
 * Session: the main-thread controller. Wires a Transport to the ingest worker, keeps the
 * low-frequency UI state in a store (≤ 4 Hz) and the high-frequency snapshot in `live`
 * (read by canvases inside requestAnimationFrame — never React state).
 */
import type {
  Snapshot,
  ChannelInfo,
  Counters,
  Detection,
  PortInfo,
  Signals,
  TerminalLine,
  Transport,
  TransportError,
  TransportStatus,
} from '../core/types'
import type { PipelineOptions, ProtocolMode } from '../core/Pipeline'
import type { ViewMode } from '../worker/pipeline.worker'
import { PipelineClient } from '../worker/client'
import { DemoTransport, type DemoFormat } from '../transport/DemoTransport'
import { WebSerialTransport } from '../transport/WebSerialTransport'
import { AchievementTracker } from '../fun/achievements'
import { Geiger } from '../fun/geiger'
import { getSettings, updateSettings, type Preset } from './settings'
import { parsePresetFile } from './presets'
import { createStore } from './store'
import type { I18nKey } from '../i18n/en'

export interface Toast {
  id: number
  kind: 'error' | 'info' | 'achievement'
  key?: I18nKey
  params?: Record<string, string | number>
  detail?: string
  ach?: string
}

export interface UiState {
  status: TransportStatus
  transportId: 'webserial' | 'demo'
  ports: PortInfo[]
  selectedPort: string | null
  signals: Signals
  rxRate: number
  txRate: number
  framesRate: number
  rateHistory: number[]
  counters: Counters
  detection: Detection
  channels: ChannelInfo[]
  error: { reason: string; detail: string } | null
  toasts: Toast[]
  connectedAt: number | null
}

/** High-frequency, mutable on purpose. Canvas views read it per frame. */
export interface LiveState {
  snapshot: Snapshot | null
  version: number
}

const ZERO: Counters = {
  rxBytes: 0,
  txBytes: 0,
  frames: 0,
  badFrames: 0,
  foldedLines: 0,
  ringOverflow: 0,
  truncatedLines: 0,
}
const ZERO_DETECTION: Detection = { mode: 'auto', locked: null, scores: {} }
/** Size of the worker's raw capture ring; surfaced by the status bar. */
export const PIPELINE_RAW_BYTES = 16 * 1024 * 1024

export class Session {
  readonly ui = createStore<UiState>({
    status: 'closed',
    transportId: getSettings().lastTransport,
    ports: [],
    selectedPort: null,
    signals: { dataTerminalReady: false, requestToSend: false, break: false },
    rxRate: 0,
    txRate: 0,
    framesRate: 0,
    rateHistory: [],
    counters: ZERO,
    detection: ZERO_DETECTION,
    channels: [],
    error: null,
    toasts: [],
    connectedAt: null,
  })

  readonly live: LiveState = { snapshot: null, version: 0 }
  readonly pipeline = new PipelineClient()
  readonly achievements: AchievementTracker
  readonly geiger = new Geiger()
  transport: Transport

  /** Terminal rows as they arrive; set by the terminal view. */
  onLines: ((lines: TerminalLine[], folded: number) => void) | null = null
  /** Every snapshot, right after it lands; set by views that need per-snapshot data (raw tail). */
  onSnapshot: ((snap: Snapshot) => void) | null = null
  /** Called after clear() so views can drop their own buffers. */
  onClear: (() => void) | null = null

  private toastId = 0
  private rateTimer: ReturnType<typeof setInterval> | null = null
  private pulseTimer: ReturnType<typeof setInterval> | null = null
  private signalsTimer: ReturnType<typeof setInterval> | null = null
  private last = { t: 0, rx: 0, tx: 0, frames: 0 }
  private lastFrames = 0
  private rxWindow = 0
  private toastTimers = new Map<number, ReturnType<typeof setTimeout>>()

  constructor() {
    this.achievements = new AchievementTracker((id) => this.toast({ kind: 'achievement', ach: id }))
    this.achievements.setEnabled(getSettings().achievements)
    this.transport = this.makeTransport(getSettings().lastTransport)
    this.pipeline.onSnapshot = (snap) => this.handleSnapshot(snap)
    this.applyPipelineConfig()
    this.setView({
      mode: 'rolling',
      spanMs: getSettings().scope.spanMs,
      buckets: 1000,
      visible: null,
    })
  }

  // ---- Transport ----------------------------------------------------------------

  private makeTransport(id: 'webserial' | 'demo'): Transport {
    if (id === 'demo') {
      const s = getSettings()
      const demo = new DemoTransport({
        onData: (bytes) => this.onData(bytes),
        onStatus: (status) => this.ui.set({ status }),
        onSignals: (signals) => this.ui.set({ signals }),
        onError: (e) => this.handleError(e),
        onPortsChanged: () => void this.refreshPorts(),
      })
      demo.format = s.demo.format
      demo.rateHz = s.demo.rateHz
      return demo
    }
    return new WebSerialTransport({
      onData: (bytes) => this.onData(bytes),
      onStatus: (status) => this.ui.set({ status }),
      onError: (e) => this.handleError(e),
      onPortsChanged: () => void this.refreshPorts(),
    })
  }

  get isDemo(): boolean {
    return this.ui.get().transportId === 'demo'
  }

  async setTransport(id: 'webserial' | 'demo'): Promise<void> {
    if (this.ui.get().transportId === id) return
    if (this.ui.get().status !== 'closed') await this.disconnect()
    this.transport.dispose()
    this.ui.set({ transportId: id, ports: [], selectedPort: null, error: null })
    updateSettings({ lastTransport: id })
    this.transport = this.makeTransport(id)
    await this.refreshPorts()
  }

  async refreshPorts(): Promise<void> {
    const ports = await this.transport.listPorts()
    const current = this.ui.get().selectedPort
    const preferred = current ?? getSettings().lastPortId
    const selectedPort = ports.some((p) => p.id === preferred) ? preferred : (ports[0]?.id ?? null)
    this.ui.set({ ports, selectedPort })
  }

  async addPort(): Promise<void> {
    const p = await this.transport.requestPort()
    if (p) {
      this.ui.set({ selectedPort: p.id, error: null })
      updateSettings({ lastPortId: p.id })
      await this.refreshPorts()
    }
  }

  selectPort(id: string): void {
    this.ui.set({ selectedPort: id, error: null })
    updateSettings({ lastPortId: id })
  }

  async connect(): Promise<void> {
    const s = getSettings()
    this.ui.set({ error: null })
    if (this.isDemo) {
      const demo = this.transport as DemoTransport
      demo.format = s.demo.format
      demo.rateHz = s.demo.rateHz
    } else {
      const id = this.ui.get().selectedPort
      if (!id) {
        this.toast({ kind: 'error', key: 'err.noPort' })
        return
      }
      this.transport.selectPort(id)
    }
    try {
      await this.transport.open(s.serial, {
        dataTerminalReady: s.dtrOnOpen,
        requestToSend: s.dtrOnOpen,
      })
    } catch (e) {
      this.handleError(e as TransportError)
      return
    }
    this.last = { t: performance.now(), rx: 0, tx: 0, frames: 0 }
    this.lastFrames = 0
    this.ui.set({ connectedAt: performance.now(), status: 'open', error: null })
    const label = this.isDemo
      ? 'simulator'
      : (this.ui.get().ports.find((p) => p.id === this.ui.get().selectedPort)?.label ?? 'port')
    const p = s.serial.parity[0].toUpperCase()
    this.pipeline.sys(
      `▶ open ${label} @ ${s.serial.baudRate} ${s.serial.dataBits}${p}${s.serial.stopBits}`,
      performance.now(),
    )
    this.achievements.onConnect(this.isDemo)
    this.startTimers()
  }

  async disconnect(): Promise<void> {
    this.stopTimers()
    await this.transport.close()
    this.ui.set({ status: 'closed', rxRate: 0, txRate: 0, framesRate: 0 })
    this.pipeline.sys('■ closed', performance.now())
    this.achievements.onDisconnect()
    this.setPulse(0)
  }

  async setSignals(patch: Partial<Signals>): Promise<void> {
    await this.transport.setSignals(patch)
    this.ui.set({ signals: await this.transport.getSignals() })
  }

  async touch1200(): Promise<void> {
    try {
      if (this.ui.get().status !== 'closed') await this.disconnect()
      await this.transport.touch1200()
      this.pipeline.sys('↯ 1200 bps touch — bootloader', performance.now())
    } catch (e) {
      this.handleError(e as TransportError)
    }
  }

  async forgetPort(): Promise<void> {
    await this.transport.forget()
    updateSettings({ lastPortId: null })
    await this.refreshPorts()
  }

  // ---- Data path ------------------------------------------------------------------

  private onData(bytes: Uint8Array): void {
    this.pipeline.pushRx(bytes, performance.now())
    this.rxWindow += bytes.byteLength
  }

  private handleSnapshot(snap: Snapshot): void {
    this.live.snapshot = snap
    this.live.version++
    if (snap.lines.length || snap.foldedLines) this.onLines?.(snap.lines, snap.foldedLines)
    this.onSnapshot?.(snap)
    const frames = snap.counters.frames - this.lastFrames
    this.lastFrames = snap.counters.frames
    this.geiger.feed(frames)
  }

  private handleError(e: TransportError): void {
    const message = { reason: e.reason, detail: e.message }
    this.ui.set({ error: message })
    this.toast({ kind: 'error', key: ERROR_KEY[e.reason] ?? 'err.unknown', detail: e.message })
    this.pipeline.sys(`⚠ ${e.message}`, performance.now())
    if (this.ui.get().status !== 'open') this.stopTimers()
  }

  private startTimers(): void {
    this.stopTimers()
    this.rateTimer = setInterval(() => this.tickRates(), 250)
    this.pulseTimer = setInterval(() => this.tickPulse(), 100)
    this.signalsTimer = setInterval(() => void this.tickSignals(), 250)
    this.tickSignals()
  }

  private stopTimers(): void {
    for (const t of [this.rateTimer, this.pulseTimer, this.signalsTimer]) if (t) clearInterval(t)
    this.rateTimer = this.pulseTimer = this.signalsTimer = null
  }

  private tickRates(): void {
    const snap = this.live.snapshot
    if (!snap) return
    const now = performance.now()
    const dt = Math.max(1, now - this.last.t) / 1000
    const c = snap.counters
    const rxRate = Math.max(0, (c.rxBytes - this.last.rx) / dt)
    const txRate = Math.max(0, (c.txBytes - this.last.tx) / dt)
    const framesRate = Math.max(0, (c.frames - this.last.frames) / dt)
    this.last = { t: now, rx: c.rxBytes, tx: c.txBytes, frames: c.frames }
    const hist = [...this.ui.get().rateHistory.slice(-79), rxRate]
    this.ui.set({
      rxRate,
      txRate,
      framesRate,
      rateHistory: hist,
      counters: snap.counters,
      detection: snap.detection,
      channels: snap.channels,
    })
    this.achievements.onSnapshot(snap, rxRate)
  }

  private tickPulse(): void {
    // Brightness follows the log of the receive rate: 50 B/s is a faint glow, 1 MB/s is full.
    const r = this.ui.get().rxRate
    this.setPulse(
      r <= 0
        ? 0
        : Math.min(1, (Math.log10(1 + r / 50) / Math.log10(1 + (1024 * 1024) / 50)) * 1.15),
    )
  }

  private setPulse(v: number): void {
    document.documentElement.style.setProperty('--pulse-rx', v.toFixed(3))
  }

  private async tickSignals(): Promise<void> {
    if (this.ui.get().status !== 'open') return
    this.ui.set({ signals: await this.transport.getSignals() })
  }

  // ---- Sending ------------------------------------------------------------------------

  async sendText(text: string, ending: string, hex = false): Promise<boolean> {
    let bytes: Uint8Array
    if (hex) {
      const parsed = parseHex(text)
      if (!parsed) {
        this.toast({ kind: 'error', key: 'send.invalidHex' })
        return false
      }
      bytes = parsed
    } else {
      bytes = new TextEncoder().encode(text + ending)
    }
    if (!text.trim()) return false
    const s = getSettings()
    const hist = [text, ...s.sendHistory.filter((h) => h !== text)].slice(0, 50)
    updateSettings({ sendHistory: hist })
    return this.sendBytes(bytes, hex)
  }

  async sendBytes(bytes: Uint8Array, hex = false): Promise<boolean> {
    if (this.ui.get().status !== 'open') {
      this.toast({ kind: 'error', key: 'err.cannotWrite' })
      return false
    }
    this.pipeline.pushTx(bytes, performance.now())
    this.achievements.onSend(hex)
    try {
      await this.transport.write(bytes)
      return true
    } catch (e) {
      this.handleError(e as TransportError)
      return false
    }
  }

  // ---- Pipeline configuration ------------------------------------------------------------

  applyPipelineConfig(): void {
    const s = getSettings()
    const opts: Partial<PipelineOptions> = {
      protocol: s.protocol,
      regex: s.regex,
      custom: s.custom,
    }
    this.pipeline.configure(opts)
  }

  setProtocol(mode: ProtocolMode): void {
    updateSettings({ protocol: mode })
    this.applyPipelineConfig()
  }

  /** Score the stream again (auto mode only). Channels from the previous verdict are dropped. */
  redetect(): void {
    this.pipeline.redetect()
    this.ui.set({ channels: [], detection: { ...ZERO_DETECTION } })
  }

  setRegex(pattern: string): void {
    updateSettings({ regex: pattern })
    this.applyPipelineConfig()
  }

  setCustom(custom: PipelineOptions['custom']): void {
    updateSettings({ custom })
    this.applyPipelineConfig()
  }

  setDemo(format: DemoFormat, rateHz: number): void {
    updateSettings({ demo: { format, rateHz } })
    if (this.transport instanceof DemoTransport) {
      this.transport.format = format
      this.transport.rateHz = rateHz
    }
    // A different wire format means the previous verdict is void.
    if (getSettings().protocol === 'auto') this.redetect()
  }

  setView(view: ViewMode): void {
    this.pipeline.setView(view)
  }

  clear(): void {
    this.pipeline.clear()
    this.ui.set({ counters: ZERO, channels: [], detection: { ...ZERO_DETECTION }, error: null })
    this.last = { t: performance.now(), rx: 0, tx: 0, frames: 0 }
    this.lastFrames = 0
    this.onClear?.()
    this.pipeline.sys('○ cleared', performance.now())
  }

  // ---- Presets ---------------------------------------------------------------------------

  savePreset(name: string): void {
    const s = getSettings()
    const preset: Preset = {
      name,
      serial: { ...s.serial },
      protocol: s.protocol,
      regex: s.regex,
      custom: structuredClone(s.custom),
      demo: { ...s.demo },
    }
    updateSettings({ presets: [...s.presets.filter((p) => p.name !== name), preset] })
    this.toast({ kind: 'info', key: 'preset.saved', params: { name } })
  }

  applyPreset(p: Preset): void {
    updateSettings({
      serial: { ...p.serial },
      protocol: p.protocol,
      regex: p.regex,
      custom: structuredClone(p.custom),
      demo: { ...p.demo },
    })
    this.applyPipelineConfig()
    if (this.transport instanceof DemoTransport) {
      this.transport.format = p.demo.format
      this.transport.rateHz = p.demo.rateHz
    }
    this.toast({ kind: 'info', key: 'preset.loaded', params: { name: p.name } })
  }

  deletePreset(name: string): void {
    updateSettings({ presets: getSettings().presets.filter((p) => p.name !== name) })
  }

  /** Merge presets from a file (same name = replaced). Returns the count, or -1 if not a preset file. */
  importPresets(text: string): number {
    const parsed = parsePresetFile(text)
    if (!parsed) return -1
    const byName = new Map(getSettings().presets.map((p) => [p.name, p] as const))
    for (const p of parsed) byName.set(p.name, p)
    updateSettings({ presets: [...byName.values()] })
    return parsed.length
  }

  // ---- Toasts --------------------------------------------------------------------------------

  toast(t: Omit<Toast, 'id'>): void {
    const id = ++this.toastId
    this.ui.set({ toasts: [...this.ui.get().toasts, { ...t, id }].slice(-4) })
    const timer = setTimeout(() => this.dismissToast(id), t.kind === 'achievement' ? 6000 : 5000)
    this.toastTimers.set(id, timer)
  }

  dismissToast(id: number): void {
    const timer = this.toastTimers.get(id)
    if (timer) clearTimeout(timer)
    this.toastTimers.delete(id)
    this.ui.set({ toasts: this.ui.get().toasts.filter((t) => t.id !== id) })
  }
}

/** "AA 55 01" → bytes. Returns null on anything that is not byte pairs. */
export function parseHex(text: string): Uint8Array | null {
  const clean = text.replace(/0x/gi, '').replace(/[\s,;:-]+/g, '')
  if (!clean) return new Uint8Array(0)
  if (!/^[0-9a-f]*$/i.test(clean) || clean.length % 2) return null
  const out = new Uint8Array(clean.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16)
  return out
}

export const toHex = (bytes: Uint8Array): string =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0').toUpperCase()).join(' ')

/** Machine-readable failure → the sentence that explains it honestly. */
const ERROR_KEY: Record<TransportError['reason'], I18nKey> = {
  unsupported: 'err.unsupported',
  'not-found': 'err.notFound',
  busy: 'err.busy',
  'invalid-state': 'err.invalidState',
  network: 'err.busy',
  security: 'err.security',
  cancelled: 'err.cancelled',
  unknown: 'err.unknown',
}

export const session = new Session()
