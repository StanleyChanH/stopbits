import { describe, expect, it } from 'vitest'
import { collector } from '../testing'
import { CsvProtocol, JsonlProtocol, LabeledProtocol, RegexProtocol } from './text'

describe('CsvProtocol', () => {
  it('parses comma rows into chN channels', () => {
    const p = new CsvProtocol('csv')
    const c = collector()
    expect(p.feedLine('1.5,-2,3e2', c.sink)).toBe(true)
    expect(c.samples[0]).toMatchObject({ names: ['ch1', 'ch2', 'ch3'], values: [1.5, -2, 300] })
    expect(p.ok).toBe(1)
  })

  it('auto-detects semicolon, tab and whitespace delimiters', () => {
    const c = collector()
    for (const l of ['1;2;3', '1\t2\t3', '1 2 3']) new CsvProtocol('csv').feedLine(l, c.sink)
    expect(c.samples.map((s) => s.values)).toEqual([
      [1, 2, 3],
      [1, 2, 3],
      [1, 2, 3],
    ])
  })

  it('uses a leading label row as channel names', () => {
    const p = new CsvProtocol('csv')
    const c = collector()
    expect(p.feedLine('temp,hum,press', c.sink)).toBe(false)
    expect(p.feedLine('25.3,60,1013', c.sink)).toBe(true)
    expect(c.samples[0].names).toEqual(['temp', 'hum', 'press'])
  })

  it('rejects rows with non-numeric tokens and counts them as bad', () => {
    const p = new CsvProtocol('csv')
    const c = collector()
    expect(p.feedLine('1,abc,3', c.sink)).toBe(false)
    expect(p.bad).toBe(1)
    expect(p.feedLine('', c.sink)).toBe(false)
    expect(p.bad).toBe(1)
  })

  it('rejects tokens Number() would accept (hex, Infinity)', () => {
    const p = new CsvProtocol('csv')
    const c = collector()
    expect(p.feedLine('0x1A,2', c.sink)).toBe(false)
    expect(p.feedLine('Infinity', c.sink)).toBe(false)
    expect(c.samples).toHaveLength(0)
  })

  it('FireWater variant strips a short alpha prefix but keeps timestamps', () => {
    const p = new CsvProtocol('firewater', 'auto', true)
    const c = collector()
    expect(p.feedLine('imu:1.2,3.4', c.sink)).toBe(true)
    expect(c.samples[0].values).toEqual([1.2, 3.4])
    expect(p.feedLine('12:30:45,7', c.sink)).toBe(false) // not a prefix; non-numeric row
  })

  it('reset forgets the header', () => {
    const p = new CsvProtocol('csv')
    const c = collector()
    p.feedLine('a,b', c.sink)
    p.reset()
    p.feedLine('1,2', c.sink)
    expect(c.samples[0].names).toEqual(['ch1', 'ch2'])
  })
})

describe('LabeledProtocol', () => {
  it('parses name:value pairs (Arduino Serial Plotter style)', () => {
    const p = new LabeledProtocol('labeled')
    const c = collector()
    expect(p.feedLine('temp:25.3,hum:60', c.sink)).toBe(true)
    expect(c.samples[0]).toMatchObject({ names: ['temp', 'hum'], values: [25.3, 60] })
  })

  it('parses name=value pairs with mixed separators and spaces around =', () => {
    const c = collector()
    new LabeledProtocol('labeled').feedLine('x = 1.5 y=-2;z=3', c.sink)
    expect(c.samples[0]).toMatchObject({ names: ['x', 'y', 'z'], values: [1.5, -2, 3] })
    new LabeledProtocol('labeled').feedLine('temperature = 25.40', c.sink)
    expect(c.samples[1]).toMatchObject({ names: ['temperature'], values: [25.4] })
  })

  it('tolerates a trailing separator', () => {
    const c = collector()
    expect(new LabeledProtocol('labeled').feedLine('a:1,b:2,', c.sink)).toBe(true)
    expect(c.samples[0].values).toEqual([1, 2])
  })

  it('requires every token to be a pair', () => {
    const p = new LabeledProtocol('labeled')
    const c = collector()
    expect(p.feedLine('a:1,2', c.sink)).toBe(false)
    expect(p.bad).toBe(1)
  })

  it('Teleplot variant requires the > prefix and reads |unit=', () => {
    const p = new LabeledProtocol('teleplot', true)
    const c = collector()
    expect(p.feedLine('a:1', c.sink)).toBe(false)
    expect(p.feedLine('>battery:12.1|unit=V|min=9 rpm:3000', c.sink)).toBe(true)
    expect(c.samples[0].names).toEqual(['battery', 'rpm'])
    expect(c.samples[0].units).toEqual(['V', undefined])
  })
})

describe('JsonlProtocol', () => {
  it('flattens nested objects by path', () => {
    const c = collector()
    expect(
      new JsonlProtocol().feedLine('{"temp":25.3,"imu":{"x":0.1,"y":-0.2},"name":"d1"}', c.sink),
    ).toBe(true)
    expect(c.samples[0]).toMatchObject({
      names: ['temp', 'imu.x', 'imu.y'],
      values: [25.3, 0.1, -0.2],
    })
  })

  it('expands numeric arrays', () => {
    const c = collector()
    new JsonlProtocol().feedLine('{"adc":[1,2,3]}', c.sink)
    expect(c.samples[0].names).toEqual(['adc[0]', 'adc[1]', 'adc[2]'])
    new JsonlProtocol().feedLine('[7,8]', c.sink)
    expect(c.samples[1].names).toEqual(['ch1', 'ch2'])
  })

  it('rejects malformed JSON and objects without numbers', () => {
    const p = new JsonlProtocol()
    const c = collector()
    expect(p.feedLine('{not json', c.sink)).toBe(false)
    expect(p.bad).toBe(1)
    expect(p.feedLine('{"a":"text"}', c.sink)).toBe(false)
    expect(p.bad).toBe(1)
  })
})

describe('RegexProtocol', () => {
  it('uses named groups as channels', () => {
    const p = new RegexProtocol('T=(?<temp>[-+]?\\d+\\.?\\d*).*H=(?<hum>\\d+)')
    const c = collector()
    expect(p.feedLine('T=25.4 H=60', c.sink)).toBe(true)
    expect(c.samples[0]).toMatchObject({ names: ['temp', 'hum'], values: [25.4, 60] })
  })

  it('falls back to chN for numbered groups and ignores non-matching lines', () => {
    const p = new RegexProtocol('(\\d+),(\\d+)')
    const c = collector()
    expect(p.feedLine('hello', c.sink)).toBe(false)
    expect(p.bad).toBe(0)
    expect(p.feedLine('12,34', c.sink)).toBe(true)
    expect(c.samples[0].values).toEqual([12, 34])
  })

  it('setPattern replaces the pattern and tolerates invalid ones', () => {
    const p = new RegexProtocol('(\\d+)')
    const c = collector()
    p.setPattern('([')
    expect(p.feedLine('1', c.sink)).toBe(false)
    p.setPattern('x=(\\d+)')
    expect(p.feedLine('x=5', c.sink)).toBe(true)
  })
})
