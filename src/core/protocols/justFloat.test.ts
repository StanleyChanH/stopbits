import { describe, expect, it } from 'vitest'
import { collector } from '../testing'
import { JustFloatProtocol } from './justFloat'
import { sum8 } from '../checksum'
import { WitMotionProtocol } from './witMotion'

const TAIL = [0x00, 0x00, 0x80, 0x7f]

function frame(values: number[]): Uint8Array {
  const b = Buffer.alloc(values.length * 4 + 4)
  values.forEach((v, i) => b.writeFloatLE(v, i * 4))
  TAIL.forEach((t, i) => (b[values.length * 4 + i] = t))
  return new Uint8Array(b)
}

describe('JustFloatProtocol', () => {
  it('parses the 4-channel vector from the VOFA+ documentation', () => {
    const bytes = Uint8Array.from([
      0xbf, 0x10, 0x59, 0x3f, 0xb1, 0x02, 0x95, 0x3e, 0x57, 0xa6, 0x16, 0xbe, 0x7b, 0x4d, 0x7f,
      0xbf, 0x00, 0x00, 0x80, 0x7f,
    ])
    const p = new JustFloatProtocol()
    const c = collector()
    p.feedBytes(bytes, c.sink)
    expect(p.ok).toBe(1)
    expect(c.samples[0].names).toEqual(['ch1', 'ch2', 'ch3', 'ch4'])
    // Expected values read with Node's own decoder (Buffer.readFloatLE), the reference here.
    const ref = [0, 4, 8, 12].map((o) => Buffer.from(bytes).readFloatLE(o))
    expect(c.samples[0].values).toEqual(ref)
    expect(ref[0]).toBeCloseTo(0.8479, 3)
    expect(ref[3]).toBeCloseTo(-0.9974, 3)
  })

  it('round-trips floats and handles any channel count', () => {
    const p = new JustFloatProtocol()
    const c = collector()
    const bytes = frame([1, -2.5, 1e-9, 123456.78, 0, -0, 7, 8])
    p.feedBytes(bytes, c.sink)
    const ref = Array.from({ length: 8 }, (_, i) => Buffer.from(bytes).readFloatLE(i * 4))
    expect(c.samples[0].values).toEqual(ref) // float32-exact
    expect(ref[3]).toBe(123456.78125)
    expect(p.bad).toBe(0)
  })

  it('reassembles frames split at every possible byte boundary', () => {
    const bytes = frame([3.25, -1.5])
    const p = new JustFloatProtocol()
    const c = collector()
    for (const b of bytes) p.feedBytes(Uint8Array.of(b), c.sink)
    expect(c.samples[0].values).toEqual([3.25, -1.5])
  })

  it('resynchronises after joining mid-stream and counts one bad frame', () => {
    const p = new JustFloatProtocol()
    const c = collector()
    // Three stray bytes before a tail cannot be a whole float: the frame is rejected.
    const garbage = Uint8Array.from([0x7b, 0x4d, 0x7f, 0x00, 0x00, 0x80, 0x7f])
    p.feedBytes(garbage, c.sink)
    expect(p.bad).toBe(1)
    p.feedBytes(frame([9.5]), c.sink)
    expect(p.ok).toBe(1)
    expect(c.samples[0].values).toEqual([9.5])
  })

  it('never grows without bound when no tail ever arrives', () => {
    const p = new JustFloatProtocol(16)
    const c = collector()
    const chunk = new Uint8Array(64 * 1024).fill(0x41)
    for (let i = 0; i < 16; i++) p.feedBytes(chunk, c.sink) // 1 MB, no tail
    expect(p.ok).toBe(0)
    expect(p.bad).toBe(0)
    // The first real frame merges with the trailing noise (there is no header to sync on) and
    // is rejected as over the channel cap; the next one parses cleanly.
    p.feedBytes(new Uint8Array([...frame([1.5]), ...frame([2.5])]), c.sink)
    expect(p.bad).toBe(1)
    expect(p.ok).toBe(1)
    expect(c.samples[0].values).toEqual([2.5])
  })

  it('rejects frames over the channel cap', () => {
    const p = new JustFloatProtocol(4)
    const c = collector()
    p.feedBytes(frame([1, 2, 3, 4, 5]), c.sink)
    expect(p.bad).toBe(1)
    expect(c.samples).toHaveLength(0)
  })

  it('parses every frame in a read chunk far larger than the parser window (regression)', () => {
    // Serial reads arrive in chunks of tens of KB; the window is 1 KB. Nothing may be lost.
    const p = new JustFloatProtocol()
    const c = collector()
    const one = frame([1.5, 2.5])
    const big = new Uint8Array(one.length * 2000)
    for (let i = 0; i < 2000; i++) big.set(one, i * one.length)
    p.feedBytes(big, c.sink)
    expect(p.ok).toBe(2000)
    expect(p.bad).toBe(0)
    expect(c.samples).toHaveLength(2000)
  })
})

