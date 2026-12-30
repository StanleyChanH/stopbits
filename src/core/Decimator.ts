import type { SampleRing } from './SampleRing'
import type { Trace } from './types'

/**
 * Reusable trace output. One per channel, resized only when the pixel bucket count changes.
 * The worker fills it every snapshot and `postMessage` structured-clones it to the UI.
 */
export class TraceBuffer implements Trace {
  id = -1
  n: Uint32Array
  min: Float32Array
  max: Float32Array
  first: Float32Array
  last: Float32Array

  constructor(buckets: number) {
    this.n = new Uint32Array(buckets)
    this.min = new Float32Array(buckets)
    this.max = new Float32Array(buckets)
    this.first = new Float32Array(buckets)
    this.last = new Float32Array(buckets)
  }

  get buckets(): number {
    return this.n.length
  }

  resize(buckets: number): void {
    if (buckets === this.buckets) return
    this.n = new Uint32Array(buckets)
    this.min = new Float32Array(buckets)
    this.max = new Float32Array(buckets)
    this.first = new Float32Array(buckets)
    this.last = new Float32Array(buckets)
  }
}

/**
 * Min/max/first/last per horizontal bucket — the oscilloscope way to draw more samples than
 * pixels. Every spike survives because each bucket keeps its extremes, and the cost is one pass
 * over the samples in view, independent of how many there are per bucket.
 *
 * Empty buckets are filled with the previous value (zero-order hold) so sparse or irregular
 * streams draw as continuous steps instead of vanishing between samples. `n` stays 0 for those,
 * so a renderer can tell holds from real data.
 */
export function decimate(
  ring: SampleRing,
  t0: number,
  t1: number,
  out: TraceBuffer,
  id: number,
): TraceBuffer {
  out.id = id
  const { n, min, max, first, last } = out
  const buckets = n.length
  n.fill(0)
  const span = t1 - t0
  if (span <= 0 || buckets === 0 || ring.length === 0) return out

  const from = ring.lowerBound(t0)
  const scale = buckets / span
  let done = false
  for (const [p0, p1] of ring.segments(from, ring.length)) {
    for (let p = p0; p < p1; p++) {
      const t = ring.t[p]
      if (t >= t1) {
        done = true
        break
      }
      let b = ((t - t0) * scale) | 0
      if (b >= buckets) b = buckets - 1
      const v = ring.v[p]
      if (n[b] === 0) {
        min[b] = max[b] = first[b] = last[b] = v
        n[b] = 1
      } else {
        if (v < min[b]) min[b] = v
        if (v > max[b]) max[b] = v
        last[b] = v
        n[b]++
      }
    }
    if (done) break
  }

  // Holds: leading gap takes the first real value; interior gaps take the previous value.
  let firstReal = -1
  for (let b = 0; b < buckets; b++) {
    if (n[b] !== 0) {
      firstReal = b
      break
    }
  }
  if (firstReal < 0) return out
  const lead = last[firstReal]
  for (let b = 0; b < firstReal; b++) min[b] = max[b] = first[b] = last[b] = lead
  let prev = lead
  for (let b = firstReal; b < buckets; b++) {
    if (n[b] === 0) min[b] = max[b] = first[b] = last[b] = prev
    else prev = last[b]
  }
  return out
}
