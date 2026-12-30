import { describe, expect, it } from 'vitest'
import { collector } from '../testing'
import { sum8 } from '../checksum'
import { AnoProtocol } from './ano'
import { ShanwaiProtocol } from './shanwai'
import { PmsProtocol } from './pms'
import { crc16 } from '../checksum'

const i16le = (v: number) => [v & 0xff, (v >> 8) & 0xff]
const i16be = (v: number) => [(v >> 8) & 0xff, v & 0xff]

function anoV7(func: number, data: number[]): Uint8Array {
  const head = [0xaa, 0x05, 0xaf, func, data.length, ...data]
  let add = 0
  head.forEach((b, i) => (add = (add + i * b) & 0xffff))
  return Uint8Array.from([...head, sum8(Uint8Array.from(head)), add & 0xff, (add >> 8) & 0xff])
}

function anoLegacy(type: number, data: number[]): Uint8Array {
  const head = [0xaa, 0xaa, type, data.length, ...data]
  return Uint8Array.from([...head, sum8(Uint8Array.from(head))])
}

describe('AnoProtocol', () => {
  it('decodes a V7 attitude frame', () => {
    const p = new AnoProtocol()
    const c = collector()
    p.feedBytes(anoV7(0x01, [...i16le(1234), ...i16le(-500), ...i16le(9000)]), c.sink)
    expect(p.ok).toBe(1)
    expect(c.samples[0].names).toEqual(['roll', 'pitch', 'yaw'])
    expect(c.samples[0].values).toEqual([12.34, -5, 90])
  })

  it('decodes a V7 user frame (0xF1) as int16 LE and emits a frame line', () => {
    const p = new AnoProtocol()
    const c = collector()
    p.feedBytes(anoV7(0xf2, [...i16le(100), ...i16le(-200)]), c.sink)
    expect(c.samples[0].names).toEqual(['f2.u0', 'f2.u1'])
    expect(c.samples[0].values).toEqual([100, -200])
    expect(c.frames[0]).toContain('ANO user')
  })

  it('decodes a legacy attitude frame (big-endian payload)', () => {
    const p = new AnoProtocol()
    const c = collector()
    p.feedBytes(anoLegacy(0x01, [...i16be(1234), ...i16be(-500), ...i16be(9000)]), c.sink)
    expect(c.samples[0].values).toEqual([12.34, -5, 90])
  })

  it('rejects a frame whose ADD_CHECK is wrong even when SUM8 is right', () => {
    const p = new AnoProtocol()
    const c = collector()
    const f = anoV7(0x01, [0, 0, 0, 0, 0, 0])
    f[f.length - 1] ^= 0x01
    p.feedBytes(f, c.sink)
    expect(p.bad).toBe(1)
    expect(p.ok).toBe(0)
  })

  it('rejects a frame whose SUM8 is wrong', () => {
    const p = new AnoProtocol()
    const c = collector()
    const f = anoLegacy(0x01, [0, 0, 0, 0, 0, 0])
    f[f.length - 1] ^= 0x10
    p.feedBytes(f, c.sink)
    expect(p.bad).toBe(1)
    expect(p.ok).toBe(0)
  })

  it('reassembles frames split across chunks byte by byte', () => {
    const p = new AnoProtocol()
    const c = collector()
    const f = anoV7(0x01, [...i16le(100), ...i16le(200), ...i16le(300)])
    for (const b of f) p.feedBytes(Uint8Array.of(b), c.sink)
    expect(p.ok).toBe(1)
    expect(c.samples[0].values).toEqual([1, 2, 3])
  })

  it('keeps a trailing 0xAA so a header split across chunks is not lost', () => {
    const p = new AnoProtocol()
    const c = collector()
    const f = anoLegacy(0x01, [0, 0, 0, 0, 0, 0])
    p.feedBytes(f.slice(0, 2), c.sink) // just "AA AA"
    p.feedBytes(f.slice(2), c.sink)
    expect(p.ok).toBe(1)
  })
})

