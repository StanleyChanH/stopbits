import { useState } from 'react'
import { useI18n } from '../../i18n'
import { useSettings } from '../../lib/settings'
import { session } from '../../lib/session'
import { Icon } from '../Icon'
import type { CustomFrameConfig, ChecksumType, FieldType } from '../../core/protocols'
import type { ProtocolMode } from '../../core/Pipeline'
import { Section } from './ConnectionSection'

const TEXT_PROTOCOLS = ['csv', 'firewater', 'labeled', 'teleplot', 'jsonl', 'regex'] as const
const BINARY_PROTOCOLS = ['justfloat', 'witmotion', 'ano', 'shanwai', 'pms'] as const
type NamedProtocol = (typeof TEXT_PROTOCOLS)[number] | (typeof BINARY_PROTOCOLS)[number] | 'custom'
const NAME_KEY = (id: NamedProtocol) => `proto.${id}.name` as const
const DESC_KEY = (id: NamedProtocol) => `proto.${id}.desc` as const
const ALL_NAMED: NamedProtocol[] = [...TEXT_PROTOCOLS, ...BINARY_PROTOCOLS, 'custom']
const FIELD_TYPES: FieldType[] = [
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
const CHECKSUMS: ChecksumType[] = [
  'none',
  'sum8',
  'xor8',
  'sum16',
  'crc16-modbus',
  'crc16-ccitt',
  'crc16-xmodem',
]
const DOCS = 'https://github.com/StanleyChanH/stopbits/blob/main/docs/protocols.md'

export function ProtocolSection() {
  const { t, tx } = useI18n()
  const s = useSettings()
  const detection = session.ui.use('detection')
  const counters = session.ui.use('counters')
  const mode = s.protocol

  const setMode = (m: ProtocolMode) => session.setProtocol(m)

  const scores = Object.entries(detection.scores).sort((a, b) => b[1] - a[1])
  const isNamed = (m: string): m is NamedProtocol => (ALL_NAMED as string[]).includes(m)

  return (
    <Section title={t('proto.title')}>
      <label className="sb-field">
        <select
          className="sb-select"
          value={mode}
          onChange={(e) => setMode(e.target.value as ProtocolMode)}
          aria-label={t('proto.title')}
        >
          <option value="auto">{t('proto.auto')}</option>
          <option value="off">{t('proto.off')}</option>
          <optgroup label="Text">
            {TEXT_PROTOCOLS.map((id) => (
              <option key={id} value={id}>
                {t(NAME_KEY(id))}
              </option>
            ))}
          </optgroup>
          <optgroup label="Binary">
            {BINARY_PROTOCOLS.map((id) => (
              <option key={id} value={id}>
                {t(NAME_KEY(id))}
              </option>
            ))}
          </optgroup>
          <option value="custom">{t('proto.custom.name')}</option>
        </select>
      </label>

      <div className={`detect${detection.locked ? ' is-locked' : ''}`}>
        {mode === 'auto' ? (
          <>
            <div className="sb-row sb-row--between">
              <span className="label-caps">
                {detection.locked
                  ? `${t('proto.locked')}: ${tx(`proto.${detection.locked}.name`)}`
                  : t('proto.detecting')}
              </span>
              <button
                className="sb-btn sb-btn--icon sb-btn--sm"
                onClick={() => session.redetect()}
                title={t('proto.redetect')}
                aria-label={t('proto.redetect')}
              >
                <Icon name="refresh" size={12} />
              </button>
            </div>
            {scores.length > 0 && (
              <div className="bars">
                {scores.slice(0, 6).map(([id, conf]) => (
                  <div key={id} className="bars__row" title={tx(`proto.${id}.name`)}>
                    <span className="bars__label">{tx(`proto.${id}.name`)}</span>
                    <span className="bars__track">
                      <span
                        className={`bars__fill${detection.locked === id ? ' is-winner' : ''}`}
                        style={{ width: `${Math.round(conf * 100)}%` }}
                      />
                    </span>
                    <span className="bars__value mono">{Math.round(conf * 100)}%</span>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : isNamed(mode) ? (
          <>
            <div className="detect__name">{t(NAME_KEY(mode))}</div>
            <div className="detect__desc">{t(DESC_KEY(mode))}</div>
          </>
        ) : null}
        {counters.badFrames > 0 && (
          <div className="detect__bad">
            <Icon name="warning" />{' '}
            <span className="mono">{counters.badFrames.toLocaleString()}</span>{' '}
            {t('proto.badFrames')}
          </div>
        )}
      </div>

      {mode === 'regex' && (
        <div className="sb-field">
          <label className="label-caps" htmlFor="regex-pattern">
            {t('proto.regex.pattern')}
          </label>
          <input
            id="regex-pattern"
            className="sb-input mono"
            value={s.regex}
            onChange={(e) => session.setRegex(e.target.value)}
            placeholder="T=(?<temp>[+-]?\d+\.?\d*)"
            spellCheck={false}
          />
          <div className="hint">{t('proto.regex.help')}</div>
        </div>
      )}

      {mode === 'custom' && (
        <CustomFrameEditor value={s.custom} onChange={(c) => session.setCustom(c)} />
      )}

      <a className="link" href={DOCS} target="_blank" rel="noreferrer noopener">
        <Icon name="external" size={12} /> {t('proto.docs')}
      </a>
    </Section>
  )
}

function parseHexConfig(text: string): number[] | null {
  const clean = text.replace(/0x/gi, '').replace(/[\s,;:-]+/g, '')
  if (!clean) return []
  if (!/^[0-9a-f]*$/i.test(clean) || clean.length % 2) return null
  return Array.from({ length: clean.length / 2 }, (_, i) =>
    parseInt(clean.slice(i * 2, i * 2 + 2), 16),
  )
}
const toHexConfig = (bytes: number[]) =>
  bytes.map((b) => b.toString(16).padStart(2, '0').toUpperCase()).join(' ')

function CustomFrameEditor({
  value,
  onChange,
}: {
  value: CustomFrameConfig
  onChange: (c: CustomFrameConfig) => void
}) {
  const { t } = useI18n()
  const [headerText, setHeaderText] = useState(toHexConfig(value.header))
  const [trailerText, setTrailerText] = useState(toHexConfig(value.trailer))
  const headerErr = parseHexConfig(headerText) === null
  const trailerErr = parseHexConfig(trailerText) === null

  const set = (patch: Partial<CustomFrameConfig>) => onChange({ ...value, ...patch })

  return (
    <div className="custom">
      <div className="sb-row">
        <label className="sb-field sb-grow">
          <span className="label-caps">{t('proto.custom.header')}</span>
          <input
            className="sb-input mono"
            value={headerText}
            onChange={(e) => {
              setHeaderText(e.target.value)
              const bytes = parseHexConfig(e.target.value)
              if (bytes) set({ header: bytes })
            }}
            spellCheck={false}
            aria-invalid={headerErr}
          />
        </label>
        <label className="sb-field sb-grow">
          <span className="label-caps">{t('proto.custom.trailer')}</span>
          <input
            className="sb-input mono"
            value={trailerText}
            onChange={(e) => {
              setTrailerText(e.target.value)
              const bytes = parseHexConfig(e.target.value)
              if (bytes) set({ trailer: bytes })
            }}
            spellCheck={false}
            aria-invalid={trailerErr}
          />
        </label>
      </div>
      {(headerErr || trailerErr) && (
        <div className="hint hint--warn">{t('proto.custom.invalidHex')}</div>
      )}

      <div className="sb-row">
        <label className="sb-field sb-grow">
          <span className="label-caps">{t('proto.custom.length')}</span>
          <select
            className="sb-select"
            value={
              value.lengthField
                ? value.lengthField.mode === 'payload'
                  ? 'payload'
                  : 'total'
                : 'none'
            }
            onChange={(e) => {
              const v = e.target.value
              set({
                lengthField:
                  v === 'none' ? null : { size: 1, endian: 'le', mode: v as 'payload' | 'total' },
              })
            }}
          >
            <option value="none">{t('proto.custom.length.none')}</option>
            <option value="payload">{t('proto.custom.length.payload')}</option>
            <option value="total">{t('proto.custom.length.total')}</option>
          </select>
        </label>
        {value.lengthField && (
          <>
            <label className="sb-field">
              <span className="label-caps">{t('proto.custom.size')}</span>
              <select
                className="sb-select"
                value={value.lengthField.size}
                onChange={(e) =>
                  set({
                    lengthField: { ...value.lengthField!, size: Number(e.target.value) as 1 | 2 },
                  })
                }
              >
                <option value={1}>{t('proto.custom.bytes1')}</option>
                <option value={2}>{t('proto.custom.bytes2')}</option>
              </select>
            </label>
            <label className="sb-field">
              <span className="label-caps">{t('proto.custom.endian')}</span>
              <select
                className="sb-select"
                value={value.lengthField.endian}
                onChange={(e) =>
                  set({
                    lengthField: { ...value.lengthField!, endian: e.target.value as 'le' | 'be' },
                  })
                }
              >
                <option value="le">{t('proto.custom.le')}</option>
                <option value="be">{t('proto.custom.be')}</option>
              </select>
            </label>
          </>
        )}
      </div>

      <div className="label-caps custom__fields-title">{t('proto.custom.fields')}</div>
      <div className="custom__fields">
        {value.fields.map((f, i) => (
          <div key={i} className="custom__field">
            <input
              className="sb-input mono custom__name"
              value={f.name}
              onChange={(e) =>
                set({
                  fields: value.fields.map((x, j) =>
                    j === i ? { ...x, name: e.target.value } : x,
                  ),
                })
              }
              aria-label={t('proto.custom.field.name')}
              spellCheck={false}
            />
            <select
              className="sb-select mono"
              value={f.type}
              onChange={(e) =>
                set({
                  fields: value.fields.map((x, j) =>
                    j === i ? { ...x, type: e.target.value as FieldType } : x,
                  ),
                })
              }
              aria-label={t('proto.custom.field.type')}
            >
              {FIELD_TYPES.map((ty) => (
                <option key={ty} value={ty}>
                  {ty}
                </option>
              ))}
            </select>
            <input
              className="sb-input mono custom__num"
              value={f.scale ?? ''}
              placeholder="×1"
              onChange={(e) =>
                set({
                  fields: value.fields.map((x, j) =>
                    j === i
                      ? { ...x, scale: e.target.value ? Number(e.target.value) : undefined }
                      : x,
                  ),
                })
              }
              aria-label={t('proto.custom.field.scale')}
            />
            <input
              className="sb-input mono custom__num"
              value={f.unit ?? ''}
              placeholder={t('proto.custom.field.unit')}
              onChange={(e) =>
                set({
                  fields: value.fields.map((x, j) =>
                    j === i ? { ...x, unit: e.target.value || undefined } : x,
                  ),
                })
              }
              aria-label={t('proto.custom.field.unit')}
            />
            <button
              className="sb-btn sb-btn--icon sb-btn--sm"
              onClick={() => set({ fields: value.fields.filter((_, j) => j !== i) })}
              aria-label={t('proto.custom.remove')}
            >
              <Icon name="close" size={12} />
            </button>
          </div>
        ))}
        <button
          className="sb-btn sb-btn--sm sb-btn--block"
          onClick={() =>
            set({
              fields: [...value.fields, { name: `ch${value.fields.length + 1}`, type: 'f32le' }],
            })
          }
        >
          <Icon name="plus" size={12} /> {t('proto.custom.addField')}
        </button>
      </div>

      <div className="sb-row">
        <label className="sb-field sb-grow">
          <span className="label-caps">{t('proto.custom.checksum')}</span>
          <select
            className="sb-select mono"
            value={value.checksum?.type ?? 'none'}
            onChange={(e) =>
              set({
                checksum:
                  e.target.value === 'none'
                    ? null
                    : { type: e.target.value as ChecksumType, from: 'header', endian: 'le' },
              })
            }
          >
            {CHECKSUMS.map((c) => (
              <option key={c} value={c}>
                {c === 'none' ? t('proto.custom.checksum.none') : c}
              </option>
            ))}
          </select>
        </label>
        {value.checksum && (
          <label className="sb-field sb-grow">
            <span className="label-caps">{t('proto.custom.checksum.from')}</span>
            <select
              className="sb-select"
              value={value.checksum.from}
              onChange={(e) =>
                set({
                  checksum: {
                    ...value.checksum!,
                    from: e.target.value as 'header' | 'afterHeader',
                  },
                })
              }
            >
              <option value="header">{t('proto.custom.from.header')}</option>
              <option value="afterHeader">{t('proto.custom.from.afterHeader')}</option>
            </select>
          </label>
        )}
      </div>

      <FramePreview cfg={value} />
    </div>
  )
}

function FramePreview({ cfg }: { cfg: CustomFrameConfig }) {
  const sizeOf = (ty: string) => (ty === 'u8' || ty === 'i8' ? 1 : ty.includes('16') ? 2 : 4)
  const csSize =
    cfg.checksum && cfg.checksum.type !== 'none'
      ? cfg.checksum.type === 'sum8' || cfg.checksum.type === 'xor8'
        ? 1
        : 2
      : 0
  const payload = cfg.fields.reduce((n, f) => n + sizeOf(f.type), 0)
  const lfSize = cfg.lengthField?.size ?? 0
  const total = cfg.header.length + lfSize + payload + csSize + cfg.trailer.length
  const parts = [toHexConfig(cfg.header) || '∅']
  if (cfg.lengthField) parts.push(`LEN(${cfg.lengthField.size}B)`)
  parts.push(...cfg.fields.map((f) => `${f.name}:${f.type}`))
  if (csSize) parts.push(`${cfg.checksum!.type.toUpperCase()}(${csSize}B)`)
  if (cfg.trailer.length) parts.push(toHexConfig(cfg.trailer))
  return (
    <div className="frame-preview mono" title={`${total} bytes`}>
      {parts.map((p, i) => (
        <span key={i} className="frame-preview__part">
          {p}
        </span>
      ))}
      <span className="frame-preview__len">{total} B</span>
    </div>
  )
}
