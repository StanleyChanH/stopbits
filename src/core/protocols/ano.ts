import type { BinaryProtocol, ParseSink } from './types'
import { sum8 } from '../checksum'
import { ByteWindow, fmt, hex } from './util'

/**
 * 匿名飞控 / ANO upper-computer protocols. Two generations share the 0xAA lead byte:
 *
 *   V7:     AA 05 AF | FUNC | LEN | DATA[LEN] | SUM8 | ADD_CHECK (2 bytes, LE)
 *   Legacy: AA AA    | TYPE | LEN | DATA[LEN] | SUM8
 *
 * SUM8 is the low byte of the sum of every byte from the header through DATA. ADD_CHECK is
 * Σ(i × byte[i]) over the same range, low 16 bits, little-endian. Layouts below follow the
 * official wiki; user frames (0xF1–0xFA) are decoded as a run of int16 LE.
 */
export class AnoProtocol implements BinaryProtocol {
  readonly id = 'ano'
  readonly kind = 'binary' as const
  ok = 0
  bad = 0

  private readonly w = new ByteWindow(1024)

  feedBytes(bytes: Uint8Array, sink: ParseSink): void {
    this.w.feed(bytes, () => this.drain(sink))
  }

  private drain(sink: ParseSink): void {
    for (;;) {
      const h7 = this.w.find([0xaa, 0x05, 0xaf])
      const hl = this.w.find([0xaa, 0xaa])
      if (h7 < 0 && hl < 0) {
        // Keep a partial header (e.g. a lone 0xAA, or `AA 05`) that may still be arriving.
        this.w.keepHeaderSuffix([
          [0xaa, 0x05, 0xaf],
          [0xaa, 0xaa],
        ])
        return
      }
      const isV7 = h7 >= 0 && (hl < 0 || h7 <= hl)
      const h = isV7 ? h7 : hl
      if (h > 0) this.w.drop(h)
      const lenOff = isV7 ? 4 : 3
      if (this.w.length < lenOff + 1) return
      const dlen = this.w.u8(lenOff)
      const total = (isV7 ? 8 : 5) + dlen
      if (dlen > 240) {
        this.bad++
        this.w.drop(1)
        continue
      }
      if (this.w.length < total) return
      const sumIdx = total - (isV7 ? 3 : 1)
      if (sum8(this.w.bytes(0, sumIdx)) !== this.w.u8(sumIdx)) {
        this.bad++
        this.w.drop(1)
        continue
      }
      if (isV7) {
        let expect = 0
        for (let i = 0; i < sumIdx; i++) expect = (expect + i * this.w.u8(i)) & 0xffff
        const add = this.w.u8(total - 2) | (this.w.u8(total - 1) << 8)
        if (add !== expect) {
          this.bad++
          this.w.drop(1)
          continue
        }
        this.decodeV7(this.w.u8(3), 5, dlen, sink)
      } else {
        this.decodeLegacy(this.w.u8(2), 4, dlen, sink)
      }
      this.ok++
      this.w.drop(total)
    }
  }

  reset(): void {
    this.w.clear()
  }

  private decodeV7(func: number, off: number, len: number, sink: ParseSink): void {
    const w = this.w
    if (func === 0x01 && len >= 6) {
      const roll = w.i16le(off) * 0.01
      const pitch = w.i16le(off + 2) * 0.01
      const yaw = w.i16le(off + 4) * 0.01
      sink.samples(['roll', 'pitch', 'yaw'], [roll, pitch, yaw], ['°', '°', '°'])
      sink.frame(`ANO attitude roll:${fmt(roll, 2)} pitch:${fmt(pitch, 2)} yaw:${fmt(yaw, 2)} °`)
      return
    }
    if (func >= 0xf1 && func <= 0xfa) {
      const names: string[] = []
      const values: number[] = []
      for (let i = 0; i + 1 < len; i += 2) {
        names.push(`f${(func & 0x0f).toString(16)}.u${i >> 1}`)
        values.push(w.i16le(off + i))
      }
      if (values.length) sink.samples(names, values)
      sink.frame(
        `ANO user func:0x${func.toString(16).toUpperCase()} len:${len} ${hex(w.bytes(off, off + len))}`,
      )
      return
    }
    sink.frame(
      `ANO func:0x${func.toString(16).toUpperCase()} len:${len} ${hex(w.bytes(off, off + len))}`,
    )
  }

  private decodeLegacy(type: number, off: number, len: number, sink: ParseSink): void {
    const w = this.w
    if (type === 0x01 && len >= 6) {
      const roll = w.i16be(off) * 0.01
      const pitch = w.i16be(off + 2) * 0.01
      const yaw = w.i16be(off + 4) * 0.01
      sink.samples(['roll', 'pitch', 'yaw'], [roll, pitch, yaw], ['°', '°', '°'])
      sink.frame(`ANO attitude roll:${fmt(roll, 2)} pitch:${fmt(pitch, 2)} yaw:${fmt(yaw, 2)} °`)
      return
    }
    if (type === 0x02 && len >= 12) {
      const v = [0, 2, 4, 6, 8, 10].map((i) => w.i16be(off + i))
      sink.samples(['acc.x', 'acc.y', 'acc.z', 'gyro.x', 'gyro.y', 'gyro.z'], v)
      sink.frame(`ANO sensor acc:${v[0]},${v[1]},${v[2]} gyro:${v[3]},${v[4]},${v[5]}`)
      return
    }
    sink.frame(
      `ANO type:0x${type.toString(16).toUpperCase()} len:${len} ${hex(w.bytes(off, off + len))}`,
    )
  }
}
