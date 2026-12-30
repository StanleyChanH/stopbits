import { describe, expect, it } from 'vitest'
import { LineAssembler } from './LineAssembler'

const enc = (s: string) => new TextEncoder().encode(s)
const texts = (ls: { text: string; truncated: boolean }[]) => ls.map((l) => l.text)

describe('LineAssembler', () => {
  it('splits on \\n', () => {
    const a = new LineAssembler()
    expect(texts(a.push(enc('hello\nworld\n')))).toEqual(['hello', 'world'])
  })

  it('joins chunks that split a line in half', () => {
    const a = new LineAssembler()
    expect(a.push(enc('ab'))).toEqual([])
    expect(texts(a.push(enc('c\nd\n')))).toEqual(['abc', 'd'])
  })

  it('treats CRLF as one terminator and strips the CR', () => {
    const a = new LineAssembler()
    expect(texts(a.push(enc('a\r\nb\r\n')))).toEqual(['a', 'b'])
  })

  it('flush emits a trailing partial line', () => {
    const a = new LineAssembler()
    expect(texts(a.push(enc('partial'), true))).toEqual(['partial'])
    expect(a.pending).toBe(0)
  })

  it("doesn't leak an empty line for a trailing terminator", () => {
    const a = new LineAssembler()
    expect(a.push(enc('x\n')).length).toBe(1)
    expect(a.push(enc(''), true)).toEqual([])
  })

  it('splits an over-long line into cut rows instead of dropping bytes silently', () => {
    const a = new LineAssembler(4)
    const out = a.push(enc('abcdefgh\nok\n'))
    expect(out.slice(0, 2)).toEqual([
      { text: 'abcd', truncated: true },
      { text: 'efgh', truncated: true },
    ])
    expect(out[2]).toEqual({ text: 'ok', truncated: false })
    expect(a.pending).toBe(0)
  })

  it('marks the tail piece of a cut line as truncated and keeps its remainder', () => {
    const a = new LineAssembler(4)
    const out = a.push(enc('abcdef\n'))
    expect(out).toEqual([
      { text: 'abcd', truncated: true },
      { text: 'ef', truncated: true },
    ])
  })

  it('never grows without bound when no terminator ever arrives, yet keeps emitting rows', () => {
    const a = new LineAssembler(8)
    const chunk = new Uint8Array(64 * 1024).fill(65)
    let rows = 0
    for (let i = 0; i < 32; i++) rows += a.push(chunk).length // 2 MB, no newline
    // 64 KiB is an exact multiple of 8, so each chunk's last piece waits for the next chunk
    // to prove the line continues: exactly one piece is pending at any time.
    expect(a.pending).toBe(8)
    expect(rows).toBe((2 * 1024 * 1024) / 8 - 1)
    // The terminator flushes that last piece (still a cut line) and adds no empty row.
    const out = a.push(enc('\n'))
    expect(out).toEqual([{ text: 'AAAAAAAA', truncated: true }])
    expect(a.pending).toBe(0)
  })

  it('re-assembles UTF-8 characters split across chunks', () => {
    const a = new LineAssembler()
    const bytes = enc('你好\n')
    expect(a.push(bytes.subarray(0, 1))).toEqual([])
    expect(a.push(bytes.subarray(1, 4))).toEqual([])
    expect(texts(a.push(bytes.subarray(4)))).toEqual(['你好'])
  })

  it("'any' mode: CR, LF and CRLF all terminate, CRLF counts once", () => {
    const a = new LineAssembler(64, 'any')
    expect(texts(a.push(enc('a\rb\nc\r\nd')))).toEqual(['a', 'b', 'c'])
    expect(texts(a.push(enc('\n'), true))).toEqual(['d'])
  })

  it("'any' mode: a CR at the end of one chunk and LF at the start of the next is one terminator", () => {
    const a = new LineAssembler(64, 'any')
    expect(texts(a.push(enc('x\r')))).toEqual(['x'])
    expect(texts(a.push(enc('\ny\r\n')))).toEqual(['y'])
  })

  it("'\\r' mode splits on CR only", () => {
    const a = new LineAssembler(64, '\r')
    expect(texts(a.push(enc('a\rb\n'))).slice(0, 1)).toEqual(['a'])
  })

  it('reset discards the line in progress', () => {
    const a = new LineAssembler()
    a.push(enc('abc'))
    a.reset()
    expect(a.push(enc('def\n'))).toEqual([{ text: 'def', truncated: false }])
  })
})
