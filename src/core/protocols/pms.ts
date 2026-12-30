import type { BinaryProtocol, ParseSink } from './types'
import { sum16 } from '../checksum'
import { ByteWindow } from './util'

/**
 * Plantower PMS5003 / PMS7003 particulate sensors. 32 bytes at 9600 8N1, ~1 Hz:
 *
 *   42 4D | TLEN(2, BE, =28) | 12 × uint16 BE | VERSION | ERROR | CHECK(2, BE)
 *
 * TLEN counts everything after itself (data, version, error and the checksum), so the data
 * holds (TLEN - 4) / 2 words. CHECK is the sum of all preceding bytes. The PMS3003 uses the
 * same layout with TLEN = 20 and 8 data words (six masses plus the 0.3 µm and 0.5 µm counts).
 */
const MASS = ['pm1.0', 'pm2.5', 'pm10', 'pm1.0_atm', 'pm2.5_atm', 'pm10_atm']
const COUNTS = ['pm0.3', 'pm0.5', 'pm1.0_cnt', 'pm2.5_cnt', 'pm5', 'pm10_cnt']

export class PmsProtocol implements BinaryProtocol {
  readonly id = 'pms'
  readonly kind = 'binary' as const
  ok = 0
  bad = 0

  private readonly w = new ByteWindow(256)

  feedBytes(bytes: Uint8Array, sink: ParseSink): void {
    this.w.feed(bytes, () => this.drain(sink))
  }

  private drain(sink: ParseSink): void {
    for (;;) {
      const h = this.w.find([0x42, 0x4d])
      if (h < 0) {
        this.w.keepHeaderSuffix([[0x42, 0x4d]])
        return
      }
      if (h > 0) {
        this.w.drop(h)
        continue
      }
      if (this.w.length < 4) return
      const tlen = this.w.u16be(2)
      if (tlen !== 28 && tlen !== 20) {
        this.bad++
        this.w.drop(2)
        continue
      }
      const total = tlen + 4
      if (this.w.length < total) return
      if (sum16(this.w.bytes(0, total - 2)) !== this.w.u16be(total - 2)) {
        this.bad++
        this.w.drop(2)
        continue
      }
      // VERSION, ERROR and CHECK occupy the last 4 bytes of the TLEN range.
      const words = (tlen - 4) >> 1
      const names = [...MASS, ...COUNTS].slice(0, words)
      const units = [...MASS.map(() => 'µg/m³'), ...COUNTS.map(() => '#/0.1L')].slice(0, words)
      const values: number[] = new Array(words)
      for (let i = 0; i < words; i++) values[i] = this.w.u16be(4 + i * 2)
      this.ok++
      sink.samples(names, values, units)
      sink.frame(`PMS PM1.0:${values[0]} PM2.5:${values[1]} PM10:${values[2]} µg/m³`)
      this.w.drop(total)
    }
  }

  reset(): void {
    this.w.clear()
  }
}
