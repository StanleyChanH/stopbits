/**
 * Streaming line splitter with a hard per-line cap.
 *
 * The cap is the whole point: a device that never sends a terminator must never make the
 * buffer grow without bound — and the user must still see something. When a line reaches
 * `maxLineBytes` it is emitted immediately as a `truncated` row and the rest of the line
 * continues as further rows until a terminator arrives. Degrade visibly, don't die silently.
 */

export interface LineOut {
  text: string
  truncated: boolean
}

export type Terminator = '\n' | '\r' | 'any'

export class LineAssembler {
  private buf = new Uint8Array(1024)
  private len = 0
  private cut = false
  private lastWasCr = false

  constructor(
    private maxLineBytes = 4096,
    private terminator: Terminator = '\n',
    private decoder = new TextDecoder('utf-8'),
  ) {
    if (maxLineBytes < 1) throw new Error('maxLineBytes must be ≥ 1')
  }

  /** Bytes buffered for the line in progress. */
  get pending(): number {
    return this.len
  }

  push(bytes: Uint8Array, flush = false): LineOut[] {
    const out: LineOut[] = []
    let start = 0
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i]
      // "Previous byte was CR" must be tracked on every byte, not just terminators, or a lone
      // "\r" followed later by "\n" would be mistaken for a CRLF pair.
      const prevWasCr = this.lastWasCr
      this.lastWasCr = b === 0x0d
      if (!this.isTerm(b)) continue
      // In 'any' mode CRLF is a single terminator: swallow the \n that directly follows a \r.
      if (this.terminator === 'any' && b === 0x0a && prevWasCr) {
        start = i + 1
        continue
      }
      this.append(bytes, start, i, out)
      // A tail piece after a cut is still part of a cut line; no tail and nothing buffered
      // means the cut rows already said it all.
      if (this.len > 0 || !this.cut) out.push(this.emit(this.cut))
      this.cut = false
      start = i + 1
    }
    this.append(bytes, start, bytes.length, out)
    if (flush && this.len > 0) out.push(this.emit(this.cut))
    return out
  }

  reset(): void {
    this.len = 0
    this.cut = false
    this.lastWasCr = false
  }

  private isTerm(b: number): boolean {
    if (this.terminator === '\n') return b === 0x0a
    if (this.terminator === '\r') return b === 0x0d
    return b === 0x0a || b === 0x0d
  }

  private append(bytes: Uint8Array, start: number, end: number, out: LineOut[]): void {
    let i = start
    while (i < end) {
      if (this.len === this.maxLineBytes) {
        out.push(this.emit(true))
        this.cut = true
      }
      const take = Math.min(this.maxLineBytes - this.len, end - i)
      this.ensure(this.len + take)
      this.buf.set(bytes.subarray(i, i + take), this.len)
      this.len += take
      i += take
    }
  }

  private emit(truncated: boolean): LineOut {
    // With a \n terminator, strip a trailing \r so CRLF endings never leak into the text.
    let end = this.len
    if (this.terminator === '\n' && end > 0 && this.buf[end - 1] === 0x0d) end--
    const text = end > 0 ? this.decoder.decode(this.buf.subarray(0, end)) : ''
    const line = { text, truncated }
    this.len = 0
    return line
  }

  private ensure(need: number): void {
    if (need <= this.buf.length) return
    let cap = this.buf.length
    while (cap < need) cap *= 2
    const next = new Uint8Array(cap)
    next.set(this.buf.subarray(0, this.len))
    this.buf = next
  }
}
