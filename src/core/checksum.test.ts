import { describe, expect, it } from 'vitest'
import { checksum, crc16, sum16, sum8, xor8 } from './checksum'

const NINE = new TextEncoder().encode('123456789')

describe('checksum', () => {
  it('sum8 / xor8 / sum16 over the standard test string', () => {
    // Σ'1'..'9' = 49+50+...+57 = 477 → 477 & 0xff = 0xdd, 477 & 0xffff = 0x1dd
    expect(sum8(NINE)).toBe(0xdd)
    expect(sum16(NINE)).toBe(0x1dd)
    expect(xor8(NINE)).toBe(0x31 ^ 0x32 ^ 0x33 ^ 0x34 ^ 0x35 ^ 0x36 ^ 0x37 ^ 0x38 ^ 0x39)
  })

  it('honours start/end bounds', () => {
    const b = new Uint8Array([1, 2, 3, 4, 5])
    expect(sum8(b, 1, 4)).toBe(9)
    expect(xor8(b, 1, 4)).toBe(2 ^ 3 ^ 4)
    expect(sum16(b, 0, 2)).toBe(3)
  })

  it('matches published CRC-16 check values for "123456789"', () => {
    expect(crc16(NINE, 0, 9, 'modbus')).toBe(0x4b37)
    expect(crc16(NINE, 0, 9, 'ccitt-false')).toBe(0x29b1)
    expect(crc16(NINE, 0, 9, 'xmodem')).toBe(0x31c3)
    expect(crc16(NINE, 0, 9, 'ibm')).toBe(0xbb3d)
  })

  it('matches a known Modbus CRC for a single byte', () => {
    // CRC-16/MODBUS(0x01) = 0x807E (from the Modbus CRC table for byte 1 with init 0xFFFF).
    expect(crc16(new Uint8Array([1]), 0, 1, 'modbus')).toBe(0x807e)
  })

  it('checksum() dispatches by name', () => {
    expect(checksum('crc16-modbus', NINE, 0, 9)).toBe(0x4b37)
    expect(checksum('sum8', NINE, 0, 9)).toBe(0xdd)
    expect(checksum('crc16-xmodem', NINE, 0, 9)).toBe(0x31c3)
  })
})
