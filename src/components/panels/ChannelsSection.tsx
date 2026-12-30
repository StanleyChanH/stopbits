import { useState } from 'react'
import { useI18n } from '../../i18n'
import { updateSettings, useSettings, type ChannelPref, type Axis } from '../../lib/settings'
import { session } from '../../lib/session'
import { formatNumber } from '../../lib/format'
import { paletteFor, useSystemLight } from '../../lib/palette'
import type { ChannelInfo } from '../../core/types'
import { Icon } from '../Icon'
import { Section } from './ConnectionSection'

export function ChannelsSection() {
  const { t } = useI18n()
  const settings = useSettings()
  const channels = session.ui.use('channels')
  const prefs = settings.channelPrefs
  const palette = paletteFor(settings.theme, settings.crt, useSystemLight())

  const setPref = (name: string, patch: Partial<ChannelPref>) =>
    updateSettings({ channelPrefs: { ...prefs, [name]: { ...prefs[name], ...patch } } })

  const allVisible = channels.every((c) => prefs[c.name]?.visible ?? true)
  const setAll = (visible: boolean) => {
    const next: Record<string, ChannelPref> = { ...prefs }
    for (const c of channels) next[c.name] = { ...next[c.name], visible }
    updateSettings({ channelPrefs: next })
  }

  return (
    <Section
      title={t('chan.title')}
      right={<span className="mono section__count">{channels.length}</span>}
    >
      {channels.length === 0 ? (
        <div className="hint">{t('chan.none')}</div>
      ) : (
        <>
          <div className="sb-row sb-row--between">
            <span className="label-caps">{t('chan.visible')}</span>
            <div className="sb-row">
              <button
                className="sb-btn sb-btn--sm"
                onClick={() => setAll(true)}
                disabled={allVisible}
              >
                {t('chan.showAll')}
              </button>
              <button
                className="sb-btn sb-btn--sm"
                onClick={() => setAll(false)}
                disabled={!channels.some((c) => prefs[c.name]?.visible ?? true)}
              >
                {t('chan.hideAll')}
              </button>
            </div>
          </div>
          <ul className="chan">
            {channels.map((c) => (
              <ChannelRow
                key={c.id}
                c={c}
                pref={prefs[c.name] ?? {}}
                color={prefs[c.name]?.color ?? palette[c.id % palette.length]}
                onChange={(patch) => setPref(c.name, patch)}
              />
            ))}
          </ul>
        </>
      )}
    </Section>
  )
}

function ChannelRow({
  c,
  pref,
  color,
  onChange,
}: {
  c: ChannelInfo
  pref: ChannelPref
  color: string
  onChange: (p: Partial<ChannelPref>) => void
}) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const visible = pref.visible ?? true
  const unit = pref.unit ?? c.unit ?? ''
  const s = c.stats

  return (
    <li className={`chan__row${visible ? '' : ' is-hidden'}`}>
      <div className="chan__line">
        <input
          type="checkbox"
          checked={visible}
          onChange={(e) => onChange({ visible: e.target.checked })}
          aria-label={t('chan.visible')}
        />
        <input
          type="color"
          className="chan__color"
          value={color}
          onChange={(e) => onChange({ color: e.target.value })}
          title={t('chan.color')}
          aria-label={t('chan.color')}
        />
        <input
          className={`chan__name mono${pref.label ? ' is-renamed' : ''}`}
          value={pref.label ?? c.name}
          onChange={(e) => onChange({ label: e.target.value })}
          aria-label={t('chan.name')}
          spellCheck={false}
        />
        <span className="chan__value mono" style={{ color }}>
          {formatNumber(s.last)}
          {unit && <span className="chan__unit">{unit}</span>}
        </span>
        <button
          className={`sb-btn sb-btn--icon sb-btn--sm chan__exp${open ? ' is-active' : ''}`}
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-label="details"
        >
          <Icon name="chevron" />
        </button>
      </div>
      {open && (
        <div className="chan__details">
          <div className="chan__stats mono">
            <span>
              {t('chan.min')} {formatNumber(s.min)}
            </span>
            <span>
              {t('chan.max')} {formatNumber(s.max)}
            </span>
            <span>
              {t('chan.mean')} {formatNumber(s.mean)}
            </span>
            <span>
              {t('chan.stddev')} {formatNumber(s.stddev, 2)}
            </span>
            <span>
              {formatNumber(s.rate, 1)} {t('chan.rate')}
            </span>
          </div>
          <div className="sb-row sb-row--wrap">
            <label className="sb-field">
              <span className="label-caps">{t('chan.unit')}</span>
              <input
                className="sb-input mono"
                value={pref.unit ?? ''}
                placeholder={c.unit ?? ''}
                onChange={(e) => onChange({ unit: e.target.value })}
              />
            </label>
            <label className="sb-field">
              <span className="label-caps">{t('chan.scale')}</span>
              <input
                className="sb-input mono"
                type="number"
                step="any"
                value={pref.scale ?? ''}
                placeholder="1"
                onChange={(e) =>
                  onChange({ scale: e.target.value ? Number(e.target.value) : undefined })
                }
              />
            </label>
            <label className="sb-field">
              <span className="label-caps">{t('chan.offset')}</span>
              <input
                className="sb-input mono"
                type="number"
                step="any"
                value={pref.offset ?? ''}
                placeholder="0"
                onChange={(e) =>
                  onChange({ offset: e.target.value ? Number(e.target.value) : undefined })
                }
              />
            </label>
            <label className="sb-field">
              <span className="label-caps">{t('chan.axis')}</span>
              <select
                className="sb-select"
                value={pref.axis ?? 'A'}
                onChange={(e) => onChange({ axis: e.target.value as Axis })}
              >
                <option value="A">{t('chan.axis.a')}</option>
                <option value="B">{t('chan.axis.b')}</option>
              </select>
            </label>
          </div>
        </div>
      )}
    </li>
  )
}
