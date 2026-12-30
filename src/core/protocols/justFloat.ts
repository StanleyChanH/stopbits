import type { BinaryProtocol, ParseSink } from './types'
import { ByteWindow } from './util'

/**
 * VOFA+ "JustFloat": N little-endian IEEE-754 floats followed by the tail `00 00 80 7F`
 * (which is +inf). No header, length, checksum or channel count — the tail is the only
 * delimiter and the channel count is inferred from the bytes in front of it.
 *
 * Because anything can precede the tail, this parser never trusts the first bytes it sees:
 * anything between the last good frame and a tail that is not a multiple of four is garbage
 * (we joined mid-stream) and is discarded. A stream that never sends a tail cannot make the
 * window grow: it is trimmed to one maximum-size frame.
 */
const TAIL = [0x00, 0x00, 0x80, 0x7f]

export class JustFloatProtocol implements BinaryProtocol {
  readonly id = 'justfloat'
  readonly kind = 'binary' as const
  ok = 0
  bad = 0

  private readonly w = new ByteWindow(1024)

  constructor(private maxChannels = 64) {}

  feedBytes(bytes: Uint8Array, sink: ParseSink): void {
    this.w.feed(bytes, () => this.drain(sink))
  }

  private drain(sink: ParseSink): void {
    for (;;) {
      const tail = this.w.find(TAIL)
      if (tail < 0) {
        this.w.trimTo(this.maxChannels * 4)
        return
      }
      const n = tail / 4
      if (tail === 0 || tail % 4 !== 0 || n > this.maxChannels) {
        this.bad++
        this.w.drop(tail + 4)
        continue
      }
      const names: string[] = new Array(n)
      const values: number[] = new Array(n)
      for (let i = 0; i < n; i++) {
        values[i] = this.w.f32le(i * 4)
        names[i] = `ch${i + 1}`
      }
      this.ok++
      sink.samples(names, values)
      this.w.drop(tail + 4)
    }
  }

  reset(): void {
    this.w.clear()
  }
}
