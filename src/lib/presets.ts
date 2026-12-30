/*
 * Preset files are a trust boundary: they arrive from teammates, repos and forum posts.
 * Everything imported goes through `parsePresetFile`, which rebuilds each preset from
 * validated fields and replaces anything it does not recognise with a default — so a
 * hand-edited file can never leave a NaN field size or an unknown enum in the pipeline.
 */
import {
  PROTOCOL_IDS,
  type ChecksumType,
  type CustomField,
  type CustomFrameConfig,
  type FieldType,
} from '../core/protocols'
import { DEFAULT_SERIAL, type SerialSettings } from '../core/types'
import type { DemoFormat } from '../transport/DemoTransport'
import type { Preset } from './settings'

const FIELD_TYPES: readonly FieldType[] = [
  'u8',
  'i8',
  'u16le',
  'u16be',
  'i16le',
  'i16be',
  'u32le',
  'u32be',
  'i32le',
  'i32be',
  'f32le',
  'f32be',
]
const CHECKSUM_TYPES: readonly ChecksumType[] = [
  'sum8',
  'xor8',
  'sum16',
  'crc16-modbus',
  'crc16-ccitt',
  'crc16-xmodem',
]
const DEMO_FORMATS: readonly DemoFormat[] = [
  'csv',
  'labeled',
  'firewater',
  'jsonl',
  'justfloat',
  'witmotion',
  'ano',
]

const MAX_NAME = 40
const MAX_FIELDS = 32
const MAX_MAGIC = 64

const isObject = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x)

const oneOf = <T extends string | number>(x: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(x as T) ? (x as T) : fallback

const positiveInt = (x: unknown, fallback: number): number =>
  typeof x === 'number' && Number.isInteger(x) && x > 0 ? x : fallback

/** A byte list (header / trailer). Anything that is not 0–255 integers falls back wholesale. */
function byteList(x: unknown, fallback: number[]): number[] {
  if (!Array.isArray(x)) return fallback
  if (x.length > MAX_MAGIC) return fallback
  return x.every((b) => typeof b === 'number' && Number.isInteger(b) && b >= 0 && b <= 255)
    ? [...(x as number[])]
    : fallback
}

function serial(x: unknown): SerialSettings {
  if (!isObject(x)) return { ...DEFAULT_SERIAL }
  return {
    baudRate: positiveInt(x.baudRate, DEFAULT_SERIAL.baudRate),
    dataBits: oneOf(x.dataBits, [7, 8] as const, DEFAULT_SERIAL.dataBits),
    parity: oneOf(x.parity, ['none', 'even', 'odd'] as const, DEFAULT_SERIAL.parity),
    stopBits: oneOf(x.stopBits, [1, 2] as const, DEFAULT_SERIAL.stopBits),
    flowControl: oneOf(x.flowControl, ['none', 'hardware'] as const, DEFAULT_SERIAL.flowControl),
    bufferSize: positiveInt(x.bufferSize, DEFAULT_SERIAL.bufferSize),
  }
}

function customFrame(x: unknown): CustomFrameConfig {
  const base: CustomFrameConfig = {
    header: [0xaa, 0x55],
    lengthField: null,
    trailer: [],
    fields: [],
    checksum: null,
  }
  if (!isObject(x)) return base

  const fields: CustomField[] = []
  if (Array.isArray(x.fields)) {
    for (const f of x.fields.slice(0, MAX_FIELDS)) {
      if (!isObject(f) || typeof f.name !== 'string' || !f.name.trim()) continue
      fields.push({
        name: f.name.slice(0, 24),
        type: oneOf(f.type, FIELD_TYPES, 'f32le'),
        scale:
          typeof f.scale === 'number' && Number.isFinite(f.scale) && f.scale !== 0
            ? f.scale
            : undefined,
        unit: typeof f.unit === 'string' && f.unit ? f.unit.slice(0, 8) : undefined,
      })
    }
  }

  const lf = isObject(x.lengthField)
    ? {
        size: oneOf(x.lengthField.size, [1, 2] as const, 1 as const),
        endian: oneOf(x.lengthField.endian, ['le', 'be'] as const, 'le' as const),
        mode: oneOf(x.lengthField.mode, ['payload', 'total'] as const, 'payload' as const),
      }
    : null

  // A checksum of type "none" (or anything unknown) means: no checksum.
  const cs = isObject(x.checksum) ? x.checksum : null
  const csType = cs ? CHECKSUM_TYPES.find((c) => c === cs.type) : undefined
  const checksum =
    cs && csType
      ? {
          type: csType,
          from: oneOf(cs.from, ['header', 'afterHeader'] as const, 'header' as const),
          endian: oneOf(cs.endian, ['le', 'be'] as const, 'le' as const),
        }
      : null

  return {
    header: byteList(x.header, base.header),
    lengthField: lf,
    trailer: byteList(x.trailer, []),
    fields,
    checksum,
  }
}

function demo(x: unknown): Preset['demo'] {
  if (!isObject(x)) return { format: 'csv', rateHz: 100 }
  return {
    format: oneOf(x.format, DEMO_FORMATS, 'csv'),
    rateHz: Math.min(2000, positiveInt(x.rateHz, 100)),
  }
}

/**
 * Accepts either a bare array or the `{ "presets": [...] }` document that Export writes.
 * Returns `null` when the text is not JSON or has no preset list at all; entries without a
 * usable name are skipped individually.
 */
export function parsePresetFile(text: string): Preset[] | null {
  let root: unknown
  try {
    root = JSON.parse(text)
  } catch {
    return null
  }
  const list: unknown[] | null = Array.isArray(root)
    ? root
    : isObject(root) && Array.isArray(root.presets)
      ? root.presets
      : null
  if (!list) return null

  const out: Preset[] = []
  for (const e of list) {
    if (!isObject(e) || typeof e.name !== 'string' || !e.name.trim()) continue
    out.push({
      name: e.name.trim().slice(0, MAX_NAME),
      serial: serial(e.serial),
      protocol: oneOf(e.protocol, [...PROTOCOL_IDS, 'auto'] as const, 'auto'),
      regex: typeof e.regex === 'string' ? e.regex.slice(0, 200) : '',
      custom: customFrame(e.custom),
      demo: demo(e.demo),
    })
  }
  return out
}
