/*
 * Web Serial transport. Owns the SerialPort, runs the read loop on the main thread (reading a
 * chunk is a single awaited promise; everything heavy happens in the worker) and hands each
 * chunk to `events.onData` without copying.
 */
import {
  DEFAULT_SERIAL,
  TransportError,
  type PortInfo,
  type SerialSettings,
  type Signals,
  type Transport,
  type TransportEvents,
  type TransportStatus,
} from '../core/types'

/** USB vendor IDs seen on USB-serial bridges and dev boards, for friendly port labels. */
const VENDORS: Record<number, string> = {
  0x1a86: 'QinHeng CH340/CH341/CH9102',
  0x4348: 'WinChipHead CH341',
  0x10c4: 'Silicon Labs CP210x',
  0x0403: 'FTDI FT232',
  0x067b: 'Prolific PL2303',
  0x2341: 'Arduino',
  0x239a: 'Adafruit',
  0x2e8a: 'Raspberry Pi RP2040',
  0x303a: 'Espressif ESP32-S2/S3',
  0x0483: 'STMicroelectronics',
  0x1b4f: 'SparkFun',
  0x16c0: 'PJRC Teensy',
  0x0d28: 'ARM DAPLink',
  0x04d8: 'Microchip',
  0x03eb: 'Microchip/Atmel SAM-BA',
  0x2886: 'Seeed Studio',
  0x1209: 'pid.codes',
  0x1fc9: 'NXP',
  0x1915: 'Nuvoton',
  0x0fde: 'Subarctic',
}

function describe(
  vid: number | undefined,
  pid: number | undefined,
  product?: string | null,
  manufacturer?: string | null,
): string {
  if (!vid) return 'Serial port'
  const vendor = VENDORS[vid] ?? `USB ${hex(vid)}:${hex(pid ?? 0)}`
  if (product) return `${manufacturer ? manufacturer + ' ' : ''}${product}`
  return `${vendor} (${hex(vid)}:${hex(pid ?? 0)})`
}

const hex = (n: number) => n.toString(16).padStart(4, '0').toUpperCase()

/** Turn a DOMException into a TransportError with a machine-readable reason the UI can explain. */
export function mapSerialError(e: unknown): TransportError {
  if (e instanceof TransportError) return e
  const name = e instanceof DOMException ? e.name : ((e as { name?: string })?.name ?? 'Error')
  const message = e instanceof Error ? e.message : String(e)
  switch (name) {
    case 'NotFoundError':
    case 'NoAllowedPortsError':
      return new TransportError(message, 'not-found')
    case 'InvalidStateError':
      return new TransportError(message, 'invalid-state')
    case 'NetworkError':
    case 'SystemError':
    case 'BufferOverrunError':
      return new TransportError(message, 'busy')
    case 'NotSupportedError':
    case 'InvalidAccessError':
    case 'DataError':
      return new TransportError(message, 'unsupported')
    case 'SecurityError':
    case 'NotAllowedError':
      return new TransportError(message, 'security')
    case 'NoPortSelectedError':
    case 'AbortError':
      return new TransportError(message, 'cancelled')
    default:
      return new TransportError(message, 'unknown')
  }
}

export class WebSerialTransport implements Transport {
  readonly id = 'webserial' as const
  status: TransportStatus = 'closed'

  private readonly known = new Map<string, SerialPort>()
  private selectedId: string | null = null
  private port: SerialPort | null = null
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null
  private writer: WritableStreamDefaultWriter<Uint8Array> | null = null
  private running = false
  private lastSignals: Signals = { dataTerminalReady: false, requestToSend: false, break: false }

  constructor(private readonly events: TransportEvents) {
    if (this.supported) {
      navigator.serial.addEventListener('connect', () => this.events.onPortsChanged?.())
      navigator.serial.addEventListener('disconnect', (e) => {
        this.events.onPortsChanged?.()
        const p = (e as Event & { port?: SerialPort }).port
        if (p && p === this.port) {
          this.running = false
          this.status = 'closed'
          this.events.onStatus('closed')
          this.events.onError(new TransportError('Device disconnected', 'not-found'))
        }
      })
    }
  }

  get supported(): boolean {
    return typeof navigator !== 'undefined' && 'serial' in navigator
  }

  private idFor(port: SerialPort): string {
    for (const [id, p] of this.known) if (p === port) return id
    const id = `port-${this.known.size + 1}-${Math.random().toString(36).slice(2, 7)}`
    this.known.set(id, port)
    return id
  }

  async listPorts(): Promise<PortInfo[]> {
    if (!this.supported) return []
    const ports = await navigator.serial.getPorts()
    return ports.map((p) => this.toInfo(p))
  }

  async requestPort(): Promise<PortInfo | null> {
    try {
      const port = await navigator.serial.requestPort()
      return this.toInfo(port)
    } catch (e) {
      if (e instanceof DOMException && e.name === 'NotFoundError') return null // user dismissed
      throw mapSerialError(e)
    }
  }

  selectPort(id: string): void {
    this.selectedId = id
  }

