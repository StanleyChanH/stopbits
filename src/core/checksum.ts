/*
 * Checksums used by the frame protocols. All functions take a byte view and an inclusive
 * start / exclusive end so they can run straight on a parser's window without copying.
 */

export type Crc16Preset = 'modbus' | 'ccitt-false' | 'xmodem' | 'ibm'

export function sum8(b: Uint8Array, start = 0, end = b.length): number {
  let s = 0
  for (let i = start; i < end; i++) s += b[i]
  return s & 0xff
}

export function xor8(b: Uint8Array, start = 0, end = b.length): number {
  let s = 0
  for (let i = start; i < end; i++) s ^= b[i]
  return s & 0xff
}

export function sum16(b: Uint8Array, start = 0, end = b.length): number {
  let s = 0
  for (let i = start; i < end; i++) s += b[i]
  return s & 0xffff
}

const PRESETS: Record<Crc16Preset, { poly: number; init: number; refin: boolean; xorout: number }> =
  {
    // CRC-16/MODBUS a.k.a. ARC: poly 0x8005, init 0xFFFF, reflected in/out, xorout 0.
    modbus: { poly: 0x8005, init: 0xffff, refin: true, xorout: 0x0000 },
    // CRC-16/CCITT-FALSE: poly 0x1021, init 0xFFFF, not reflected, xorout 0.
    'ccitt-false': { poly: 0x1021, init: 0xffff, refin: false, xorout: 0x0000 },
    // CRC-16/XMODEM: poly 0x1021, init 0x0000, not reflected, xorout 0.
    xmodem: { poly: 0x1021, init: 0x0000, refin: false, xorout: 0x0000 },
    ibm: { poly: 0x8005, init: 0x0000, refin: true, xorout: 0x0000 },
  }

/** Bitwise CRC-16 (no tables): ~16 ops per byte, more than enough for serial rates. */
export function crc16(
  b: Uint8Array,
  start = 0,
  end = b.length,
  preset: Crc16Preset = 'modbus',
): number {
  const { poly, init, refin, xorout } = PRESETS[preset]
  let crc = init
  if (refin) {
    // Reversed polynomial 0xA001 for 0x8005.
    const rp = reverse16(poly)
    for (let i = start; i < end; i++) {
      crc ^= b[i]
      for (let k = 0; k < 8; k++) crc = crc & 1 ? (crc >>> 1) ^ rp : crc >>> 1
    }
  } else {
    for (let i = start; i < end; i++) {
      crc ^= b[i] << 8
      for (let k = 0; k < 8; k++)
        crc = crc & 0x8000 ? ((crc << 1) ^ poly) & 0xffff : (crc << 1) & 0xffff
    }
  }
  return (crc ^ xorout) & 0xffff
}

function reverse16(x: number): number {
  let r = 0
  for (let i = 0; i < 16; i++) {
    r = (r << 1) | (x & 1)
    x >>>= 1
  }
  return r
}

export function checksum(
  type: 'sum8' | 'xor8' | 'sum16' | 'crc16-modbus' | 'crc16-ccitt' | 'crc16-xmodem',
  b: Uint8Array,
  start: number,
  end: number,
): number {
  switch (type) {
    case 'sum8':
      return sum8(b, start, end)
    case 'xor8':
      return xor8(b, start, end)
    case 'sum16':
      return sum16(b, start, end)
    case 'crc16-modbus':
      return crc16(b, start, end, 'modbus')
    case 'crc16-ccitt':
      return crc16(b, start, end, 'ccitt-false')
    case 'crc16-xmodem':
      return crc16(b, start, end, 'xmodem')
  }
}
