/*
 * The built-in simulator: a fake device that speaks every protocol StopBits understands, so the
 * whole app can be tried, screenshotted and tested without hardware. It also answers a few
 * commands so write-back (sliders, macros) can be exercised:
 *   ping            → "pong <ms>"
 *   echo <text>     → "<text>"
 *   <key>=<number>  → "ack <key>=<number>"  (and the key's value is echoed on the next line)
 */
import { sum8 } from '../core/checksum'
import {
  TransportError,
  type PortInfo,
  type SerialSettings,
  type Signals,
  type Transport,
  type TransportEvents,
  type TransportStatus,
} from '../core/types'

export type DemoFormat =
  'csv' | 'labeled' | 'firewater' | 'jsonl' | 'justfloat' | 'witmotion' | 'ano'

export const DEMO_FORMATS: DemoFormat[] = [
  'csv',
  'labeled',
  'firewater',
  'jsonl',
  'justfloat',
  'witmotion',
  'ano',
]

const enc = new TextEncoder()

export class DemoTransport implements Transport {
  readonly id = 'demo' as const
  status: TransportStatus = 'closed'
  readonly supported = true

  format: DemoFormat = 'csv'
  rateHz = 100

  private timer: ReturnType<typeof setTimeout> | null = null
  private t0 = 0
  private tick = 0
  private knobs: Record<string, number> = {}

  constructor(private readonly events: TransportEvents) {}

  async listPorts(): Promise<PortInfo[]> {
    return [{ id: 'demo', label: 'StopBits simulator' }]
  }

  async requestPort(): Promise<PortInfo | null> {
    return { id: 'demo', label: 'StopBits simulator' }
  }

  selectPort(): void {}

  async open(_settings: SerialSettings): Promise<void> {
    this.status = 'open'
    this.t0 = performance.now()
    this.tick = 0
    this.events.onStatus('open')
    this.schedule()
  }

  async close(): Promise<void> {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.status = 'closed'
    this.events.onStatus('closed')
  }

  async write(bytes: Uint8Array): Promise<void> {
    const text = new TextDecoder().decode(bytes).trim()
    const reply = (s: string) =>
      setTimeout(() => this.status === 'open' && this.events.onData(enc.encode(s)), 40)
    if (/^ping$/i.test(text)) reply(`pong ${Math.round(performance.now() - this.t0)}\n`)
    else if (/^echo\s+(.+)$/is.test(text)) reply(`${/^echo\s+(.+)$/is.exec(text)![1]}\n`)
    else if (/^([a-z][\w]*)\s*=\s*(-?\d+(?:\.\d+)?)$/i.test(text)) {
      const m = /^([a-z][\w]*)\s*=\s*(-?\d+(?:\.\d+)?)$/i.exec(text)!
      this.knobs[m[1].toLowerCase()] = Number(m[2])
      reply(`ack ${m[1].toLowerCase()}=${m[2]}\n`)
    }
  }

  async setSignals(): Promise<void> {}

  async getSignals(): Promise<Signals> {
    const t = (performance.now() - this.t0) / 1000
    return {
      dataTerminalReady: true,
      requestToSend: true,
      break: false,
      clearToSend: Math.floor(t / 2) % 2 === 0,
      dataSetReady: true,
      dataCarrierDetect: false,
      ringIndicator: false,
    }
  }

  async touch1200(): Promise<void> {}

  async forget(): Promise<void> {}

  dispose(): void {
    void this.close()
  }

  /** Current synthetic channel values. Magnitudes are deliberately comparable so the default
   *  scope view reads well; the labeled/JSON formats add `temp` to show units. */
  values(t: number): Record<string, number> {
    const τ = Math.PI * 2
    const noise = (amp: number) => (Math.random() - 0.5) * 2 * amp
    return {
      sine: Math.sin(τ * 0.5 * t) * (this.knobs.amp ?? 1),
      encoder: (((t * 3) % 3.6) + 3.6) % 3.6, // sawtooth 0…3.6 rad, wraps every 1.2 s
      temp: 24 + 1.5 * Math.sin(τ * 0.05 * t) + noise(0.08),
      gyro: Math.sin(τ * 2 * t) + noise(0.08),
      pwm: (Math.sin(τ * 0.25 * t) >= 0 ? 1 : -1) * (this.knobs.duty ?? 2.5),
      adc: 0.5 + 0.45 * Math.sin(τ * 0.1 * t) + noise(0.02),
    }
  }

