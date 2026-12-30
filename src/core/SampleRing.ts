/**
 * Per-channel ring of (time, value) pairs. Backed by two Float64Arrays; `push` never allocates.
 * When full, the oldest samples are silently replaced — the history depth is a deliberate budget.
 */
export class SampleRing {
  readonly t: Float64Array
  readonly v: Float64Array
  private head = 0 // next write position
  private count = 0

  constructor(readonly capacity: number) {
    if (capacity <= 0) throw new Error('SampleRing capacity must be positive')
    this.t = new Float64Array(capacity)
    this.v = new Float64Array(capacity)
  }

  get length(): number {
    return this.count
  }

  push(time: number, value: number): void {
    this.t[this.head] = time
    this.v[this.head] = value
    this.head = this.head + 1 === this.capacity ? 0 : this.head + 1
    if (this.count < this.capacity) this.count++
  }

  /** Logical index of the oldest sample in physical coordinates. */
  get start(): number {
    return this.count < this.capacity ? 0 : this.head
  }

  /** Read a sample by logical index (0 = oldest). */
  at(i: number): { t: number; v: number } {
    const p = this.phys(i)
    return { t: this.t[p], v: this.v[p] }
  }

  timeAt(i: number): number {
    return this.t[this.phys(i)]
  }

  valueAt(i: number): number {
    return this.v[this.phys(i)]
  }

  /** Physical index of logical index i. */
  phys(i: number): number {
    const p = this.start + i
    return p >= this.capacity ? p - this.capacity : p
  }

  /** Logical index of the first sample with time ≥ target; `length` if none. */
  lowerBound(target: number): number {
    let lo = 0
    let hi = this.count
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (this.t[this.phys(mid)] < target) lo = mid + 1
      else hi = mid
    }
    return lo
  }

  /** Contiguous physical runs covering logical [from, to): one or two segments. */
  segments(from: number, to: number): Array<[number, number]> {
    const n = Math.max(0, Math.min(to, this.count) - from)
    if (n === 0) return []
    const p = this.phys(from)
    const first = Math.min(n, this.capacity - p)
    return first < n
      ? [
          [p, p + first],
          [0, n - first],
        ]
      : [[p, p + first]]
  }

  clear(): void {
    this.head = 0
    this.count = 0
  }
}
