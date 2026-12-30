import { describe, expect, it } from 'vitest'
import { collector } from '../testing'
import { crc16, sum8 } from '../checksum'
import { CustomFrameProtocol, type CustomFrameConfig } from './customFrame'

const f32le = (v: number) => {
  const b = new Uint8Array(4)
  new DataView(b.buffer).setFloat32(0, v, true)
  return [...b]
}
const i16le = (v: number) => [v & 0xff, (v >> 8) & 0xff]

const BASE: CustomFrameConfig = {
  header: [0xaa, 0x55],
  lengthField: { size: 1, endian: 'le', mode: 'payload' },
  trailer: [],
  fields: [
    { name: 'cmd', type: 'u8' },
    { name: 'value', type: 'i16le', unit: 'ticks' },
    { name: 'temp', type: 'f32le', scale: 1, unit: '°C' },
  ],
  checksum: { type: 'sum8', from: 'header', endian: 'le' },
}

function build(payload: number[], cfg: CustomFrameConfig, check: number[] = []): Uint8Array {
  const lf = cfg.lengthField
  const lfBytes = lf
    ? lf.size === 1
      ? [payload.length]
      : lf.endian === 'le'
        ? i16le(payload.length)
        : [payload.length >> 8, payload.length & 0xff]
    : []
  const body = [...cfg.header, ...lfBytes, ...payload]
  const cs = cfg.checksum
  let csBytes = check
  if (cs && cs.type !== 'none' && check.length === 0) {
    const from = cs.from === 'header' ? 0 : cfg.header.length
    if (cs.type === 'sum8') csBytes = [sum8(Uint8Array.from(body), from)]
    else if (cs.type === 'crc16-modbus') {
      const c = crc16(Uint8Array.from(body), from, body.length, 'modbus')
      csBytes = cs.endian === 'le' ? [c & 0xff, c >> 8] : [c >> 8, c & 0xff]
    }
  }
  return Uint8Array.from([...body, ...csBytes, ...cfg.trailer])
}

describe('CustomFrameProtocol', () => {
  it('decodes a AA 55 | LEN | payload | SUM8 frame', () => {
    const p = new CustomFrameProtocol(BASE)
    const c = collector()
    p.feedBytes(build([0x01, ...i16le(-1234), ...f32le(25.5)], BASE), c.sink)
    expect(p.ok).toBe(1)
    const s = c.samples[0]
    expect(s.names).toEqual(['cmd', 'value', 'temp'])
    expect(s.values).toEqual([1, -1234, 25.5])
    expect(s.units).toEqual([undefined, 'ticks', '°C'])
    expect(c.frames[0]).toContain('temp:25.500')
  })

  it('supports CRC16-Modbus (LE) with a CRLF trailer and total-length mode', () => {
    const cfg: CustomFrameConfig = {
      ...BASE,
      lengthField: { size: 2, endian: 'le', mode: 'total' },
      trailer: [0x0d, 0x0a],
      checksum: { type: 'crc16-modbus', from: 'afterHeader', endian: 'le' },
    }
    const payload = [0x02, ...i16le(777), ...f32le(-3.5)]
    const total = 2 + 2 + payload.length + 2 + 2
    const p = new CustomFrameProtocol(cfg)
    const c = collector()
    // Build by hand so the length field counts the whole frame.
    const lfBytes = i16le(total)
    const body = [...cfg.header, ...lfBytes, ...payload]
    const crc = crc16(Uint8Array.from(body), cfg.header.length, body.length, 'modbus')
    const f = Uint8Array.from([...body, crc & 0xff, crc >> 8, 0x0d, 0x0a])
    p.feedBytes(f, c.sink)
    expect(p.ok).toBe(1)
    expect(c.samples[0].values).toEqual([2, 777, -3.5])
  })

  it('applies a scale factor', () => {
    const cfg: CustomFrameConfig = {
      ...BASE,
      fields: [{ name: 'voltage', type: 'u16be', scale: 0.001, unit: 'V' }],
    }
    const p = new CustomFrameProtocol(cfg)
    const c = collector()
    p.feedBytes(build([0x0b, 0xb8], cfg), c.sink) // 3000 → 3.000 V
    expect(c.samples[0].values).toEqual([3])
  })

  it('rejects a wrong length, checksum or trailer and resynchronises', () => {
    const p = new CustomFrameProtocol(BASE)
    const c = collector()
    const good = build([0x01, ...i16le(5), ...f32le(1)], BASE)
    const badLen = build([0x01, ...i16le(5), ...f32le(1)], BASE)
    badLen[2] = 99
    const badSum = good.slice()
    badSum[badSum.length - 1] ^= 0x55
    p.feedBytes(new Uint8Array([...badLen, ...badSum, ...good]), c.sink)
    expect(p.bad).toBeGreaterThanOrEqual(2)
    expect(p.ok).toBe(1)
    expect(c.samples).toHaveLength(1)
  })

  it('works without a length field or checksum (fixed layout)', () => {
    const cfg: CustomFrameConfig = {
      header: [0xa5],
      lengthField: null,
      trailer: [0x5a],
      fields: [
        { name: 'x', type: 'i16le' },
        { name: 'y', type: 'i16le' },
      ],
      checksum: null,
    }
    const p = new CustomFrameProtocol(cfg)
    const c = collector()
    p.feedBytes(
      Uint8Array.from([0xa5, ...i16le(1), ...i16le(2), 0x5a, 0xa5, ...i16le(3), ...i16le(4), 0x5a]),
      c.sink,
    )
    expect(p.ok).toBe(2)
    expect(c.samples[1].values).toEqual([3, 4])
  })

  it('configure() swaps the layout at runtime', () => {
    const p = new CustomFrameProtocol(BASE)
    const c = collector()
    p.configure({ ...BASE, header: [0x7e] })
    p.feedBytes(build([0x01, ...i16le(9), ...f32le(0)], { ...BASE, header: [0x7e] }), c.sink)
    expect(p.ok).toBe(1)
  })

  it('emits only a frame line when there are no fields', () => {
    const cfg: CustomFrameConfig = { ...BASE, fields: [] }
    const p = new CustomFrameProtocol(cfg)
    const c = collector()
    p.feedBytes(build([1, 2, 3], cfg), c.sink)
    expect(p.ok).toBe(1)
    expect(c.samples).toHaveLength(0)
    expect(c.frames[0]).toContain('FRAME')
  })
})
