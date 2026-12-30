/**
 * Bounded byte ring. Newest bytes win: when full, the oldest are overwritten and `overflow`
 * counts them. Never allocates after construction; `push` is a couple of memcpy calls.
 */
export class ByteRing {
  private readonly buf: Uint8Array
  private head = 0 // next write position
  private filled = 0

  overflow = 0

  constructor(readonly capacity: number) {
    if (capacity <= 0) throw new Error('ByteRing capacity must be positive')
    this.buf = new Uint8Array(capacity)
  }

  get length(): number {
    return this.filled
  }

  /** Index of the oldest byte in physical coordinates. */
  private get start(): number {
    return this.filled < this.capacity ? 0 : this.head
  }

  push(data: Uint8Array): void {
    const n = data.length
    if (n === 0) return
    if (n >= this.capacity) {
      // Only the tail fits.
      data.subarray(n - this.capacity).forEach((b, i) => (this.buf[i] = b))
      this.head = 0
      this.filled = this.capacity
      this.overflow += n - this.capacity
      return
    }
    const first = Math.min(n, this.capacity - this.head)
    this.buf.set(data.subarray(0, first), this.head)
    if (first < n) this.buf.set(data.subarray(first), 0)
    this.head = (this.head + n) % this.capacity
    if (this.filled + n > this.capacity) this.overflow += this.filled + n - this.capacity
    this.filled = Math.min(this.filled + n, this.capacity)
  }

  /** Copy `end - start` bytes out, indices relative to the oldest stored byte. */
  slice(start: number, end: number): Uint8Array {
    const s = Math.max(0, start)
    const e = Math.min(end, this.filled)
    if (e <= s) return new Uint8Array(0)
    const out = new Uint8Array(e - s)
    const phys = this.start + s
    const first = Math.min(e - s, this.capacity - phys)
    out.set(this.buf.subarray(phys, phys + first), 0)
    if (first < e - s) out.set(this.buf.subarray(0, e - s - first), first)
    return out
  }

  clear(): void {
    this.head = 0
    this.filled = 0
  }
}