  private schedule(): void {
    if (this.status !== 'open') return
    this.timer = setTimeout(() => {
      this.emit()
      this.schedule()
    }, 1000 / this.rateHz)
  }

  private emit(): void {
    const t = (performance.now() - this.t0) / 1000
    const v = this.values(t)
    this.tick++
    switch (this.format) {
      case 'csv':
        this.events.onData(
          enc.encode(`${f(v.sine)},${f(v.encoder)},${f(v.gyro)},${f(v.pwm)},${f(v.adc)}\n`),
        )
        break
      case 'labeled':
        this.events.onData(
          enc.encode(
            `sine:${f(v.sine)},encoder:${f(v.encoder)},temp:${f(v.temp)}|unit=°C,gyro:${f(v.gyro)},pwm:${f(v.pwm)},adc:${f(v.adc)}\n`,
          ),
        )
        break
      case 'firewater':
        this.events.onData(
          enc.encode(`demo:${f(v.sine)},${f(v.encoder)},${f(v.temp)},${f(v.gyro)}\n`),
        )
        break
      case 'jsonl':
        this.events.onData(
          enc.encode(
            `{"sine":${f(v.sine)},"imu":{"gyro":${f(v.gyro)}},"env":{"temp":${f(v.temp)},"adc":${f(v.adc)}},"encoder":${f(v.encoder)}}\n`,
          ),
        )
        break
      case 'justfloat': {
        const b = new Uint8Array(24)
        const dv = new DataView(b.buffer)
        ;[v.sine, v.encoder, v.gyro, v.pwm, v.adc].forEach((x, i) => dv.setFloat32(i * 4, x, true))
        dv.setFloat32(20, Infinity, true)
        this.events.onData(b)
        break
      }
      case 'witmotion': {
        const ang = new Uint8Array(11)
        ang[0] = 0x55
        ang[1] = 0x53
        const dv = new DataView(ang.buffer)
        const r = (deg: number) => Math.round((deg / 180) * 32768)
        dv.setInt16(2, r(Math.sin(Math.PI * t) * 30), true)
        dv.setInt16(4, r(Math.cos(Math.PI * t) * 10), true)
        dv.setInt16(6, r(((t * 45) % 360) - 180), true)
        ang[10] = sum8(ang, 0, 10)
        const acc = new Uint8Array(11)
        acc[0] = 0x55
        acc[1] = 0x51
        const dv2 = new DataView(acc.buffer)
        dv2.setInt16(2, Math.round(Math.sin(Math.PI * 4 * t) * 0.1 * 2048), true)
        dv2.setInt16(4, Math.round(Math.cos(Math.PI * 4 * t) * 0.1 * 2048), true)
        dv2.setInt16(6, 2048, true)
        acc[10] = sum8(acc, 0, 10)
        this.events.onData(this.tick % 2 ? ang : acc)
        break
      }
      case 'ano': {
        const head = new Uint8Array(14) // AA 05 AF 01 06 + 6 data + SUM + ADD(2)
        head.set([0xaa, 0x05, 0xaf, 0x01, 0x06])
        const dv = new DataView(head.buffer)
        dv.setInt16(5, Math.round(Math.sin(Math.PI * t) * 3000), true)
        dv.setInt16(7, Math.round(Math.cos(Math.PI * t) * 1000), true)
        dv.setInt16(9, Math.round((((t * 45) % 360) - 180) * 100), true)
        head[11] = sum8(head, 0, 11)
        let add = 0
        for (let i = 0; i < 11; i++) add = (add + i * head[i]) & 0xffff
        head[12] = add & 0xff
        head[13] = add >> 8
        this.events.onData(head)
        break
      }
    }
  }
}

const f = (x: number) => (Math.abs(x) < 1e-9 ? 0 : +x.toFixed(4)).toString()

export { TransportError }
