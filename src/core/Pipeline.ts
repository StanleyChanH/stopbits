import { ByteRing } from './ByteRing'
import { decimate, TraceBuffer } from './Decimator'
import { LineAssembler, type Terminator } from './LineAssembler'
import { RollingStats } from './RollingStats'
import { SampleRing } from './SampleRing'
import {
  createProtocol,
  DEFAULT_CUSTOM_FRAME,
  DETECTABLE,
  type CustomFrameConfig,
  type Protocol,
  type ProtocolConfig,
  type ProtocolId,
} from './protocols'
import type { ParseSink } from './protocols/types'
import type {
  ChannelInfo,
  Counters,
  DecodedFrame,
  Detection,
  Snapshot,
  TerminalLine,
  Trace,
} from './types'

export type ProtocolMode = ProtocolId | 'auto'

export interface PipelineOptions {
  protocol: ProtocolMode
  regex: string
  custom: CustomFrameConfig
  maxChannels: number
  sampleCapacity: number
  rawCapacity: number
  maxLineBytes: number
  /** Terminal rows buffered between snapshots; beyond this the oldest are folded. */
  maxLinesPending: number
  /** Rows delivered per snapshot. */
  maxLinesPerSnapshot: number
  statsWindow: number
  terminator: Terminator
  /** Raw RX bytes mirrored to the UI per snapshot for the hex view. */
  rawTailBytes: number
}

export const DEFAULT_PIPELINE: PipelineOptions = {
  protocol: 'auto',
  regex: '',
  custom: DEFAULT_CUSTOM_FRAME,
  maxChannels: 32,
  sampleCapacity: 100_000,
  rawCapacity: 16 * 1024 * 1024,
  maxLineBytes: 4096,
  maxLinesPending: 5000,
  maxLinesPerSnapshot: 800,
  statsWindow: 4096,
  terminator: '\n',
  rawTailBytes: 64 * 1024,
}

interface View {
  t0: number
  t1: number
  buckets: number
  visible: number[] | null
}

