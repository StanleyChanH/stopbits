/*
 * Domain types shared by the engine (worker), the transports and the UI.
 * This module has no imports on purpose: it is safe to use from any context.
 */

export type Direction = 'rx' | 'tx' | 'sys'

/** One row of the terminal. Produced in the worker, rendered on the main thread. */
export interface TerminalLine {
  id: number
  /** Receive time in the main thread's performance.now() clock. */
  t: number
  dir: Direction
  text: string
  /** The source line exceeded the assembler's cap and was cut. */
  truncated?: boolean
}

/** A decoded protocol frame, shown in the terminal's frame view. */
export interface DecodedFrame {
  t: number
  protocol: string
  text: string
}

export interface ChannelStats {
  count: number
  min: number
  max: number
  mean: number
  stddev: number
  last: number
  /** Samples per second across the stats window. */
  rate: number
  /** Time span of the stats window in ms. */
  spanMs: number
}

export interface ChannelInfo {
  id: number
  name: string
  unit?: string
  stats: ChannelStats
}

/** Min/max/first/last per horizontal pixel bucket. See Decimator. */
export interface Trace {
  id: number
  n: Uint32Array
  min: Float32Array
  max: Float32Array
  first: Float32Array
  last: Float32Array
}

export interface Counters {
  rxBytes: number
  txBytes: number
  /** Lines/frames successfully parsed by the active (or all, while detecting) parsers. */
  frames: number
  /** Candidate frames that failed validation (checksum, length, layout). */
  badFrames: number
  /** Terminal rows folded away because the UI could not keep up. Raw bytes were still captured. */
  foldedLines: number
  /** Bytes overwritten in the raw capture ring. */
  ringOverflow: number
  /** Lines cut because they exceeded the per-line cap. */
  truncatedLines: number
}

export interface Detection {
  mode: 'auto' | 'locked' | 'off'
  /** Protocol id once confident, else null. */
  locked: string | null
  /** Live confidence 0..1 per protocol while detecting. */
  scores: Record<string, number>
}

/** What the worker pushes to the UI at most ~30×/s. */
export interface Snapshot {
  t: number
  t0: number
  t1: number
  lines: TerminalLine[]
  frames: DecodedFrame[]
  foldedLines: number
  channels: ChannelInfo[]
  traces: Trace[]
  counters: Counters
  detection: Detection
  /** Raw RX bytes since the previous snapshot (capped) for the hex view mirror. */
  rawTail: Uint8Array
}

export interface SerialSettings {
  baudRate: number
  /** Web Serial accepts 7 or 8 data bits. */
  dataBits: 7 | 8
  parity: 'none' | 'even' | 'odd'
  stopBits: 1 | 2
  flowControl: 'none' | 'hardware'
  /** Driver buffer, bytes. Web Serial defaults to a tiny 255 — far too small at high baud. */
  bufferSize: number
}

export const DEFAULT_SERIAL: SerialSettings = {
  baudRate: 115200,
  dataBits: 8,
  parity: 'none',
  stopBits: 1,
  flowControl: 'none',
  bufferSize: 1 << 20,
}

export const STANDARD_BAUDS = [
  300, 600, 1200, 2400, 4800, 9600, 14400, 19200, 28800, 38400, 57600, 76800, 115200, 230400,
  460800, 576000, 921600, 1_200_000, 1_500_000, 2_000_000, 3_000_000,
]

export interface PortInfo {
  /** Opaque id unique within this page's lifetime. */
  id: string
  label: string
  usbVendorId?: number
  usbProductId?: number
  usbManufacturerName?: string
  usbProductName?: string
  usbSerialNumber?: string
}

export type TransportStatus = 'closed' | 'opening' | 'open' | 'error'

export interface Signals {
  dataTerminalReady: boolean
  requestToSend: boolean
  clearToSend?: boolean
  dataSetReady?: boolean
  dataCarrierDetect?: boolean
  ringIndicator?: boolean
  break: boolean
}

export class TransportError extends Error {
  constructor(
    message: string,
    /** Machine-readable reason so the UI can map it to an honest, localized explanation. */
    readonly reason:
      | 'unsupported'
      | 'not-found'
      | 'busy'
      | 'invalid-state'
      | 'network'
      | 'security'
      | 'cancelled'
      | 'unknown',
  ) {
    super(message)
    this.name = 'TransportError'
  }
}

export interface TransportEvents {
  onData(bytes: Uint8Array): void
  onStatus(status: TransportStatus): void
  onSignals?(signals: Signals): void
  onError(error: TransportError): void
  onPortsChanged?(): void
}

/** Everything a UI needs from a byte pipe. Implemented by Web Serial and by the demo simulator. */
export interface Transport {
  readonly id: 'webserial' | 'demo'
  readonly status: TransportStatus
  readonly supported: boolean
  listPorts(): Promise<PortInfo[]>
  /** Must run inside a user gesture for Web Serial. */
  requestPort(): Promise<PortInfo | null>
  selectPort(id: string): void
  open(settings: SerialSettings, signals?: Partial<Signals>): Promise<void>
  close(): Promise<void>
  write(bytes: Uint8Array): Promise<void>
  setSignals(signals: Partial<Signals>): Promise<void>
  getSignals(): Promise<Signals>
  /** Open at 1200 baud and close: puts ESP32-S2/S3, RP2040 and Leonardo-style boards into bootloader mode. */
  touch1200(): Promise<void>
  forget(): Promise<void>
  dispose(): void
}
