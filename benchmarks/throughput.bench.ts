/*
 * Throughput smoke tests. These are not micro-benchmarks: they feed realistic serial floods
 * through the full Pipeline and assert generous budgets — roughly 4× slower than a dev
 * laptop — so they never flake on shared CI runners, while still catching a regression that
 * turns a linear path into a quadratic one. The console lines carry the real numbers.
 * Run: pnpm bench   (also part of `vitest run`).
 */
import { describe, expect, it } from 'vitest'
import { Pipeline } from '../src/core/Pipeline'

const MB = 1024 * 1024
const enc = (s: string) => new TextEncoder().encode(s)

/** Feed `bytes` in chunks of `chunkSize`, snapshotting every ~33 ms of virtual time. */
function feed(
  p: Pipeline,
  bytes: Uint8Array,
  chunkSize: number,
): { snapshots: number; lines: number } {
  let snapshots = 0
  let lines = 0
  let t = 0
  for (let off = 0; off < bytes.length; off += chunkSize) {
    p.ingestRx(bytes.subarray(off, Math.min(off + chunkSize, bytes.length)), t)
    t += 1
    if ((off / chunkSize) % 33 === 32) {
      const s = p.snapshot()
      snapshots++
      lines += s.lines.length
    }
  }
  return { snapshots, lines }
}

function jf(values: number[]): Uint8Array {
  const b = new Uint8Array(values.length * 4 + 4)
  const dv = new DataView(b.buffer)
  values.forEach((v, i) => dv.setFloat32(i * 4, v, true))
  dv.setFloat32(values.length * 4, Infinity, true)
  return b
}

describe('throughput', () => {
  it('parses 4 MB of CSV (≥ 0.5 MB/s floor) and keeps every buffer bounded', () => {
    const p = new Pipeline({ protocol: 'csv' })
    const lines: string[] = []
    for (let i = 0; i < 115_000; i++) lines.push(`${i},${Math.sin(i)},${i * 3},-1.5\n`) // ~38 B each
    const bytes = enc(lines.join(''))
    expect(bytes.length).toBeGreaterThan(4 * MB)
    const t0 = performance.now()
    const res = feed(p, bytes, 4096)
    const secs = (performance.now() - t0) / 1000
    const s = p.snapshot()
    console.log(
      `CSV: ${(bytes.length / MB).toFixed(1)} MB in ${secs.toFixed(2)} s → ${(
        bytes.length /
        MB /
        secs
      ).toFixed(1)} MB/s, ${s.counters.frames} frames, ${res.snapshots} snapshots, ${
        res.lines
      } lines rendered`,
    )
    expect(secs).toBeLessThan(bytes.length / (0.5 * MB)) // floor: 0.5 MB/s (dev laptop: ~4)
    expect(s.counters.frames).toBeGreaterThan(114_000)
    expect(s.channels).toHaveLength(4)
    expect(s.channels[1].stats.count).toBe(p.opts.statsWindow) // stats window, not the ring
    expect(p.sampleCount(1)).toBe(p.opts.sampleCapacity) // ring full, never larger
  })

  it('parses 4 MB of JustFloat (≥ 1 MB/s floor)', () => {
    const p = new Pipeline({ protocol: 'justfloat' })
    const frame = jf([1, 2, 3, 4, 5, 6])
    const frames = Math.ceil((4 * MB) / frame.length)
    const bytes = new Uint8Array(frames * frame.length)
    for (let i = 0; i < frames; i++) bytes.set(frame, i * frame.length)
    const t0 = performance.now()
    feed(p, bytes, 4096)
    const secs = (performance.now() - t0) / 1000
    const s = p.snapshot()
    console.log(
      `JustFloat: 4.0 MB in ${secs.toFixed(2)} s → ${(4 / secs).toFixed(1)} MB/s, ${s.counters.frames} frames`,
    )
    expect(secs).toBeLessThan(4) // floor: 1 MB/s (dev laptop: ~10)
    expect(s.counters.frames).toBe(frames)
    expect(s.channels).toHaveLength(6)
  })

  it('survives 4 MB with no terminator at all (the VOFA+ freeze case)', () => {
    const p = new Pipeline({ protocol: 'auto', maxLineBytes: 4096 })
    const bytes = new Uint8Array(4 * MB).fill(0x41)
    const t0 = performance.now()
    const res = feed(p, bytes, 4096)
    const secs = (performance.now() - t0) / 1000
    const s = p.snapshot()
    console.log(
      `No-terminator flood: 4.0 MB in ${secs.toFixed(2)} s, ${s.counters.truncatedLines} cut lines, ${s.channels.length} channels`,
    )
    expect(secs).toBeLessThan(8)
    // Every 4 KB of A's becomes one cut line; the UI only ever receives a bounded slice.
    expect(s.counters.truncatedLines).toBeGreaterThan(900)
    expect(res.lines).toBeLessThanOrEqual(res.snapshots * p.opts.maxLinesPerSnapshot)
    expect(p.exportCsv()).toBe('t_ms\n') // nothing parsed as data
  })

  it('decimating a full 100k-sample ring for 8 channels stays under 25 ms', () => {
    const p = new Pipeline({ protocol: 'csv' })
    const chunk = enc('1.5,2.5,3.5,4.5,5.5,6.5,7.5,8.5\n')
    for (let i = 0; i < 100_000; i++) p.ingestRx(chunk, i)
    p.setView(0, 100_000, 1920, null)
    p.snapshot() // warm
    const t0 = performance.now()
    for (let i = 0; i < 20; i++) p.snapshot()
    const perCall = (performance.now() - t0) / 20
    console.log(`Decimate 8 × 100k samples → 1920 buckets: ${perCall.toFixed(2)} ms per snapshot`)
    expect(perCall).toBeLessThan(25) // dev laptop: ~5 ms; a quadratic path would be in the hundreds
  })
})