// Control characters other than \t are escaped for display.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\x00-\x08\x0b-\x1f\x7f]/g
const sanitize = (s: string) =>
  CONTROL.test(s)
    ? s.replace(CONTROL, (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, '0')}`)
    : s

const emptyCounters = (): Counters => ({
  rxBytes: 0,
  txBytes: 0,
  frames: 0,
  badFrames: 0,
  foldedLines: 0,
  ringOverflow: 0,
  truncatedLines: 0,
})

/**
 * The whole ingest path: bytes in, decimated snapshots out. Lives in the worker.
 *
 * Design rules, each one a lesson from an existing tool's failure:
 *  - every buffer is bounded; nothing grows with the stream (ByteRing, LineAssembler cap,
 *    pending-lines fold, SampleRing overwrite);
 *  - the terminal path is independent of the protocol path, so text always renders even when
 *    nothing parses;
 *  - while detecting, parsers only score — samples are committed only by the locked parser,
 *    so near-identical formats (CSV vs FireWater) never produce duplicate channels.
 */
export class Pipeline {
  opts: PipelineOptions

  private raw: ByteRing
  private rawSince = 0
  private assembler: LineAssembler
  private readonly decoder = new TextDecoder('utf-8')

  private parsers = new Map<ProtocolId, Protocol>()
  private active: ProtocolId[] = []

  private nameToId = new Map<string, number>()
  private channelNames: string[] = []
  private channelUnits: (string | undefined)[] = []
  private rings: SampleRing[] = []
  private stats: RollingStats[] = []
  private traces: TraceBuffer[] = []
  private limitWarned = false

  private pending: TerminalLine[] = []
  private pendingHead = 0
  private foldedSince = 0
  private pendingFrames: DecodedFrame[] = []
  private lineId = 0
  private lastT = 0

  counters: Counters = emptyCounters()
  detection: Detection = { mode: 'auto', locked: null, scores: {} }
  private detectSince: number | null = null
  private seen = 0

  private view: View = { t0: 0, t1: 1000, buckets: 1000, visible: null }

  constructor(opts: Partial<PipelineOptions> = {}) {
    this.opts = { ...DEFAULT_PIPELINE, ...opts }
    this.raw = new ByteRing(this.opts.rawCapacity)
    this.assembler = new LineAssembler(this.opts.maxLineBytes, this.opts.terminator)
    this.buildParsers()
    this.applyMode()
  }

  get channels(): string[] {
    return this.channelNames.slice()
  }

  /** Samples stored for a channel (≤ sampleCapacity). */
  sampleCount(id: number): number {
    return this.rings[id]?.length ?? 0
  }

  /** Timestamp of the most recent RX byte (main-thread clock). */
  get lastTime(): number {
    return this.lastT
  }

  // ---- Configuration ---------------------------------------------------------

  /** Apply a partial options patch. Send only the fields that changed. */
  configure(patch: Partial<PipelineOptions>): void {
    const prev = this.opts
    const next = { ...prev, ...patch }
    const protocolChanged = next.protocol !== prev.protocol
    const parserCfgChanged =
      next.regex !== prev.regex ||
      next.custom !== prev.custom ||
      next.maxChannels !== prev.maxChannels
    const capacityChanged =
      next.sampleCapacity !== prev.sampleCapacity || next.statsWindow !== prev.statsWindow

    if (next.rawCapacity !== prev.rawCapacity) this.raw = new ByteRing(next.rawCapacity)
    if (next.maxLineBytes !== prev.maxLineBytes || next.terminator !== prev.terminator) {
      this.assembler = new LineAssembler(next.maxLineBytes, next.terminator)
    }
    this.opts = next
    if (protocolChanged || parserCfgChanged) this.buildParsers()
    if (capacityChanged) this.allocChannels()
    if (protocolChanged || parserCfgChanged) this.applyMode()
  }

  setView(t0: number, t1: number, buckets: number, visible: number[] | null): void {
    this.view = { t0, t1, buckets: Math.max(1, buckets | 0), visible }
  }

  /** In auto mode: forget the verdict and score the stream again (new device, new format). */
  redetect(): void {
    if (this.opts.protocol !== 'auto') return
    this.applyMode()
  }

  clear(): void {
    this.raw.clear()
    this.rawSince = 0
    this.assembler.reset()
    this.resetParsers()
    this.nameToId.clear()
    this.channelNames = []
    this.channelUnits = []
    this.limitWarned = false
    this.allocChannels()
    this.pending = []
    this.pendingHead = 0
    this.pendingFrames = []
    this.counters = emptyCounters()
    this.detectSince = null
    this.seen = 0
    if (this.opts.protocol === 'auto') this.applyMode()
  }

  // ---- Ingest ------------------------------------------------------------------

  ingestRx(bytes: Uint8Array, t: number): void {
    if (bytes.length === 0) return
    this.lastT = t
    this.counters.rxBytes += bytes.length
    this.raw.push(bytes)
    this.counters.ringOverflow = this.raw.overflow
    this.rawSince += bytes.length

    const lines = this.assembler.push(bytes)
    for (const l of lines) this.pushLine(l.text, t, 'rx', l.truncated)

    const mode = this.detection.mode
    if (mode === 'off') return

    const sink = this.makeSink(t, mode === 'locked')
    for (const id of this.active) {
      const p = this.parsers.get(id)
      if (p?.kind === 'binary') p.feedBytes(bytes, sink)
    }
    if (lines.length) {
      for (const id of this.active) {
        const p = this.parsers.get(id)
        if (p?.kind !== 'text') continue
        for (const l of lines) p.feedLine(l.text, sink)
      }
    }
    if (mode === 'auto') this.updateDetection(t, lines.length, bytes.length)
    this.counters.badFrames = this.sumBad()
  }

  /** Echo a transmission into the terminal. TX is never fed to the parsers. */
  ingestTx(data: Uint8Array, t: number): void {
    this.counters.txBytes += data.length
    const text = this.isMostlyPrintable(data) ? this.decoder.decode(data) : hexLine(data)
    this.pushLine(text, t, 'tx')
  }

  ingestSys(text: string, t: number): void {
    this.pushLine(text, t, 'sys')
  }

  // ---- Snapshot ----------------------------------------------------------------

  snapshot(): Snapshot {
    const { pending } = this
    const avail = pending.length - this.pendingHead
    const take = Math.min(Math.max(avail, 0), this.opts.maxLinesPerSnapshot)
    const lines = take > 0 ? pending.slice(this.pendingHead, this.pendingHead + take) : []
    // Rows not taken this time stay queued for the next snapshot; folding only happens in
    // pushLine (when the queue itself overflows), so report that tally here.
    const folded = this.foldedSince
    this.foldedSince = 0
    this.pendingHead += take
    if (this.pendingHead >= pending.length) {
      this.pending = []
      this.pendingHead = 0
    }
    const frames = this.pendingFrames
    this.pendingFrames = []

    const { t0, t1, buckets, visible } = this.view
    const traces: Trace[] = []
    const ids = visible ?? this.channelNames.map((_, i) => i)
    for (const id of ids) {
      if (id < 0 || id >= this.rings.length) continue
      let tb = this.traces[id]
      if (!tb) {
        tb = new TraceBuffer(buckets)
        this.traces[id] = tb
      }
      tb.resize(buckets)
      traces.push(decimate(this.rings[id], t0, t1, tb, id))
    }

    const channels: ChannelInfo[] = this.channelNames.map((name, id) => ({
      id,
      name,
      unit: this.channelUnits[id],
      stats: this.stats[id].get(),
    }))

    const tailLen = Math.min(this.rawSince, this.opts.rawTailBytes, this.raw.length)
    const rawTail =
      tailLen > 0 ? this.raw.slice(this.raw.length - tailLen, this.raw.length) : new Uint8Array(0)
    this.rawSince = 0

    return {
      t: this.lastT,
      t0,
      t1,
      lines,
      frames,
      foldedLines: folded,
      channels,
      traces,
      counters: { ...this.counters },
      detection: { ...this.detection, scores: { ...this.detection.scores } },
      rawTail,
    }
  }

  /** Everything captured so far, for "save raw log". */
  drainRaw(): Uint8Array {
    return this.raw.slice(0, this.raw.length)
  }

  /** Channels as CSV. Samples that share a timestamp share a row. */
  exportCsv(): string {
    const n = this.channelNames.length
    const header = ['t_ms', ...this.channelNames].join(',')
    const rows = new Map<number, (number | string)[]>()
    for (let id = 0; id < n; id++) {
      const r = this.rings[id]
      for (const [p0, p1] of r.segments(0, r.length)) {
        for (let p = p0; p < p1; p++) {
          const t = r.t[p]
          let row = rows.get(t)
          if (!row) {
            row = new Array<number | string>(n).fill('')
            rows.set(t, row)
          }
          row[id] = r.v[p]
        }
      }
    }
    const keys = [...rows.keys()].sort((a, b) => a - b)
    const out = [header]
    for (const k of keys) out.push([k, ...rows.get(k)!].join(','))
    return out.join('\n') + '\n'
  }

  // ---- Internals -------------------------------------------------------------------

  private buildParsers(): void {
    this.parsers = new Map()
    const mode = this.opts.protocol
    const list: ProtocolId[] =
      mode === 'auto'
        ? [...DETECTABLE, ...(this.opts.regex ? (['regex'] as const) : []), 'custom']
        : mode === 'off'
          ? []
          : [mode]
    const cfg: ProtocolConfig = {
      regex: this.opts.regex,
      custom: this.opts.custom,
      maxChannels: 64,
    }
    for (const id of list) {
      const p = createProtocol(id, cfg)
      if (p) this.parsers.set(id, p)
    }
  }

  private applyMode(): void {
    const mode = this.opts.protocol
    this.resetParsers()
    this.active = [...this.parsers.keys()]
    // A different protocol means a different data model: start the channel table over.
    this.nameToId.clear()
    this.channelNames = []
    this.channelUnits = []
    this.limitWarned = false
    this.allocChannels()
    if (mode === 'off') this.detection = { mode: 'off', locked: null, scores: {} }
    else if (mode === 'auto') {
      this.detection = { mode: 'auto', locked: null, scores: {} }
      this.detectSince = null
      this.seen = 0
    } else this.detection = { mode: 'locked', locked: mode, scores: {} }
  }

  /** Reset every parser's stream state *and* its score, so a fresh detection starts at zero. */
  private resetParsers(): void {
    for (const p of this.parsers.values()) {
      p.reset()
      p.ok = 0
      p.bad = 0
    }
  }

  private updateDetection(t: number, newLines: number, newBytes: number): void {
    this.seen += newLines + newBytes
    if (this.detectSince === null) this.detectSince = t
    const scores: Record<string, number> = {}
    let best: ProtocolId | null = null
    let bestScore = 0
    // Map order is priority order: on a tie the earlier (more common) format wins.
    for (const [id, p] of this.parsers) {
      const total = p.ok + p.bad
      const conf = p.ok >= 3 && total > 0 ? p.ok / total : 0
      scores[id] = conf
      if (conf > bestScore) {
        best = id
        bestScore = conf
      }
    }
    this.detection.scores = scores
    if (best && bestScore >= 0.8) {
      this.lock(best)
      return
    }
    // Still undecided after a fair amount of data: settle for a clear front-runner.
    if (best && bestScore >= 0.5 && (t - this.detectSince > 3000 || this.seen > 4096))
      this.lock(best)
  }

  private lock(id: ProtocolId): void {
    this.detection = { mode: 'locked', locked: id, scores: { [id]: 1 } }
    this.active = [id]
    for (const [pid, p] of this.parsers) if (pid !== id) p.reset()
  }

  private sumBad(): number {
    let n = 0
    for (const id of this.active) n += this.parsers.get(id)?.bad ?? 0
    return n
  }

  private makeSink(t: number, commit: boolean): ParseSink {
    return {
      frame: (text) => {
        if (commit && this.pendingFrames.length < 2000) {
          this.pendingFrames.push({ t, protocol: this.detection.locked ?? '', text })
        }
      },
      samples: (names, values, units) => {
        if (!commit) return
        // A parser that emits more values than names must not conjure an "undefined" channel.
        for (let i = 0; i < values.length; i++) {
          if (names[i]) this.pushSample(names[i], values[i], units?.[i], t)
        }
        this.counters.frames++
      },
      badFrame: () => {},
    }
  }

  private pushSample(name: string, value: number, unit: string | undefined, t: number): void {
    if (!Number.isFinite(value)) return
    let id = this.nameToId.get(name)
    if (id === undefined) {
      if (this.channelNames.length >= this.opts.maxChannels) {
        if (!this.limitWarned) {
          this.limitWarned = true
          this.ingestSys(
            `channel limit (${this.opts.maxChannels}) reached; "${name}" and later new channels are ignored`,
            t,
          )
        }
        return
      }
      id = this.channelNames.length
      this.nameToId.set(name, id)
      this.channelNames.push(name)
      this.channelUnits.push(unit)
      this.ensureChannel(id)
    } else if (unit && !this.channelUnits[id]) {
      this.channelUnits[id] = unit
    }
    this.rings[id].push(t, value)
    this.stats[id].push(t, value)
  }

  private ensureChannel(id: number): void {
    while (this.rings.length <= id) {
      this.rings.push(new SampleRing(this.opts.sampleCapacity))
      this.stats.push(new RollingStats(this.opts.statsWindow))
    }
  }

  private allocChannels(): void {
    this.rings = []
    this.stats = []
    this.traces = []
    for (let i = 0; i < this.channelNames.length; i++) this.ensureChannel(i)
  }

  private pushLine(text: string, t: number, dir: TerminalLine['dir'], truncated = false): void {
    const line: TerminalLine = { id: ++this.lineId, t, dir, text: sanitize(text) }
    if (truncated) {
      line.truncated = true
      this.counters.truncatedLines++
    }
    this.pending.push(line)
    const live = this.pending.length - this.pendingHead
    if (live > this.opts.maxLinesPending) {
      // Fold the oldest undelivered rows: the terminal keeps the newest, the raw ring has all.
      const excess = live - this.opts.maxLinesPending
      this.pending = this.pending.slice(this.pendingHead + excess)
      this.pendingHead = 0
      this.counters.foldedLines += excess
      this.foldedSince += excess
    }
  }

  private isMostlyPrintable(data: Uint8Array): boolean {
    const n = Math.min(data.length, 256)
    if (n === 0) return true
    let ctrl = 0
    for (let i = 0; i < n; i++) {
      const b = data[i]
      if ((b < 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d) || b === 0x7f) ctrl++
    }
    return ctrl / n < 0.1
  }
}

function hexLine(data: Uint8Array): string {
  let s = ''
  const n = Math.min(data.length, 64)
  for (let i = 0; i < n; i++) s += data[i].toString(16).padStart(2, '0').toUpperCase() + ' '
  return `[hex ${data.length} B] ${s.trim()}${data.length > n ? '…' : ''}`
}

export type { ProtocolConfig, ProtocolId, CustomFrameConfig, Terminator }