  async open(settings: SerialSettings, signals?: Partial<Signals>): Promise<void> {
    const port = this.selectedId ? this.known.get(this.selectedId) : null
    if (!port) throw new TransportError('No port selected', 'invalid-state')
    this.status = 'opening'
    this.events.onStatus('opening')
    try {
      await port.open({
        baudRate: settings.baudRate,
        dataBits: settings.dataBits,
        parity: settings.parity,
        stopBits: settings.stopBits,
        // Chrome's default is 255 bytes, which overflows at anything above ~20 kB/s.
        bufferSize: settings.bufferSize,
        flowControl: settings.flowControl === 'hardware' ? 'hardware' : 'none',
      })
    } catch (e) {
      this.status = 'error'
      this.events.onStatus('error')
      throw mapSerialError(e)
    }
    this.port = port
    this.lastSignals = {
      dataTerminalReady: signals?.dataTerminalReady ?? true,
      requestToSend: signals?.requestToSend ?? true,
      break: false,
    }
    if (
      signals &&
      (signals.dataTerminalReady !== undefined || signals.requestToSend !== undefined)
    ) {
      await port
        .setSignals({
          dataTerminalReady: this.lastSignals.dataTerminalReady,
          requestToSend: this.lastSignals.requestToSend,
        })
        .catch(() => {})
    }
    this.status = 'open'
    this.events.onStatus('open')
    void this.readLoop(port)
  }

  private async readLoop(port: SerialPort): Promise<void> {
    this.running = true
    while (this.running && port.readable) {
      this.reader = port.readable.getReader()
      try {
        for (;;) {
          const { value, done } = await this.reader.read()
          if (done) break
          if (value && value.byteLength) this.events.onData(value)
        }
      } catch (e) {
        this.reader.releaseLock()
        this.reader = null
        if (!this.running) return
        this.events.onError(mapSerialError(e))
        return
      }
      this.reader.releaseLock()
      this.reader = null
    }
    this.running = false
  }

  async close(): Promise<void> {
    this.running = false
    const port = this.port
    this.port = null
    try {
      await this.reader?.cancel().catch(() => {})
    } catch {
      /* already released */
    }
    this.reader = null
    try {
      await this.writer?.close().catch(() => {})
    } catch {
      /* writer already errored */
    }
    this.writer = null
    try {
      await port?.close()
    } catch {
      /* disconnected in the meantime */
    }
    if (this.status !== 'closed') {
      this.status = 'closed'
      this.events.onStatus('closed')
    }
  }

  async write(bytes: Uint8Array): Promise<void> {
    const port = this.port
    if (!port?.writable) throw new TransportError('Port is not open', 'invalid-state')
    try {
      this.writer ??= port.writable.getWriter()
      await this.writer.write(bytes)
    } catch (e) {
      // A failed writer is dead; drop it so the next write gets a fresh one.
      this.writer?.releaseLock()
      this.writer = null
      throw mapSerialError(e)
    }
  }

  async setSignals(signals: Partial<Signals>): Promise<void> {
    const port = this.port
    if (!port) throw new TransportError('Port is not open', 'invalid-state')
    const out: SerialOutputSignals = {}
    if (signals.dataTerminalReady !== undefined) out.dataTerminalReady = signals.dataTerminalReady
    if (signals.requestToSend !== undefined) out.requestToSend = signals.requestToSend
    if (signals.break !== undefined) out.break = signals.break
    await port.setSignals(out)
    this.lastSignals = { ...this.lastSignals, ...signals }
  }

  async getSignals(): Promise<Signals> {
    const port = this.port
    if (!port) return { ...this.lastSignals, break: false }
    try {
      const s = await port.getSignals()
      // getSignals() reports only the modem inputs; DTR/RTS/break are what we drive.
      this.lastSignals = {
        ...this.lastSignals,
        break: false,
        clearToSend: s.clearToSend,
        dataSetReady: s.dataSetReady,
        dataCarrierDetect: s.dataCarrierDetect,
        ringIndicator: s.ringIndicator,
      }
    } catch {
      /* some drivers do not implement getSignals; keep the last known state */
    }
    return { ...this.lastSignals }
  }

  /** Open at 1200 baud and close: ESP32-S2/S3, RP2040 and Leonardo-class boards reboot into their bootloader. */
  async touch1200(): Promise<void> {
    const port = this.selectedId ? this.known.get(this.selectedId) : null
    if (!port) throw new TransportError('No port selected', 'invalid-state')
    const wasOpen = this.port === port
    if (wasOpen) await this.close()
    try {
      await port.open({ baudRate: 1200 })
      await port.close()
    } catch (e) {
      throw mapSerialError(e)
    }
  }

  async forget(): Promise<void> {
    const port = this.selectedId ? this.known.get(this.selectedId) : null
    if (!port) return
    if (this.port === port) await this.close()
    await port.forget?.()
    this.known.delete(this.selectedId!)
    this.events.onPortsChanged?.()
  }

  dispose(): void {
    void this.close()
  }

  private toInfo(port: SerialPort): PortInfo {
    // Chrome fills in manufacturer/product names; the typings only know VID/PID.
    const i = port.getInfo() as SerialPortInfo & {
      usbManufacturerName?: string
      usbProductName?: string
    }
    const manufacturer = i.usbManufacturerName ?? null
    const product = i.usbProductName ?? null
    return {
      id: this.idFor(port),
      label: describe(i.usbVendorId, i.usbProductId, product, manufacturer),
      usbVendorId: i.usbVendorId,
      usbProductId: i.usbProductId,
      usbManufacturerName: manufacturer ?? undefined,
      usbProductName: product ?? undefined,
    }
  }
}

export { DEFAULT_SERIAL }
