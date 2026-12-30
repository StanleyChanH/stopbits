import type { Protocol } from './types'
import { AnoProtocol } from './ano'
import { CustomFrameProtocol, type CustomFrameConfig, DEFAULT_CUSTOM_FRAME } from './customFrame'
import { JustFloatProtocol } from './justFloat'
import { PmsProtocol } from './pms'
import { ShanwaiProtocol } from './shanwai'
import { CsvProtocol, JsonlProtocol, LabeledProtocol, RegexProtocol } from './text'
import { WitMotionProtocol } from './witMotion'

export type ProtocolId =
  | 'off'
  | 'csv'
  | 'firewater'
  | 'labeled'
  | 'teleplot'
  | 'jsonl'
  | 'regex'
  | 'justfloat'
  | 'witmotion'
  | 'ano'
  | 'shanwai'
  | 'pms'
  | 'custom'

export type { CustomFrameConfig, CustomField, FieldType, ChecksumType } from './customFrame'
export { DEFAULT_CUSTOM_FRAME } from './customFrame'
export type { Protocol, TextProtocol, BinaryProtocol, ParseSink } from './types'

export const PROTOCOL_IDS = [
  'off',
  'csv',
  'firewater',
  'labeled',
  'teleplot',
  'jsonl',
  'regex',
  'justfloat',
  'witmotion',
  'ano',
  'shanwai',
  'pms',
  'custom',
] as const satisfies readonly ProtocolId[]

/** Protocols with an unambiguous signature that can be recognised from the first bytes. */
export const DETECTABLE: ProtocolId[] = [
  'csv',
  'firewater',
  'labeled',
  'teleplot',
  'jsonl',
  'justfloat',
  'witmotion',
  'ano',
  'shanwai',
  'pms',
]

export interface ProtocolConfig {
  regex?: string
  custom?: CustomFrameConfig
  maxChannels?: number
}

export function createProtocol(id: ProtocolId, cfg: ProtocolConfig = {}): Protocol | null {
  switch (id) {
    case 'off':
      return null
    case 'csv':
      return new CsvProtocol('csv')
    case 'firewater':
      return new CsvProtocol('firewater', 'auto', true)
    case 'labeled':
      return new LabeledProtocol('labeled')
    case 'teleplot':
      return new LabeledProtocol('teleplot', true)
    case 'jsonl':
      return new JsonlProtocol()
    case 'regex':
      return new RegexProtocol(cfg.regex ?? '')
    case 'justfloat':
      return new JustFloatProtocol(cfg.maxChannels ?? 64)
    case 'witmotion':
      return new WitMotionProtocol()
    case 'ano':
      return new AnoProtocol()
    case 'shanwai':
      return new ShanwaiProtocol()
    case 'pms':
      return new PmsProtocol()
    case 'custom':
      return new CustomFrameProtocol(cfg.custom ?? DEFAULT_CUSTOM_FRAME)
  }
}

export function isBinary(id: ProtocolId): boolean {
  return (
    id === 'justfloat' ||
    id === 'witmotion' ||
    id === 'ano' ||
    id === 'shanwai' ||
    id === 'pms' ||
    id === 'custom'
  )
}
