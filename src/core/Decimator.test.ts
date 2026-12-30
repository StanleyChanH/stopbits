import { describe, expect, it } from 'vitest'
import { decimate, TraceBuffer } from './Decimator'
import { SampleRing } from './SampleRing'

const fill = (pairs: Array<[number, number]>) => {
  const r = new SampleRing(pairs.length + 4)
  for (const [t, v] of pairs) r.push(t, v)
  return r
}

describe('decimate', () => {
  it('puts each sample in the right time bucket', () => {
    const ring = fill([
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
    ])
    const out = decimate(ring, 0, 4, new TraceBuffer(4), 7)
    expect(out.id).toBe(7)
    expect([...out.n]).toEqual([1, 1, 1, 1])
    expect([...out.min]).toEqual([1, 2, 3, 4])
    expect([...out.max]).toEqual([1, 2, 3, 4])
  })

  it('keeps the extremes when many samples share a bucket (spikes never vanish)', () => {
    const ring = fill([
      [0, 5],
      [1, 100],
      [2, -3],
      [3, 5],
    ])
    const out = decimate(ring, 0, 4, new TraceBuffer(1), 0)
    expect(out.n[0]).toBe(4)
    expect(out.min[0]).toBe(-3)
    expect(out.max[0]).toBe(100)
    expect(out.first[0]).toBe(5)
    expect(out.last[0]).toBe(5)
  })

  it('only considers samples inside [t0, t1)', () => {
    const ring = fill([
      [0, 1],
      [10, 2],
      [20, 3],
      [30, 4],
    ])
    const out = decimate(ring, 10, 30, new TraceBuffer(2), 0)
    expect([...out.n]).toEqual([1, 1])
    expect([...out.min]).toEqual([2, 3])
  })

  it('holds the previous value across empty buckets', () => {
    const ring = fill([
      [0, 1],
      [100, 2],
    ])
    const out = decimate(ring, 0, 100, new TraceBuffer(4), 0)
    expect([...out.n]).toEqual([1, 0, 0, 0])
    expect([...out.min]).toEqual([1, 1, 1, 1])
    expect([...out.max]).toEqual([1, 1, 1, 1])
  })

  it('back-fills the leading gap with the first value', () => {
    const ring = fill([
      [50, 9],
      [90, 1],
    ])
    const out = decimate(ring, 0, 100, new TraceBuffer(5), 0)
    // 5 buckets of 20 ms: 50 → bucket 2, 90 → bucket 4.
    expect([...out.n]).toEqual([0, 0, 1, 0, 1])
    expect([...out.min]).toEqual([9, 9, 9, 9, 1])
    expect([...out.max]).toEqual([9, 9, 9, 9, 1])
  })

  it('returns an empty trace for an empty ring or a zero span', () => {
    expect([...decimate(new SampleRing(4), 0, 10, new TraceBuffer(3), 0).n]).toEqual([0, 0, 0])
    const ring = fill([
      [1, 1],
      [2, 2],
    ])
    expect([...decimate(ring, 5, 5, new TraceBuffer(3), 0).n]).toEqual([0, 0, 0])
  })

  it('reuses the buffer between calls (no reallocation when the size is the same)', () => {
    const buf = new TraceBuffer(8)
    const before = buf.min
    decimate(fill([[0, 1]]), 0, 10, buf, 0)
    expect(buf.min).toBe(before)
    buf.resize(16)
    expect(buf.buckets).toBe(16)
    buf.resize(16)
    expect(buf.buckets).toBe(16)
  })
})
