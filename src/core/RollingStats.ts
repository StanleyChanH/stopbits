import type { ChannelStats } from './types'

/**
 * Statistics over the last `windowSize` samples of one channel, updated in O(1) per sample.
 * min/max are recomputed on read — a few thousand comparisons at most, 30×/s at most.
 */
export class RollingStats {
  private readonly t: Float64Array
  private readonly v: Float64Array
  private head = 0
  private count = 0
  private sum = 0
  private sumSq = 0

  constructor(readonly windowSize = 4096) {
    this.t = new Float64Array(windowSize)
    this.v = new Float64Array(windowSize)
  }

  push(time: number, value: number): void {
    if (this.count === this.windowSize) {
      const old = this.v[this.head]
      this.sum -= old
      this.sumSq -= old * old
    } else {
      this.count++
    }
    this.t[this.head] = time
    this.v[this.head] = value
    this.sum += value
    this.sumSq += value * value
    this.head = this.head + 1 === this.windowSize ? 0 : this.head + 1
  }

  private phys(i: number): number {
    const start = this.count < this.windowSize ? 0 : this.head
    const p = start + i
    return p >= this.windowSize ? p - this.windowSize : p
  }

  get(): ChannelStats {
    if (this.count === 0) {
      return { count: 0, min: 0, max: 0, mean: 0, stddev: 0, last: 0, rate: 0, spanMs: 0 }
    }
    const mean = this.sum / this.count
    let variance = this.sumSq / this.count - mean * mean
    if (variance < 0) variance = 0
    let mn = Infinity
    let mx = -Infinity
    for (let i = 0; i < this.count; i++) {
      const x = this.v[this.phys(i)]
      if (x < mn) mn = x
      if (x > mx) mx = x
    }
    const tFirst = this.t[this.phys(0)]
    const tLast = this.t[this.phys(this.count - 1)]
    const spanMs = tLast - tFirst
    const rate = this.count > 1 && spanMs > 0 ? ((this.count - 1) / spanMs) * 1000 : 0
    return {
      count: this.count,
      min: mn,
      max: mx,
      mean,
      stddev: Math.sqrt(variance),
      last: this.v[this.phys(this.count - 1)],
      rate,
      spanMs,
    }
  }

  clear(): void {
    this.head = 0
    this.count = 0
    this.sum = 0
    this.sumSq = 0
  }
}
