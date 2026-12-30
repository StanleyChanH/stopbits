import { useRef, useState } from 'react'
import { useI18n } from '../../i18n'
import { exportPresets } from '../../lib/export'
import { useSettings } from '../../lib/settings'
import { session } from '../../lib/session'
import { Icon } from '../Icon'
import { Section } from './ConnectionSection'
import type { ProtocolMode } from '../../core/Pipeline'

// "auto" and "off" are modes, not protocols: they have a bare key instead of a .name key.
const protocolKey = (m: ProtocolMode) =>
  m === 'auto' || m === 'off' ? `proto.${m}` : `proto.${m}.name`

/** Connection + protocol settings, saved by name and shareable as a JSON file. */
export function PresetSection() {
  const { t, tx } = useI18n()
  const settings = useSettings()
  const [name, setName] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const presets = settings.presets

  const save = () => {
    const n = name.trim()
    if (!n) return
    session.savePreset(n)
    setName('')
  }

  return (
    <Section
      title={t('preset.title')}
      defaultOpen={false}
      right={
        presets.length ? <span className="mono section__count">{presets.length}</span> : undefined
      }
    >
      <div className="sb-row">
        <input
          className="sb-input sb-grow"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              save()
            }
          }}
          placeholder={t('preset.name')}
          aria-label={t('preset.name')}
          spellCheck={false}
          autoComplete="off"
          maxLength={40}
        />
        <button className="sb-btn sb-btn--primary" onClick={save} disabled={!name.trim()}>
          {t('preset.save')}
        </button>
      </div>

      {presets.length === 0 ? (
        <div className="hint">{t('preset.none')}</div>
      ) : (
        <div className="presets">
          {presets.map((p) => (
            <div key={p.name} className="preset">
              <button
                className="preset__apply"
                onClick={() => session.applyPreset(p)}
                title={t('preset.loaded', { name: p.name })}
              >
                <span className="preset__name">{p.name}</span>
                <span className="preset__meta mono">
                  {p.serial.baudRate} · {tx(protocolKey(p.protocol))}
                </span>
              </button>
              <button
                className="sb-btn sb-btn--icon sb-btn--sm"
                onClick={() => session.deletePreset(p.name)}
                aria-label={`${t('preset.delete')} ${p.name}`}
                title={t('preset.delete')}
              >
                <Icon name="close" size={12} />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="sb-row">
        <button
          className="sb-btn sb-btn--sm sb-grow"
          onClick={() => fileRef.current?.click()}
          title={t('preset.import')}
        >
          <Icon name="file" size={14} /> {t('preset.import')}
        </button>
        <button
          className="sb-btn sb-btn--sm sb-grow"
          onClick={() => exportPresets(presets)}
          disabled={!presets.length}
        >
          <Icon name="download" size={14} /> {t('preset.export')}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (!f) return
            const n = session.importPresets(await f.text())
            if (n < 0) session.toast({ kind: 'error', key: 'preset.importFailed' })
            else session.toast({ kind: 'info', key: 'preset.imported', params: { n } })
          }}
        />
      </div>
    </Section>
  )
}
