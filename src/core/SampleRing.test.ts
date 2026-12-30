import { describe, expect, it } from 'vitest'
import { SampleRing } from './SampleRing'

describe('SampleRing', () => {
  it('keeps insertion order and overwrites the oldest when full', () => {
    const r = new SampleRing(3)
    for (let i = 0; i < 5; i++) r.push(i * 10, i)
    expect(r.length).toBe(3)
    expect([0, 1, 2].map((i) => r.valueAt(i))).toEqual([2, 3, 4])
    expect([0, 1, 2].map((i) => r.timeAt(i))).toEqual([20, 30, 40])
  })

  it('lowerBound finds the first sample at or after a time', () => {
    const r = new SampleRing(10)
    ;[10, 20, 30, 40].forEach((t) => r.push(t, t))
    expect(r.lowerBound(5)).toBe(0)
    expect(r.lowerBound(20)).toBe(1)
    expect(r.lowerBound(25)).toBe(2)
    expect(r.lowerBound(100)).toBe(4)
  })

  it('lowerBound stays correct across the wrap point', () => {
    const r = new SampleRing(3)
    ;[10, 20, 30, 40, 50].forEach((t) => r.push(t, t)) // content 30,40,50
    expect(r.lowerBound(35)).toBe(1)
    expect(r.lowerBound(30)).toBe(0)
    expect(r.lowerBound(60)).toBe(3)
  })

  it('reports one or two contiguous physical segments', () => {
    const r = new SampleRing(4)
    ;[1, 2, 3, 4, 5, 6].forEach((t) => r.push(t, t)) // content 3..6, start phys = 2
    expect(r.segments(0, 4)).toEqual([
      [2, 4],
      [0, 2],
    ])
    expect(r.segments(1, 2)).toEqual([[3, 4]])
    expect(r.segments(3, 4)).toEqual([[1, 2]])
    expect(r.segments(0, 0)).toEqual([])
  })

  it('clear empties it', () => {
    const r = new SampleRing(2)
    r.push(1, 1)
    r.clear()
    expect(r.length).toBe(0)
    expect(r.segments(0, 1)).toEqual([])
  })
})
