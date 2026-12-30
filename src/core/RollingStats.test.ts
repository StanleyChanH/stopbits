import { describe, expect, it } from 'vitest'
import { RollingStats } from './RollingStats'

describe('RollingStats', () => {
  it('computes min/max/mean/stddev over pushed values', () => {
    const s = new RollingStats(16)
    ;[2, 4, 4, 4, 5, 5, 7, 9].forEach((v, i) => s.push(i * 10, v))
    const r = s.get()
    expect(r.count).toBe(8)
    expect(r.min).toBe(2)
    expect(r.max).toBe(9)
    expect(r.mean).toBe(5)
    expect(r.stddev).toBeCloseTo(Math.sqrt(4), 9)
    expect(r.last).toBe(9)
    expect(r.rate).toBeCloseTo((7 / 70) * 1000, 9)
    expect(r.spanMs).toBe(70)
  })

  it('evicts the oldest sample once the window is full', () => {
    const s = new RollingStats(4)
    ;[100, 1, 2, 3, 4].forEach((v, i) => s.push(i, v))
    const r = s.get()
    expect(r.count).toBe(4)
    expect(r.min).toBe(1)
    expect(r.max).toBe(4)
    expect(r.mean).toBe(2.5)
  })

  it('reports zeros for an empty window', () => {
    expect(new RollingStats(8).get()).toEqual({
      count: 0,
      min: 0,
      max: 0,
      mean: 0,
      stddev: 0,
      last: 0,
      rate: 0,
      spanMs: 0,
    })
  })

  it('rate is 0 when every sample shares a timestamp', () => {
    const s = new RollingStats(4)
    s.push(5, 1)
    s.push(5, 2)
    expect(s.get().rate).toBe(0)
  })

  it('clear resets everything', () => {
    const s = new RollingStats(4)
    s.push(0, 3)
    s.clear()
    expect(s.get().count).toBe(0)
    s.push(0, 1)
    expect(s.get().mean).toBe(1)
  })
})
