import type { BinaryProtocol, ParseSink } from './types'
import { ByteWindow } from './util'

/**
 * 山外 (ShanWai) smart-car frame: `03 FC | int16 BE × N | FC 03`. No length field and no
 * checksum — the channel count is whatever fits between the two markers. A `FC 03` inside the
 * data can end a frame early; that is a property of the protocol, not of this parser.
 */
export class ShanwaiProtocol implements BinaryProtocol {
  readonly id = 'shanwai'
  readonly kind = 'binary' as const
  ok = 0
  bad = 0

  private readonly w = new ByteWindow(1024)

  feedBytes(bytes: Uint8Array, sink: ParseSink): void {
    this.w.feed(bytes, () => this.drain(sink))
  }

  private drain(sink: ParseSink): void {
    for (;;) {
      const h = this.w.find([0x03, 0xfc])
      if (h < 0) {
        // Keep a partial header in case `03 FC` is split across chunks.
        this.w.keepHeaderSuffix([[0x03, 0xfc]])
        return
      }
      if (h > 0) {
        this.w.drop(h)
        continue
      }
      // Need the header, at least one int16, and a tail.
      if (this.w.length < 6) return
      const t = this.w.find([0xfc, 0x03], 4)
      if (t < 0) return
      const payload = t - 2
      if (payload % 2 !== 0) {
        this.bad++
        this.w.drop(1)
        continue
      }
      const n = payload >> 1
      const names: string[] = new Array(n)
      const values: number[] = new Array(n)
      for (let i = 0; i < n; i++) {
        values[i] = this.w.i16be(2 + i * 2)
        names[i] = `ch${i + 1}`
      }
      this.ok++
      sink.samples(names, values)
      this.w.drop(t + 2)
    }
  }

  reset(): void {
    this.w.clear()
  }
}
