import type { ParseSink, TextProtocol } from './types'
import { parseNumeric } from './util'

export type CsvDelimiter = 'auto' | ',' | ';' | '\t' | ' '

const isNumericToken = (s: string) => parseNumeric(s) !== null
const hasLabelSep = (s: string) => /^[^:=]+[:=]/.test(s)

/**
 * Plain numeric rows: `1.2,3.4,5.6`. With `allowPrefix` this also covers VOFA+'s FireWater
 * format `any:1.2,3.4\n`. A first row of pure labels (`a,b,c`) becomes the channel names.
 */
export class CsvProtocol implements TextProtocol {
  readonly kind = 'text' as const
  ok = 0
  bad = 0
  private header: string[] | null = null

  constructor(
    readonly id: 'csv' | 'firewater',
    private delimiter: CsvDelimiter = 'auto',
    private allowPrefix = false,
  ) {}

  feedLine(line: string, sink: ParseSink): boolean {
    let s = line.trim()
    if (!s) return false
    if (this.allowPrefix) {
      const colon = s.indexOf(':')
      // A prefix is a short label with no digits before ':' (so `12:30` timestamps survive).
      if (colon > 0 && colon < 32 && !/^[-+.\d]/.test(s) && !/\d/.test(s.slice(0, colon))) {
        s = s.slice(colon + 1).trim()
      }
    }
    const parts = this.split(s).filter(Boolean)
    if (parts.length === 0) return false

    if (this.header === null && !isNumericToken(parts[0]) && !parts.some(hasLabelSep)) {
      this.header = parts
      return false
    }

    const values: number[] = []
    for (const p of parts) {
      const v = parseNumeric(p)
      if (v === null) {
        this.bad++
        return false
      }
      values.push(v)
    }
    const names =
      this.header && this.header.length === values.length
        ? this.header
        : values.map((_, i) => `ch${i + 1}`)
    this.ok++
    sink.samples(names, values)
    return true
  }

  reset(): void {
    this.header = null
  }

  private split(s: string): string[] {
    switch (this.delimiter) {
      case 'auto':
        if (s.includes(',')) return s.split(',')
        if (s.includes(';')) return s.split(';')
        if (s.includes('\t')) return s.split('\t')
        return s.split(/\s+/)
      case ' ':
        return s.split(/\s+/)
      default:
        return s.split(this.delimiter)
    }
  }
}

/**
 * One `name:value` or `name = value` pair, optionally with `|attr=val` suffixes, followed by
 * a separator or the end of the line. Sticky: every match must start where the previous one
 * ended, so a line is accepted only when it is entirely made of pairs.
 */
const PAIR = /\s*([^,:;=\s|]+?)\s*[:=]\s*([^,:;=\s|]+)(\|[^,;\s]*)?(?:\s*[,;]\s*|\s+|$)/y

/**
 * `name:value` / `name=value` pairs — the Arduino Serial Plotter convention, and the
 * `temperature = 25.4` shape that printf-style sensor firmware emits. With `requirePrefix`
 * it is Teleplot's `>name:value name2:value2` (attributes like `|unit=V` are honoured).
 */
export class LabeledProtocol implements TextProtocol {
  readonly kind = 'text' as const
  ok = 0
  bad = 0

  constructor(
    readonly id: 'labeled' | 'teleplot',
    private requirePrefix = false,
  ) {}

  feedLine(line: string, sink: ParseSink): boolean {
    let s = line.trim()
    if (this.requirePrefix) {
      if (!s.startsWith('>')) return false
      s = s.slice(1).trim()
    }
    if (!s) return false
    // A leading '>' is Teleplot's; leave those lines to the Teleplot parser.
    if (!this.requirePrefix && s.startsWith('>')) return false
    const names: string[] = []
    const values: number[] = []
    let anyUnit = false
    const units: (string | undefined)[] = []
    PAIR.lastIndex = 0
    while (PAIR.lastIndex < s.length) {
      const m = PAIR.exec(s)
      const v = m ? parseNumeric(m[2]) : null
      if (!m || v === null) {
        this.bad++
        return false
      }
      names.push(m[1])
      values.push(v)
      const unit = m[3] ? attr(m[3], 'unit') : undefined
      if (unit) anyUnit = true
      units.push(unit)
    }
    if (names.length === 0) return false
    this.ok++
    sink.samples(names, values, anyUnit ? units : undefined)
    return true
  }

