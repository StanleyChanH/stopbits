import { describe, expect, it } from 'vitest'
import { Pipeline } from './Pipeline'

const enc = (s: string) => new TextEncoder().encode(s)

function jf(values: number[]): Uint8Array {
  const b = new Uint8Array(values.length * 4 + 4)
  const dv = new DataView(b.buffer)
  values.forEach((v, i) => dv.setFloat32(i * 4, v, true))
  new DataView(b.buffer).setFloat32(values.length * 4, Infinity, true) // 00 00 80 7F
  return b
}

describe('Pipeline', () => {
  it('auto-detects CSV and commits samples after locking', () => {
    const p = new Pipeline()
    for (let i = 0; i < 6; i++) p.ingestRx(enc(`${i},${i * 2},${i * 3}\n`), i * 10)
    const s = p.snapshot()
    expect(s.detection.mode).toBe('locked')
    expect(s.detection.locked).toBe('csv')
    expect(s.channels.map((c) => c.name)).toEqual(['ch1', 'ch2', 'ch3'])
    // The first lines are consumed by detection; the rest are plotted.
    expect(s.counters.frames).toBeGreaterThanOrEqual(2)
    expect(s.counters.frames).toBeLessThan(6)
  })

  it('prefers labeled over CSV for name:value rows', () => {
    const p = new Pipeline()
    for (let i = 0; i < 5; i++) p.ingestRx(enc(`temp:${20 + i},hum:${60 - i}\n`), i * 10)
    expect(p.snapshot().detection.locked).toBe('labeled')
  })

  it('prefers Teleplot over labeled for > prefixed rows', () => {
    const p = new Pipeline()
    for (let i = 0; i < 5; i++) p.ingestRx(enc(`>a:${i} b:${i * 2}\n`), i * 10)
    expect(p.snapshot().detection.locked).toBe('teleplot')
  })

  it('prefers FireWater over CSV for prefixed rows', () => {
    const p = new Pipeline()
    for (let i = 0; i < 5; i++) p.ingestRx(enc(`imu:${i},${i * 2}\n`), i * 10)
    expect(p.snapshot().detection.locked).toBe('firewater')
  })

  it('auto-detects a binary protocol (JustFloat) from raw bytes', () => {
    const p = new Pipeline()
    for (let i = 0; i < 6; i++) p.ingestRx(jf([i, Math.sin(i)]), i * 10)
    const s = p.snapshot()
    expect(s.detection.locked).toBe('justfloat')
    expect(s.channels.map((c) => c.name)).toEqual(['ch1', 'ch2'])
    expect(s.counters.frames).toBeGreaterThanOrEqual(2)
  })

  it('never commits duplicate channels from near-identical parsers', () => {
    const p = new Pipeline()
    for (let i = 0; i < 20; i++) p.ingestRx(enc(`${i},${i}\n`), i)
    const s = p.snapshot()
    expect(s.channels).toHaveLength(2)
    expect(s.channels[0].stats.count).toBe(s.counters.frames)
  })

  it('a manually selected protocol commits from the first line', () => {
    const p = new Pipeline({ protocol: 'labeled' })
    p.ingestRx(enc('x:1,y:2\n'), 0)
    const s = p.snapshot()
    expect(s.detection).toMatchObject({ mode: 'locked', locked: 'labeled' })
    expect(s.counters.frames).toBe(1)
    expect(s.channels.map((c) => c.name)).toEqual(['x', 'y'])
  })

  it("with protocol 'off' still renders terminal lines", () => {
    const p = new Pipeline({ protocol: 'off' })
    p.ingestRx(enc('hello 1,2,3\n'), 0)
    const s = p.snapshot()
    expect(s.detection.mode).toBe('off')
    expect(s.lines.map((l) => l.text)).toEqual(['hello 1,2,3'])
    expect(s.channels).toHaveLength(0)
  })

  it('always produces terminal lines, even when nothing parses', () => {
    const p = new Pipeline()
    for (let i = 0; i < 3; i++) p.ingestRx(enc('boot: step ' + i + ' ok\r\n'), i)
    const s = p.snapshot()
    expect(s.lines).toHaveLength(3)
    expect(s.lines[0]).toMatchObject({ dir: 'rx', text: 'boot: step 0 ok' })
    expect(s.detection.locked).toBeNull()
  })

  it('echoes TX as a tx line and never parses it', () => {
    const p = new Pipeline({ protocol: 'csv' })
    p.ingestTx(enc('ping\n'), 5)
    p.ingestTx(new Uint8Array([0xaa, 0x55, 0x01, 0x00, 0x00]), 6)
    const s = p.snapshot()
    expect(s.lines.map((l) => l.dir)).toEqual(['tx', 'tx'])
    expect(s.lines[1].text).toContain('[hex 5 B] AA 55')
    expect(s.counters.txBytes).toBe(10)
    expect(s.counters.frames).toBe(0)
  })

  it('escapes control characters for display', () => {
    const p = new Pipeline({ protocol: 'off' })
    p.ingestRx(enc('a\x1b[31mb\x00\n'), 0)
    expect(p.snapshot().lines[0].text).toBe('a\\x1b[31mb\\x00')
  })

  it('folds terminal lines beyond the pending cap and reports the count', () => {
    const p = new Pipeline({ protocol: 'off', maxLinesPending: 1000, maxLinesPerSnapshot: 400 })
    for (let i = 0; i < 3000; i++) p.ingestRx(enc(`line ${i}\n`), i)
    const s1 = p.snapshot()
    // 2000 rows folded during ingest (queue overflow); the 1000 survivors drain over 3 snapshots.
    expect(s1.counters.foldedLines).toBe(2000)
    expect(s1.foldedLines).toBe(2000)
    expect(s1.lines).toHaveLength(400)
    expect(s1.lines[0].text).toBe('line 2000')
    const s2 = p.snapshot()
    expect(s2.foldedLines).toBe(0)
    expect(s2.lines).toHaveLength(400)
    expect(p.snapshot().lines).toHaveLength(200)
    expect(p.snapshot().lines).toHaveLength(0)
  })

  it('cuts a terminator-less line into flagged rows', () => {
    const p = new Pipeline({ protocol: 'off', maxLineBytes: 64 })
    p.ingestRx(new Uint8Array(10 * 1024).fill(0x41), 0)
    p.ingestRx(enc('\n'), 1)
    const s = p.snapshot()
    expect(s.lines).toHaveLength(160) // 10 KiB / 64 B
    expect(s.lines.every((l) => l.truncated && l.text.length === 64)).toBe(true)
    expect(s.counters.truncatedLines).toBe(160)
  })

  it('counts raw ring overflow', () => {
    const p = new Pipeline({ protocol: 'off', rawCapacity: 1024 })
    p.ingestRx(new Uint8Array(4096), 0)
    expect(p.snapshot().counters.ringOverflow).toBe(3072)
    expect(p.drainRaw()).toHaveLength(1024)
  })

  it('mirrors a capped raw tail into every snapshot', () => {
    const p = new Pipeline({ protocol: 'off', rawTailBytes: 256 })
    p.ingestRx(new Uint8Array(1000).fill(7), 0)
    const s = p.snapshot()
    expect(s.rawTail).toHaveLength(256)
    expect(s.rawTail.every((b) => b === 7)).toBe(true)
    expect(p.snapshot().rawTail).toHaveLength(0)
  })

  it('produces decimated traces for the requested view and visible channels', () => {
    const p = new Pipeline({ protocol: 'csv' })
    for (let i = 0; i <= 100; i++) p.ingestRx(enc(`${i},${i * 2}\n`), i) // t = 0..100 ms
    p.setView(0, 101, 50, [1])
    const s = p.snapshot()
    expect(s.traces).toHaveLength(1)
    expect(s.traces[0].id).toBe(1)
    expect(s.traces[0].n.reduce((a, b) => a + b, 0)).toBe(101)
    expect(s.traces[0].max[49]).toBeCloseTo(200, 5)
    expect(s.channels[0].stats).toMatchObject({ count: 101, min: 0, max: 100, last: 100 })
    expect(s.channels[0].stats.rate).toBeCloseTo(1000, 0)
  })

  it('enforces the channel limit with a visible notice', () => {
    const p = new Pipeline({ protocol: 'csv', maxChannels: 2 })
    p.ingestRx(enc('1,2,3\n'), 0)
    const s = p.snapshot()
    expect(s.channels).toHaveLength(2)
    expect(s.lines.some((l) => l.dir === 'sys' && l.text.includes('channel limit'))).toBe(true)
  })

  it('exports CSV grouped by timestamp', () => {
    const p = new Pipeline({ protocol: 'labeled' })
    p.ingestRx(enc('a:1,b:2\n'), 10)
    p.ingestRx(enc('a:3,c:4\n'), 20)
    const csv = p.exportCsv()
    expect(csv).toBe('t_ms,a,b,c\n10,1,2,\n20,3,,4\n')
  })

  it('configure() switches protocols and capacities mid-stream', () => {
    const p = new Pipeline({ protocol: 'csv' })
    p.ingestRx(enc('1,2\n'), 0)
    p.configure({ protocol: 'labeled' })
    const s = p.snapshot()
    expect(s.detection.locked).toBe('labeled')
    expect(s.channels).toHaveLength(0) // a new protocol starts a fresh channel table
    p.ingestRx(enc('x:5\n'), 1)
    expect(p.snapshot().channels.map((c) => c.name)).toEqual(['x'])
    p.configure({ protocol: 'auto' })
    expect(p.detection.mode).toBe('auto')
    p.configure({ protocol: 'labeled', sampleCapacity: 10 })
    p.ingestRx(enc('y:1\n'), 2)
    expect(p.exportCsv()).toContain('y')
  })

  it('clear() resets counters, channels and lines', () => {
    const p = new Pipeline({ protocol: 'csv' })
    p.ingestRx(enc('1,2\n'), 0)
    p.clear()
    const s = p.snapshot()
    expect(s.channels).toHaveLength(0)
    expect(s.lines).toHaveLength(0)
    expect(s.counters.rxBytes).toBe(0)
    expect(s.detection.mode).toBe('locked')
  })

  it('redetect() forgets a verdict and re-scores from zero (regression: stale counters re-locked CSV)', () => {
    const p = new Pipeline()
    for (let i = 0; i < 50; i++) p.ingestRx(enc(`${i},${i}\n`), i)
    expect(p.detection.locked).toBe('csv')
    p.redetect()
    expect(p.detection.locked).toBeNull()
    // Now a WitMotion stream: 0x55 packets with valid checksums.
    const pkt = (type: number, data: number[]) => {
      const b = new Uint8Array(11)
      b[0] = 0x55
      b[1] = type
      data.forEach((d, i) => (b[2 + i] = d))
      let s = 0
      for (let i = 0; i < 10; i++) s += b[i]
      b[10] = s & 0xff
      return b
    }
    for (let i = 0; i < 6; i++) p.ingestRx(pkt(0x53, [1, 0, 2, 0, 3, 0, 0, 0]), 100 + i)
    const s = p.snapshot()
    expect(s.detection.locked).toBe('witmotion')
    expect(s.channels.map((c) => c.name)).toEqual(['roll', 'pitch', 'yaw'])
    expect(s.detection.scores).toEqual({ witmotion: 1 })
  })

  it('clear() resets parser scores too', () => {
    const p = new Pipeline()
    for (let i = 0; i < 10; i++) p.ingestRx(enc(`${i},${i}\n`), i)
    p.clear()
    expect(p.snapshot().detection.locked).toBeNull()
  })

  it('a custom frame config is honoured when the protocol is selected', () => {
    const p = new Pipeline({
      protocol: 'custom',
      custom: {
        header: [0xa5],
        lengthField: null,
        trailer: [0x5a],
        fields: [{ name: 'v', type: 'u16be' }],
        checksum: null,
      },
    })
    p.ingestRx(Uint8Array.from([0xa5, 0x01, 0x02, 0x5a]), 0)
    const s = p.snapshot()
    expect(s.channels[0]).toMatchObject({ name: 'v', unit: undefined })
    expect(s.channels[0].stats.last).toBe(0x0102)
    expect(s.frames[0].text).toContain('v:258.000')
  })

  it('scores are exposed for the UI while detecting', () => {
    const p = new Pipeline()
    p.ingestRx(enc('1,2\n'), 0)
    p.ingestRx(enc('x:1\n'), 1)
    const s = p.snapshot()
    expect(s.detection.mode).toBe('auto')
    expect(s.detection.scores.csv).toBe(0)
    expect(s.detection.scores.labeled).toBe(0) // needs ≥ 3 hits
    expect(typeof s.detection.scores.justfloat).toBe('number')
  })
})
