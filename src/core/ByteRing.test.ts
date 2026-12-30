import { describe, expect, it } from 'vitest'
import { ByteRing } from './ByteRing'

const seq = (n: number, from = 0) => Uint8Array.from({ length: n }, (_, i) => (from + i) & 0xff)

describe('ByteRing', () => {
  it('stores in order and reports length', () => {
    const r = new ByteRing(10)
    r.push(seq(4))
    expect(r.length).toBe(4)
    expect([...r.slice(0, 4)]).toEqual([0, 1, 2, 3])
  })

  it('wraps around without losing order', () => {
    const r = new ByteRing(8)
    r.push(seq(6))
    r.push(seq(5, 6)) // 6..10 → 11 bytes into 8 slots: 3 overflows, content 3..10
    expect(r.overflow).toBe(3)
    expect([...r.slice(0, r.length)]).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10].slice(-8))
  })

  it('handles a push larger than capacity (keeps the tail only)', () => {
    const r = new ByteRing(4)
    r.push(seq(10))
    expect(r.length).toBe(4)
    expect(r.overflow).toBe(6)
    expect([...r.slice(0, 4)]).toEqual([6, 7, 8, 9])
  })

  it('clamps slice ranges', () => {
    const r = new ByteRing(4)
    r.push(seq(3))
    expect([...r.slice(-5, 99)]).toEqual([0, 1, 2])
    expect(r.slice(5, 9).length).toBe(0)
  })

  it('clear resets content but keeps the overflow tally', () => {
    const r = new ByteRing(4)
    r.push(seq(6))
    r.clear()
    expect(r.length).toBe(0)
    expect(r.overflow).toBe(2)
  })

  it('refuses non-positive capacity', () => {
    expect(() => new ByteRing(0)).toThrow()
  })
})