  reset(): void {}
}

function attr(attrs: string, key: string): string | undefined {
  for (const a of attrs.split('|')) {
    const eq = a.indexOf('=')
    if (eq > 0 && a.slice(0, eq).trim() === key) return a.slice(eq + 1).trim()
  }
  return undefined
}

/** One JSON object (or numeric array) per line; numeric leaves become channels named by path. */
export class JsonlProtocol implements TextProtocol {
  readonly id = 'jsonl'
  readonly kind = 'text' as const
  ok = 0
  bad = 0

  feedLine(line: string, sink: ParseSink): boolean {
    const s = line.trim()
    if (!s.startsWith('{') && !s.startsWith('[')) return false
    let obj: unknown
    try {
      obj = JSON.parse(s)
    } catch {
      this.bad++
      return false
    }
    const names: string[] = []
    const values: number[] = []
    if (Array.isArray(obj)) {
      obj.forEach((x, i) => {
        if (typeof x === 'number' && Number.isFinite(x)) {
          names.push(`ch${i + 1}`)
          values.push(x)
        }
      })
    } else if (typeof obj === 'object' && obj !== null) {
      flatten(obj as Record<string, unknown>, '', names, values, 0)
    } else {
      this.bad++
      return false
    }
    if (values.length === 0) return false
    this.ok++
    sink.samples(names, values)
    return true
  }

  reset(): void {}
}

function flatten(
  o: Record<string, unknown>,
  prefix: string,
  names: string[],
  values: number[],
  depth: number,
): void {
  if (depth > 6) return
  for (const [k, v] of Object.entries(o)) {
    const name = prefix ? `${prefix}.${k}` : k
    if (typeof v === 'number' && Number.isFinite(v)) {
      names.push(name)
      values.push(v)
    } else if (Array.isArray(v)) {
      v.forEach((x, i) => {
        if (typeof x === 'number' && Number.isFinite(x)) {
          names.push(`${name}[${i}]`)
          values.push(x)
        }
      })
    } else if (v && typeof v === 'object') {
      flatten(v as Record<string, unknown>, name, names, values, depth + 1)
    }
  }
}

/** User-supplied regular expression. Named groups become channel names; otherwise `chN`. */
export class RegexProtocol implements TextProtocol {
  readonly id = 'regex'
  readonly kind = 'text' as const
  ok = 0
  bad = 0
  pattern = ''
  private re: RegExp | null = null

  constructor(pattern = '') {
    this.setPattern(pattern)
  }

  feedLine(line: string, sink: ParseSink): boolean {
    const re = this.re
    if (!re) return false
    const m = re.exec(line)
    if (!m) return false
    let names: string[]
    let values: number[]
    if (m.groups) {
      names = Object.keys(m.groups).filter((k) => m.groups?.[k] !== undefined)
      values = names.map((k) => Number(m.groups?.[k]))
    } else if (m.length > 1) {
      values = m.slice(1).map(Number)
      names = values.map((_, i) => `ch${i + 1}`)
    } else {
      values = [Number(m[0])]
      names = ['ch1']
    }
    if (values.length === 0 || values.some((v) => !Number.isFinite(v))) {
      this.bad++
      return false
    }
    this.ok++
    sink.samples(names, values)
    return true
  }

  setPattern(pattern: string, flags = ''): void {
    this.pattern = pattern
    try {
      this.re = pattern ? new RegExp(pattern, flags) : null
    } catch {
      this.re = null
    }
  }

  reset(): void {}
}