describe('WitMotionProtocol', () => {
  function pkt(type: number, data: number[]): Uint8Array {
    const b = new Uint8Array(11)
    b[0] = 0x55
    b[1] = type
    data.forEach((d, i) => (b[2 + i] = d))
    b[10] = sum8(b, 0, 10)
    return b
  }
  const i16le = (v: number) => [v & 0xff, (v >> 8) & 0xff]
  const raw = (deg: number) => Math.round((deg / 180) * 32768)

  it('decodes an angle packet (0x53)', () => {
    const p = new WitMotionProtocol()
    const c = collector()
    p.feedBytes(
      pkt(0x53, [...i16le(raw(-12.34)), ...i16le(raw(45)), ...i16le(raw(90)), ...i16le(0)]),
      c.sink,
    )
    expect(p.ok).toBe(1)
    expect(c.samples[0].names).toEqual(['roll', 'pitch', 'yaw'])
    expect(c.samples[0].values[0]).toBeCloseTo(-12.34, 1)
    expect(c.samples[0].values[1]).toBeCloseTo(45, 1)
    expect(c.samples[0].units).toEqual(['°', '°', '°'])
    expect(c.frames[0]).toContain('ANGLE')
  })

  it('decodes acceleration and quaternion packets', () => {
    const c = collector()
    const p = new WitMotionProtocol()
    const acc = pkt(0x51, [...i16le(2048), ...i16le(0), ...i16le(-2048), ...i16le(0)])
    const q = new Uint8Array(11)
    q[0] = 0x55
    q[1] = 0x59
    new DataView(q.buffer).setFloat32(2, 1, true)
    new DataView(q.buffer).setFloat32(6, 0.5, true)
    q[10] = sum8(q, 0, 10)
    p.feedBytes(new Uint8Array([...acc, ...q]), c.sink)
    expect(c.samples[0].names).toEqual(['acc.x', 'acc.y', 'acc.z'])
    expect(c.samples[0].values).toEqual([1, 0, -1]) // 2048/32768*16 g
    expect(c.samples[1].names[0]).toBe('quat.w')
    expect(c.samples[1].values[0]).toBe(1)
  })

  it('drops packets with a bad checksum and recovers on the next one', () => {
    const p = new WitMotionProtocol()
    const c = collector()
    const good = pkt(0x53, [...i16le(raw(10)), ...i16le(0), ...i16le(0), ...i16le(0)])
    const corrupt = good.slice()
    corrupt[3] ^= 0xff
    p.feedBytes(new Uint8Array([...corrupt, ...good]), c.sink)
    expect(p.bad).toBe(1)
    expect(p.ok).toBe(1)
    expect(c.samples).toHaveLength(1)
  })

  it('skips noise before a header without counting it as a bad frame', () => {
    const p = new WitMotionProtocol()
    const c = collector()
    p.feedBytes(new Uint8Array([1, 2, 3, ...pkt(0x53, [0, 0, 0, 0, 0, 0, 0, 0])]), c.sink)
    expect(p.bad).toBe(0)
    expect(p.ok).toBe(1)
  })

  it('an extra 0x55 before a packet is a candidate header that fails validation', () => {
    const p = new WitMotionProtocol()
    const c = collector()
    p.feedBytes(new Uint8Array([0x55, ...pkt(0x53, [0, 0, 0, 0, 0, 0, 0, 0])]), c.sink)
    expect(p.bad).toBe(1)
    expect(p.ok).toBe(1)
  })
})
