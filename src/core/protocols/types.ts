import type { DecodedFrame } from '../types'

/** Where a parser sends its results. One sink is created per ingested chunk so every emit
 *  carries the chunk's receive time without the parser needing to know about clocks. */
export interface ParseSink {
  /** Human-readable decode of one frame, for the terminal's frame view. */
  frame(text: string): void
  /** Channel values sampled at the same instant. Arrays are aligned. */
  samples(names: string[], values: number[], units?: (string | undefined)[]): void
  /** A candidate frame failed validation (checksum, length, layout). */
  badFrame(): void
}

export interface ProtocolStats {
  ok: number
  bad: number
}

export interface TextProtocol extends ProtocolStats {
  readonly id: string
  readonly kind: 'text'
  /** Try to parse one complete line. True if the line matched this protocol. */
  feedLine(line: string, sink: ParseSink): boolean
  reset(): void
}

export interface BinaryProtocol extends ProtocolStats {
  readonly id: string
  readonly kind: 'binary'
  /** Consume raw bytes in arrival order. Keeps internal state between calls. */
  feedBytes(bytes: Uint8Array, sink: ParseSink): void
  reset(): void
}

export type Protocol = TextProtocol | BinaryProtocol

export type Decoded = DecodedFrame
