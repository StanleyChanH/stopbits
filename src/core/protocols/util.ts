/*
 * Helpers shared by the binary protocol parsers.
 */

/**
 * A bounded, contiguous byte window over the stream. Parsers push bytes, look for their
 * signature, read fields at logical offsets and drop consumed bytes. The window compacts
 * itself so the logical view is always one contiguous run — a DataView can read straight
 * from it. It never grows past `cap`: when the cap is hit the oldest bytes are dropped and
 * counted in `overflow`, so a stream that never matches cannot grow memory.
 */
export class ByteWindow {
  private buf: Uint8Array
  private view: DataView
  private start = 0
  private end = 0

  overflow = 0

  constructor(readonly cap: number) {
    this.buf = new Uint8Array(cap)
    this.view = new DataView(this.buf.buffer)
  }

  get length(): number {
    return this.end - this.start
  }

  push(bytes: Uint8Array): void {
    const n = bytes.length
    if (n === 0) return
    if (n >= this.cap) {
      const logical = this.length
      this.buf.set(bytes.subarray(n - this.cap))
      this.start = 0
      this.end = this.cap
      this.overflow += n - this.cap + logical
      return
    }
    if (this.length + n > this.cap) {
      const drop = this.length + n - this.cap
      this.start += drop
      this.overflow += drop
    }
    if (this.end + n > this.buf.length) {
      this.buf.copyWithin(0, this.start, this.end)
      this.end -= this.start
      this.start = 0
    }
    this.buf.set(bytes, this.end)
    this.end += n
  }

  /**
   * Push `bytes` and call `drain` after every piece of at most `cap / 2` bytes. Serial reads
   * arrive in chunks far larger than a parser's window; feeding them whole would overflow it
   * and silently lose everything but the tail.
   */
  feed(bytes: Uint8Array, drain: () => void): void {
    const step = this.cap >> 1
    for (let off = 0; off < bytes.length; off += step) {
      this.push(bytes.subarray(off, Math.min(off + step, bytes.length)))
      drain()
    }
  }

  /** Logical byte i. */
  at(i: number): number {
    return this.buf[this.start + i]
  }

  /** First logical index ≥ from where `pattern` matches, or -1. */
  find(pattern: ArrayLike<number>, from = 0): number {
    const first = pattern[0]
    const plen = pattern.length
    const last = this.end - plen
    for (let p = this.start + from; p <= last; p++) {
      if (this.buf[p] !== first) continue
      let k = 1
      while (k < plen && this.buf[p + k] === pattern[k]) k++
      if (k === plen) return p - this.start
    }
    return -1
  }

  /** Remove n bytes from the front. */
  drop(n: number): void {
    this.start += Math.min(n, this.length)
    if (this.start === this.end) {
      this.start = 0
      this.end = 0
    }
  }

  /** Remove everything, keeping the last `keep` bytes. */
  trimTo(keep: number): void {
    if (this.length > keep) this.drop(this.length - keep)
  }

  /**
   * After a failed header search: keep only the longest suffix that could be the start of one
   * of the patterns (a header split across chunks), drop the rest.
   */
  keepHeaderSuffix(patterns: ArrayLike<number>[]): void {
    let keep = 0
    for (const pat of patterns) {
      const maxK = Math.min(pat.length - 1, this.length)
      for (let k = maxK; k > keep; k--) {
        let ok = true
        for (let j = 0; j < k; j++) {
          if (this.u8(this.length - k + j) !== pat[j]) {
            ok = false
            break
          }
        }
        if (ok) {
          keep = k
          break
        }
      }
    }
    this.trimTo(keep)
  }

  /** A view of logical [start, end). Valid until the next push or drop. */
  bytes(start: number, end: number): Uint8Array {
    return this.buf.subarray(this.start + start, this.start + end)
  }

  clear(): void {
    this.start = 0
    this.end = 0
  }

  // ---- Aligned little/big-endian readers at a logical offset ----
  u8(i: number): number {
    return this.buf[this.start + i]
  }
  i8(i: number): number {
    return this.view.getInt8(this.start + i)
  }
  u16le(i: number): number {
    return this.view.getUint16(this.start + i, true)
  }
  u16be(i: number): number {
    return this.view.getUint16(this.start + i, false)
  }
  i16le(i: number): number {
    return this.view.getInt16(this.start + i, true)
  }
  i16be(i: number): number {
    return this.view.getInt16(this.start + i, false)
  }
  u32le(i: number): number {
    return this.view.getUint32(this.start + i, true)
  }
  u32be(i: number): number {
    return this.view.getUint32(this.start + i, false)
  }
  i32le(i: number): number {
    return this.view.getInt32(this.start + i, true)
  }
  i32be(i: number): number {
    return this.view.getInt32(this.start + i, false)
  }
  f32le(i: number): number {
    return this.view.getFloat32(this.start + i, true)
  }
  f32be(i: number): number {
    return this.view.getFloat32(this.start + i, false)
  }
}

/** Copy logical [start, end) out as a new array. */
export function windowBytes(w: ByteWindow, start: number, end: number): Uint8Array {
  return w.bytes(start, end).slice()
}

export function hex(bytes: Uint8Array, max = 32): string {
  const n = Math.min(bytes.length, max)
  let s = ''
  for (let i = 0; i < n; i++) s += bytes[i].toString(16).padStart(2, '0').toUpperCase() + ' '
  return (s + (bytes.length > max ? '…' : '')).trim()
}

export function hexByte(b: number): string {
  return b.toString(16).padStart(2, '0').toUpperCase()
}

const NUM = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/

/** Strict numeric token: rejects '', ' ', '0x1A', 'Infinity', 'NaN' that Number() would take. */
export function parseNumeric(s: string): number | null {
  const t = s.trim()
  if (!NUM.test(t)) return null
  const v = Number(t)
  return Number.isFinite(v) ? v : null
}

/** Fixed-point formatting that avoids "-0.00" and excessive trailing zeros. */
export function fmt(v: number, digits = 3): string {
  if (!Number.isFinite(v)) return v > 0 ? '∞' : v < 0 ? '-∞' : 'NaN'
  const s = v.toFixed(digits)
  return s === `-${(0).toFixed(digits)}` ? (0).toFixed(digits) : s
}

export function fieldSize(type: string): number {
  switch (type) {
    case 'u8':
    case 'i8':
      return 1
    case 'u16le':
    case 'u16be':
    case 'i16le':
    case 'i16be':
      return 2
    case 'f32le':
    case 'f32be':
    case 'u32le':
    case 'u32be':
    case 'i32le':
    case 'i32be':
      return 4
    default:
      return 0
  }
}

export function readField(w: ByteWindow, i: number, type: string): number {
  switch (type) {
    case 'u8':
      return w.u8(i)
    case 'i8':
      return w.i8(i)
    case 'u16le':
      return w.u16le(i)
    case 'u16be':
      return w.u16be(i)
    case 'i16le':
      return w.i16le(i)
    case 'i16be':
      return w.i16be(i)
    case 'u32le':
      return w.u32le(i)
    case 'u32be':
      return w.u32be(i)
    case 'i32le':
      return w.i32le(i)
    case 'i32be':
      return w.i32be(i)
    case 'f32le':
      return w.f32le(i)
    case 'f32be':
      return w.f32be(i)
    default:
      return NaN
  }
}
