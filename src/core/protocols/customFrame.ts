import type { BinaryProtocol, ParseSink } from './types'
import { checksum } from '../checksum'
import { ByteWindow, fieldSize, fmt, hex, readField } from './util'

export type FieldType =
  | 'u8'
  | 'i8'
  | 'u16le'
  | 'u16be'
  | 'i16le'
  | 'i16be'
  | 'u32le'
  | 'u32be'
  | 'i32le'
  | 'i32be'
  | 'f32le'
  | 'f32be'

export interface CustomField {
  name: string
  type: FieldType
  scale?: number
  unit?: string
}

export type ChecksumType =
  'none' | 'sum8' | 'xor8' | 'sum16' | 'crc16-modbus' | 'crc16-ccitt' | 'crc16-xmodem'

export interface CustomFrameConfig {
  /** Magic bytes at the start of every frame. */
  header: number[]
  /** Optional length word right after the header; `mode` says what it counts. */
  lengthField: { size: 1 | 2; endian: 'le' | 'be'; mode: 'payload' | 'total' } | null
  /** Magic bytes at the very end (after the checksum). */
  trailer: number[]
  /** Payload layout, in order. Empty = raw frames only (no channels). */
  fields: CustomField[]
  /** Checksum placement and coverage. `from: 'header'` includes the header; `'afterHeader'` starts at the length word. */
  checksum: { type: ChecksumType; from: 'header' | 'afterHeader'; endian: 'le' | 'be' } | null
}

export const DEFAULT_CUSTOM_FRAME: CustomFrameConfig = {
  header: [0xaa, 0x55],
  lengthField: { size: 1, endian: 'le', mode: 'payload' },
  trailer: [],
  fields: [
    { name: 'ch1', type: 'f32le' },
    { name: 'ch2', type: 'f32le' },
    { name: 'ch3', type: 'f32le' },
  ],
  checksum: { type: 'sum8', from: 'header', endian: 'le' },
}

const MAX_PAYLOAD = 2048

/**
 * The do-it-yourself frame: the `AA 55 | LEN | payload | checksum` shape that most Chinese
 * MCU tutorials (and countless commercial sensors) roll on their own. Everything is declared
 * in `CustomFrameConfig`; the parser validates length and checksum and resynchronises by one
 * byte on any failure.
 */
export class CustomFrameProtocol implements BinaryProtocol {
  readonly id = 'custom'
  readonly kind = 'binary' as const
  ok = 0
  bad = 0

  private readonly w = new ByteWindow(4096)
  private cfg: CustomFrameConfig
  private payloadSize = 0

  constructor(config: CustomFrameConfig = DEFAULT_CUSTOM_FRAME) {
    this.cfg = config
    this.measure()
  }

  configure(config: CustomFrameConfig): void {
    this.cfg = config
    this.measure()
    this.w.clear()
  }

  private measure(): void {
    this.payloadSize = this.cfg.fields.reduce((n, f) => n + fieldSize(f.type), 0)
  }

  feedBytes(bytes: Uint8Array, sink: ParseSink): void {
    const cfg = this.cfg
    const hdr = cfg.header
    if (hdr.length === 0) return
    this.w.feed(bytes, () => this.drain(sink))
  }

  private drain(sink: ParseSink): void {
    const cfg = this.cfg
    const hdr = cfg.header
    outer: for (;;) {
      const h = this.w.find(hdr)
      if (h < 0) {
        this.w.keepHeaderSuffix([hdr])
        return
      }
      if (h > 0) {
        this.w.drop(h)
        continue
      }
      const lf = cfg.lengthField
      const cs = cfg.checksum
      const lfSize = lf ? lf.size : 0
      const csSize =
        cs && cs.type !== 'none' ? (cs.type === 'sum8' || cs.type === 'xor8' ? 1 : 2) : 0
      const fixed = hdr.length + lfSize + csSize + cfg.trailer.length
      if (this.w.length < hdr.length + lfSize) return

      let payloadLen = this.payloadSize
      if (lf) {
        const raw =
          lf.size === 1
            ? this.w.u8(hdr.length)
            : lf.endian === 'le'
              ? this.w.u16le(hdr.length)
              : this.w.u16be(hdr.length)
        payloadLen = lf.mode === 'payload' ? raw : raw - fixed
        if (this.payloadSize > 0 && payloadLen !== this.payloadSize) {
          this.bad++
          this.w.drop(1)
          continue
        }
      }
      if (payloadLen < 0 || payloadLen > MAX_PAYLOAD) {
        this.bad++
        this.w.drop(1)
        continue
      }
      const total = fixed + payloadLen
      if (this.w.length < total) return

      // Trailer
      for (let i = 0; i < cfg.trailer.length; i++) {
        if (this.w.u8(total - cfg.trailer.length + i) !== cfg.trailer[i]) {
          this.bad++
          this.w.drop(1)
          continue outer
        }
      }
      if (cs && cs.type !== 'none') {
        const from = cs.from === 'header' ? 0 : hdr.length
        const csPos = hdr.length + lfSize + payloadLen
        const expect =
          csSize === 1
            ? this.w.u8(csPos)
            : cs.endian === 'le'
              ? this.w.u16le(csPos)
              : this.w.u16be(csPos)
        if (checksum(cs.type, this.w.bytes(0, csPos), from, csPos) !== expect) {
          this.bad++
          this.w.drop(1)
          continue
        }
      }
      // Decode
      const off = hdr.length + lfSize
      const names: string[] = []
      const values: number[] = []
      const units: (string | undefined)[] = []
      let anyUnit = false
      let p = off
      for (const f of cfg.fields) {
        let v = readField(this.w, p, f.type)
        if (f.scale !== undefined && f.scale !== 1) v *= f.scale
        names.push(f.name)
        values.push(v)
        units.push(f.unit)
        if (f.unit) anyUnit = true
        p += fieldSize(f.type)
      }
      if (names.length) sink.samples(names, values, anyUnit ? units : undefined)
      const preview = cfg.fields
        .slice(0, 6)
        .map((f, i) => `${f.name}:${fmt(values[i], 3)}`)
        .join(' ')
      sink.frame(
        preview || `FRAME len:${payloadLen} ${hex(this.w.bytes(off, Math.min(total, off + 16)))}`,
      )
      this.ok++
      this.w.drop(total)
    }
  }

  reset(): void {
    this.w.clear()
  }
}