describe('ShanwaiProtocol', () => {
  it('decodes int16 BE samples between 03 FC and FC 03', () => {
    const p = new ShanwaiProtocol()
    const c = collector()
    p.feedBytes(
      Uint8Array.from([0x03, 0xfc, ...i16be(100), ...i16be(-200), ...i16be(3), 0xfc, 0x03]),
      c.sink,
    )
    expect(p.ok).toBe(1)
    expect(c.samples[0].names).toEqual(['ch1', 'ch2', 'ch3'])
    expect(c.samples[0].values).toEqual([100, -200, 3])
  })

  it('skips noise and resynchronises', () => {
    const p = new ShanwaiProtocol()
    const c = collector()
    p.feedBytes(Uint8Array.from([9, 9, 9, 0x03, 0xfc, 0, 5, 0xfc, 0x03]), c.sink)
    expect(p.bad).toBe(0)
    expect(p.ok).toBe(1)
    expect(c.samples[0].values).toEqual([5])
  })

  it('counts a frame with an odd payload as bad', () => {
    const p = new ShanwaiProtocol()
    const c = collector()
    p.feedBytes(Uint8Array.from([0x03, 0xfc, 0, 5, 7, 0xfc, 0x03]), c.sink)
    expect(p.bad).toBe(1)
    expect(p.ok).toBe(0)
  })
})

describe('PmsProtocol', () => {
  /** One PMS frame: header, TLEN, `words` big-endian, version/error, checksum over all but the checksum. */
  function pms(words: number[], tlen = 28): Uint8Array {
    const b = new Uint8Array(tlen + 4)
    b[0] = 0x42
    b[1] = 0x4d
    b[2] = (tlen >> 8) & 0xff
    b[3] = tlen & 0xff
    words.forEach((w, i) => {
      b[4 + i * 2] = (w >> 8) & 0xff
      b[5 + i * 2] = w & 0xff
    })
    b[tlen] = 0x01 // version
    b[tlen + 1] = 0x00 // error
    let sum = 0
    for (let i = 0; i < tlen + 2; i++) sum += b[i]
    b[tlen + 2] = (sum >> 8) & 0xff
    b[tlen + 3] = sum & 0xff
    return b
  }

  it('decodes a PMS5003 frame into exactly the 12 data words', () => {
    const p = new PmsProtocol()
    const c = collector()
    p.feedBytes(pms([10, 23, 31, 9, 22, 30, 1200, 400, 50, 5, 1, 0]), c.sink)
    expect(p.ok).toBe(1)
    const s = c.samples[0]
    expect(s.names).toEqual([
      'pm1.0',
      'pm2.5',
      'pm10',
      'pm1.0_atm',
      'pm2.5_atm',
      'pm10_atm',
      'pm0.3',
      'pm0.5',
      'pm1.0_cnt',
      'pm2.5_cnt',
      'pm5',
      'pm10_cnt',
    ])
    expect(s.values).toEqual([10, 23, 31, 9, 22, 30, 1200, 400, 50, 5, 1, 0])
    expect(s.units?.[0]).toBe('µg/m³')
    expect(s.units?.[6]).toBe('#/0.1L')
    expect(c.frames[0]).toContain('PM2.5:23')
  })

  it('decodes the shorter PMS3003 frame (TLEN = 20) into 8 channels', () => {
    const p = new PmsProtocol()
    const c = collector()
    p.feedBytes(pms([7, 11, 13, 6, 10, 12, 900, 120], 20), c.sink)
    expect(p.ok).toBe(1)
    const s = c.samples[0]
    expect(s.names).toEqual([
      'pm1.0',
      'pm2.5',
      'pm10',
      'pm1.0_atm',
      'pm2.5_atm',
      'pm10_atm',
      'pm0.3',
      'pm0.5',
    ])
    expect(s.values).toEqual([7, 11, 13, 6, 10, 12, 900, 120])
    expect(s.names).not.toContain(undefined)
  })

  it('rejects a wrong checksum', () => {
    const p = new PmsProtocol()
    const c = collector()
    const f = pms([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    f[31] ^= 0xff
    p.feedBytes(f, c.sink)
    expect(p.bad).toBe(1)
    expect(p.ok).toBe(0)
  })
})

describe('crc16 on binary protocol vectors', () => {
  it('computes Modbus over a byte view', () => {
    expect(crc16(new TextEncoder().encode('123456789'), 0, 9, 'modbus')).toBe(0x4b37)
  })
})
