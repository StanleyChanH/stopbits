import { describe, expect, it } from 'vitest'
import { DEFAULT_CUSTOM_FRAME } from '../core/protocols'
import { DEFAULT_SERIAL, type SerialSettings } from '../core/types'
import type { Preset } from './settings'
import { parsePresetFile } from './presets'

const doc = (presets: unknown[]) =>
  JSON.stringify({ app: 'stopbits', kind: 'presets', version: 1, presets })

describe('parsePresetFile', () => {
  it('reads the document Export writes and a bare array alike', () => {
    const p = { name: 'imu', serial: { baudRate: 921600 }, protocol: 'justfloat' }
    for (const text of [doc([p]), JSON.stringify([p])]) {
      const out = parsePresetFile(text)!
      expect(out).toHaveLength(1)
      expect(out[0]).toMatchObject({ name: 'imu', protocol: 'justfloat', regex: '' })
      expect(out[0].serial).toEqual({ ...DEFAULT_SERIAL, baudRate: 921600 })
    }
  })

  it('returns null for anything that is not a preset list', () => {
    expect(parsePresetFile('not json')).toBeNull()
    expect(parsePresetFile('{"presets": "nope"}')).toBeNull()
    expect(parsePresetFile('42')).toBeNull()
    expect(parsePresetFile('{"hello": 1}')).toBeNull()
  })

  it('skips nameless entries and replaces garbage with defaults instead of trusting it', () => {
    const out = parsePresetFile(
      doc([
        { serial: {} },
        { name: '  ' },
        {
          name: 'x'.repeat(60),
          protocol: 'nope',
          serial: { baudRate: 'fast', dataBits: 9, parity: 'mark', stopBits: 3 },
          regex: 5,
        },
      ]),
    )!
    expect(out.map((p) => p.name)).toEqual(['x'.repeat(40)])
    expect(out[0].protocol).toBe('auto')
    expect(out[0].serial).toEqual(DEFAULT_SERIAL)
    expect(out[0].regex).toBe('')
  })

  it('rebuilds the custom frame from validated parts only', () => {
    const out = parsePresetFile(
      doc([
        {
          name: 'f',
          custom: {
            header: 'AA 55',
            trailer: [0x5a, 300],
            lengthField: { size: 3, endian: 'le', mode: 'total' },
            fields: [
              { name: 'v', type: 'u16be', scale: 0.01, unit: 'V' },
              { name: '', type: 'f32le' },
              { name: 'w', type: 'float64' },
              { name: 'bad', type: 'f32le', scale: 'x' },
            ],
            checksum: { type: 'crc16-ccitt', from: 'middle', endian: 'be' },
          },
        },
      ]),
    )!
    const c = out[0].custom
    expect(c.header).toEqual([0xaa, 0x55]) // a string is not a byte list → default header
    expect(c.trailer).toEqual([]) // 300 is not a byte → the whole list is rejected
    expect(c.lengthField).toEqual({ size: 1, endian: 'le', mode: 'total' })
    expect(c.fields.map((f) => f.type)).toEqual(['u16be', 'f32le', 'f32le']) // the nameless one is dropped
    expect(c.fields[0]).toEqual({ name: 'v', type: 'u16be', scale: 0.01, unit: 'V' })
    expect(c.fields[2].scale).toBeUndefined()
    expect(c.checksum).toEqual({ type: 'crc16-ccitt', from: 'header', endian: 'be' })
  })

  it('treats a "none" or unknown checksum as no checksum', () => {
    const a = parsePresetFile(doc([{ name: 'a', custom: { checksum: { type: 'none' } } }]))!
    const b = parsePresetFile(doc([{ name: 'b', custom: { checksum: { type: 'md5' } } }]))!
    expect(a[0].custom.checksum).toBeNull()
    expect(b[0].custom.checksum).toBeNull()
  })

  it('clamps the demo settings', () => {
    const out = parsePresetFile(
      doc([{ name: 's', demo: { format: 'carrier-pigeon', rateHz: 1e9 } }]),
    )!
    expect(out[0].demo).toEqual({ format: 'csv', rateHz: 2000 })
  })

  it('round-trips a saved preset unchanged', () => {
    const serial: SerialSettings = { ...DEFAULT_SERIAL, baudRate: 230400, parity: 'even' }
    const preset: Preset = {
      name: 'lab',
      serial,
      protocol: 'custom',
      regex: 'T=(?<t>\\d+)',
      custom: DEFAULT_CUSTOM_FRAME,
      demo: { format: 'witmotion', rateHz: 200 },
    }
    expect(parsePresetFile(doc([preset]))).toEqual([preset])
    expect(parsePresetFile(doc([]))).toEqual([])
  })
})
