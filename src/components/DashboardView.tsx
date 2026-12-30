import { useState } from 'react'
import { useI18n } from '../i18n'
import {
  updateSettings,
  useSettings,
  type DashboardWidget,
  type DashboardControl,
} from '../lib/settings'
import { session } from '../lib/session'
import { paletteFor, useSystemLight } from '../lib/palette'
import { formatNumber } from '../lib/format'
import { Icon, type IconName } from './Icon'

let seq = 1
const uid = () => `c${Date.now().toString(36)}${seq++}`
const WIDGET_ICON: Record<'readout' | 'bar' | 'gauge', IconName> = {
  readout: 'digits',
  bar: 'bar',
  gauge: 'gauge',
}

type Stats = { last: number; min: number; max: number; mean: number; stddev: number; rate: number }
type WidgetProps = {
  name: string
  unit: string
  color: string
  value: number
  stats: Stats
  min?: number
  max?: number
}

/**
 * Dashboard: every visible channel becomes a card (readout, bar or gauge), plus controls that
 * write back to the device — the PID-tuning loop the serial-plotter crowd asks for most.
 * Updates come from the 4 Hz channel snapshot, so no canvas is needed here.
 */
export function DashboardView() {
  const { t } = useI18n()
  const settings = useSettings()
  const channels = session.ui.use('channels')
  const prefs = settings.channelPrefs
  const dash = settings.dashboard
  const palette = paletteFor(settings.theme, settings.crt, useSystemLight())

  const setWidget = (channel: string, patch: Partial<DashboardWidget>) => {
    const cur = dash.widgets.find((w) => w.channel === channel)
    const next: DashboardWidget = { type: 'readout', ...cur, ...patch, channel }
    updateSettings({
      dashboard: { ...dash, widgets: [...dash.widgets.filter((w) => w.channel !== channel), next] },
    })
  }

  const visible = channels.filter((c) => prefs[c.name]?.visible ?? true)

  return (
    <div className="dash">
      <div className="dash__section">
        <div className="label-caps dash__heading">{t('view.dashboard')}</div>
        {visible.length === 0 ? (
          <div className="dash__empty">{t('dash.empty')}</div>
        ) : (
          <div className="dash__grid">
            {visible.map((c) => {
              const pref = prefs[c.name] ?? {}
              const widget = dash.widgets.find((w) => w.channel === c.name) ?? {
                type: 'readout' as const,
                channel: c.name,
              }
              const props: WidgetProps = {
                name: pref.label ?? c.name,
                unit: pref.unit ?? c.unit ?? '',
                color: pref.color ?? palette[c.id % palette.length],
                value: c.stats.last * (pref.scale ?? 1) + (pref.offset ?? 0),
                stats: c.stats,
                min: widget.min,
                max: widget.max,
              }
              return (
                <div key={c.id} className="card" style={{ ['--ch' as string]: props.color }}>
                  <div className="card__name label-caps">
                    <span className="card__swatch" />
                    {props.name}
                  </div>
                  {widget.type === 'readout' && <Readout {...props} />}
                  {widget.type === 'bar' && <Bar {...props} />}
                  {widget.type === 'gauge' && <Gauge {...props} />}
                  <div className="card__foot">
                    <div className="sb-tabs card__types">
                      {(['readout', 'bar', 'gauge'] as const).map((ty) => (
                        <button
                          key={ty}
                          className={`sb-tab${widget.type === ty ? ' sb-tab--on' : ''}`}
                          onClick={() => setWidget(c.name, { type: ty })}
                          title={t(`dash.${ty}`)}
                          aria-label={t(`dash.${ty}`)}
                        >
                          <Icon name={WIDGET_ICON[ty]} size={13} />
                        </button>
                      ))}
                    </div>
                    {widget.type !== 'readout' && (
                      <div className="card__range">
                        <input
                          className="sb-input sb-input--sm mono"
                          type="number"
                          step="any"
                          placeholder={t('dash.min')}
                          value={widget.min ?? ''}
                          onChange={(e) =>
                            setWidget(c.name, {
                              min: e.target.value ? Number(e.target.value) : undefined,
                            })
                          }
                          aria-label={t('dash.min')}
                        />
                        <input
                          className="sb-input sb-input--sm mono"
                          type="number"
                          step="any"
                          placeholder={t('dash.max')}
                          value={widget.max ?? ''}
                          onChange={(e) =>
                            setWidget(c.name, {
                              max: e.target.value ? Number(e.target.value) : undefined,
                            })
                          }
                          aria-label={t('dash.max')}
                        />
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      <div className="dash__section">
        <div className="sb-row sb-row--between">
          <span className="label-caps dash__heading">{t('dash.controls')}</span>
          <div className="sb-row">
            <button
              className="sb-btn sb-btn--sm"
              onClick={() =>
                updateSettings({
                  dashboard: {
                    ...dash,
                    controls: [
                      ...dash.controls,
                      {
                        id: uid(),
                        type: 'slider',
                        label: 'kp',
                        template: 'kp={v}',
                        min: 0,
                        max: 10,
                        step: 0.1,
                        value: 1,
                      },
                    ],
                  },
                })
              }
            >
              <Icon name="slider" size={14} /> {t('dash.slider')}
            </button>
            <button
              className="sb-btn sb-btn--sm"
              onClick={() =>
                updateSettings({
                  dashboard: {
                    ...dash,
                    controls: [
                      ...dash.controls,
                      { id: uid(), type: 'button', label: 'start', template: 'start' },
                    ],
                  },
                })
              }
            >
              <Icon name="square" size={14} /> {t('dash.button')}
            </button>
          </div>
        </div>
        {dash.controls.length === 0 && <div className="dash__empty">{t('dash.addControl')}</div>}
        <div className="controls">
          {dash.controls.map((c) => (
            <ControlRow
              key={c.id}
              c={c}
              onChange={(patch) =>
                updateSettings({
                  dashboard: {
                    ...dash,
                    controls: dash.controls.map((x) => (x.id === c.id ? { ...x, ...patch } : x)),
                  },
                })
              }
              onRemove={() =>
                updateSettings({
                  dashboard: { ...dash, controls: dash.controls.filter((x) => x.id !== c.id) },
                })
              }
            />
          ))}
        </div>
      </div>
    </div>
  )
}

function Readout({ name, unit, color, value, stats }: WidgetProps) {
  const { t } = useI18n()
  return (
    <div className="readout">
      <div className="readout__value mono" style={{ color }}>
        {formatNumber(value)}
        {unit && <span className="readout__unit">{unit}</span>}
      </div>
      <div className="readout__stats mono">
        <span>
          {t('chan.min')} {formatNumber(stats.min)}
        </span>
        <span>
          {t('chan.max')} {formatNumber(stats.max)}
        </span>
        <span>
          {t('chan.mean')} {formatNumber(stats.mean)}
        </span>
        <span>σ {formatNumber(stats.stddev, 2)}</span>
        <span>
          {formatNumber(stats.rate, 1)} {t('chan.rate')}
        </span>
      </div>
      {name && null}
    </div>
  )
}

function Bar({ stats, value, color, min, max }: WidgetProps) {
  const { t } = useI18n()
  const lo = min ?? Math.min(stats.min, value)
  const hi = max ?? Math.max(stats.max, value)
  const pct = hi > lo ? Math.min(100, Math.max(0, ((value - lo) / (hi - lo)) * 100)) : 50
  return (
    <div className="barw">
      <div className="barw__track">
        <div className="barw__fill" style={{ width: `${pct}%`, background: color }} />
        <div className="barw__marker" style={{ left: `${pct}%` }} />
      </div>
      <div className="barw__scale mono">
        <span>{formatNumber(lo)}</span>
        <span style={{ color }}>{formatNumber(value)}</span>
        <span>{formatNumber(hi)}</span>
      </div>
      <div className="readout__stats mono">
        <span>
          {t('chan.min')} {formatNumber(stats.min)}
        </span>
        <span>
          {t('chan.max')} {formatNumber(stats.max)}
        </span>
      </div>
    </div>
  )
}

function Gauge({ stats, value, color, min, max }: WidgetProps) {
  const lo = min ?? Math.min(stats.min, value)
  const hi = max ?? Math.max(stats.max, value)
  const frac = hi > lo ? Math.min(1, Math.max(0, (value - lo) / (hi - lo))) : 0.5
  const a0 = -210
  const a1 = 30
  const angle = a0 + (a1 - a0) * frac
  const R = 44
  const cx = 56
  const cy = 60
  const pt = (r: number, a: number) => [
    cx + r * Math.cos((a * Math.PI) / 180),
    cy + r * Math.sin((a * Math.PI) / 180),
  ]
  const arc = (from: number, to: number) => {
    const [x0, y0] = pt(R, from)
    const [x1, y1] = pt(R, to)
    return `M${x0.toFixed(1)} ${y0.toFixed(1)} A${R} ${R} 0 ${to - from > 180 ? 1 : 0} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`
  }
  const ticks = Array.from({ length: 11 }, (_, i) => a0 + ((a1 - a0) * i) / 10)
  const [nx, ny] = pt(34, angle)
  return (
    <div className="gauge">
      <svg viewBox="0 0 112 70" className="gauge__svg" aria-hidden="true">
        <path
          d={arc(a0, a1)}
          fill="none"
          stroke="var(--border-strong)"
          strokeWidth="6"
          strokeLinecap="round"
        />
        <path d={arc(a0, angle)} fill="none" stroke={color} strokeWidth="6" strokeLinecap="round" />
        {ticks.map((a, i) => {
          const [x0, y0] = pt(i % 5 === 0 ? 32 : 36, a)
          const [x1, y1] = pt(40, a)
          return (
            <line
              key={i}
              x1={x0}
              y1={y0}
              x2={x1}
              y2={y1}
              stroke={i % 5 === 0 ? 'var(--fg-muted)' : 'var(--fg-faint)'}
              strokeWidth={i % 5 === 0 ? 1.5 : 1}
            />
          )
        })}
        <line
          x1={cx}
          y1={cy}
          x2={nx}
          y2={ny}
          stroke="var(--fg)"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <circle cx={cx} cy={cy} r="3" fill="var(--fg)" />
      </svg>
      <div className="gauge__value mono" style={{ color }}>
        {formatNumber(value)}
      </div>
      <div className="gauge__scale mono">
        <span>{formatNumber(lo)}</span>
        <span>{formatNumber(hi)}</span>
      </div>
    </div>
  )
}

function ControlRow({
  c,
  onChange,
  onRemove,
}: {
  c: DashboardControl
  onChange: (p: Partial<DashboardControl>) => void
  onRemove: () => void
}) {
  const { t } = useI18n()
  const status = session.ui.use('status')
  const [editing, setEditing] = useState(false)
  const isOpen = status === 'open'

  const send = (v: number) =>
    void session.sendText(
      c.template.replace(/\{v\}/g, String(v)),
      c.type === 'button' ? '\n' : '',
      false,
    )
  const commit = () => {
    if (c.type === 'slider' && c.value !== undefined) send(c.value)
  }

  return (
    <div className={`control${editing ? ' is-editing' : ''}`}>
      <div className="control__row">
        {c.type === 'slider' ? (
          <>
            <span className="control__label mono">{c.label}</span>
            <input
              type="range"
              className="control__slider"
              min={c.min ?? 0}
              max={c.max ?? 100}
              step={c.step ?? 1}
              value={c.value ?? c.min ?? 0}
              onChange={(e) => onChange({ value: Number(e.target.value) })}
              onPointerUp={commit}
              onKeyUp={(e) => {
                if (e.key.startsWith('Arrow')) commit()
              }}
              disabled={!isOpen}
              aria-label={c.label}
            />
            <span className="control__value mono">{formatNumber(c.value ?? 0, 3)}</span>
          </>
        ) : (
          <button className="sb-btn control__button" onClick={() => send(0)} disabled={!isOpen}>
            <Icon name="send" size={14} /> <span className="mono">{c.label}</span>
          </button>
        )}
        <button
          className={`sb-btn sb-btn--icon sb-btn--sm${editing ? ' is-active' : ''}`}
          onClick={() => setEditing((e) => !e)}
          aria-label="edit"
          title="edit"
        >
          <Icon name="slider" size={12} />
        </button>
        <button
          className="sb-btn sb-btn--icon sb-btn--sm"
          onClick={onRemove}
          aria-label={t('send.delete')}
          title={t('send.delete')}
        >
          <Icon name="trash" size={12} />
        </button>
      </div>
      {editing && (
        <div className="control__edit">
          <input
            className="sb-input sb-input--sm"
            value={c.label}
            onChange={(e) => onChange({ label: e.target.value })}
            placeholder={t('dash.label')}
            aria-label={t('dash.label')}
          />
          <input
            className="sb-input sb-input--sm mono sb-grow"
            value={c.template}
            onChange={(e) => onChange({ template: e.target.value })}
            placeholder={t('dash.template')}
            aria-label={t('dash.template')}
            spellCheck={false}
          />
          {c.type === 'slider' && (
            <>
              <input
                className="sb-input sb-input--sm mono"
                type="number"
                step="any"
                value={c.min ?? ''}
                placeholder={t('dash.min')}
                onChange={(e) =>
                  onChange({ min: e.target.value ? Number(e.target.value) : undefined })
                }
                aria-label={t('dash.min')}
              />
              <input
                className="sb-input sb-input--sm mono"
                type="number"
                step="any"
                value={c.max ?? ''}
                placeholder={t('dash.max')}
                onChange={(e) =>
                  onChange({ max: e.target.value ? Number(e.target.value) : undefined })
                }
                aria-label={t('dash.max')}
              />
              <input
                className="sb-input sb-input--sm mono"
                type="number"
                step="any"
                value={c.step ?? ''}
                placeholder={t('dash.step')}
                onChange={(e) =>
                  onChange({ step: e.target.value ? Number(e.target.value) : undefined })
                }
                aria-label={t('dash.step')}
              />
            </>
          )}
          <div className="hint">{t('dash.templateHelp')}</div>
        </div>
      )}
    </div>
  )
}
