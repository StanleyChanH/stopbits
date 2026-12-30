import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../i18n'
import { PIPELINE_RAW_BYTES } from '../lib/session'
import { session } from '../lib/session'
import { useSettings } from '../lib/settings'
import { exportCsv, exportRaw } from '../lib/export'
import { formatBytes, formatElapsed, formatInt, formatRate } from '../lib/format'
import { Icon } from './Icon'

/**
 * The honesty bar: every number here is something the engine actually counted, and every
 * one has a tooltip that says what it means — including the ones that reveal shortcuts
 * (folded rows, bad frames).
 */
export function StatusBar() {
  const { t, tx } = useI18n()
  const settings = useSettings()
  const status = session.ui.use('status')
  const rxRate = session.ui.use('rxRate')
  const txRate = session.ui.use('txRate')
  const framesRate = session.ui.use('framesRate')
  const hist = session.ui.use('rateHistory')
  const counters = session.ui.use('counters')
  const channels = session.ui.use('channels')
  const detection = session.ui.use('detection')
  const transportId = session.ui.use('transportId')
  const ports = session.ui.use('ports')
  const selectedPort = session.ui.use('selectedPort')
  const connectedAt = session.ui.use('connectedAt')
  const [menu, setMenu] = useState(false)
  const [elapsed, setElapsed] = useState('')

  useEffect(() => {
    const tick = () =>
      setElapsed(
        connectedAt !== null && status === 'open'
          ? formatElapsed(performance.now() - connectedAt)
          : '',
      )
    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [connectedAt, status])

  const isOpen = status === 'open'
  const portLabel =
    transportId === 'demo'
      ? t('status.simulator')
      : (ports.find((p) => p.id === selectedPort)?.label ?? '—')
  const ringUsed = Math.min(counters.rxBytes, PIPELINE_RAW_BYTES)
  const protoLabel = detection.locked
    ? tx(`proto.${detection.locked}.name`)
    : detection.mode === 'auto'
      ? t('proto.auto')
      : t('proto.off')
  const hasData = counters.rxBytes > 0 || channels.length > 0

  return (
    <footer className="statusbar">
      <span className="statusbar__item" title={t('status.rxRate')}>
        <span className="pulse pulse--rx" data-on={isOpen && rxRate > 0} />
        <span className="mono">{formatRate(rxRate)}</span>
      </span>
      <span className="statusbar__item" title={t('status.txRate')}>
        <span className="pulse pulse--tx" data-on={txRate > 0} />
        <span className="mono">{formatRate(txRate)}</span>
      </span>
      <span className="statusbar__item" title={t('status.framesTip')}>
        <span className="label-caps">{t('status.frames')}</span>
        <span className="mono">{formatInt(framesRate)}</span>
      </span>
      {channels.length > 0 && (
        <span className="statusbar__item" title={protoLabel}>
          <Icon name="cpu" size={12} />
          <span className="mono">
            {channels.length} {t('status.chan')}
          </span>
          <span className="statusbar__proto label-caps">{protoLabel}</span>
        </span>
      )}
      {counters.foldedLines > 0 && (
        <span className="statusbar__item statusbar__item--warn" title={t('status.foldedTip')}>
          <Icon name="warning" size={12} />
          <span className="mono">{formatInt(counters.foldedLines)}</span>
          <span className="label-caps">{t('status.folded')}</span>
        </span>
      )}
      {counters.badFrames > 0 && detection.locked && (
        <span className="statusbar__item statusbar__item--warn" title={t('status.badTip')}>
          <Icon name="warning" size={12} />
          <span className="mono">{formatInt(counters.badFrames)}</span>
          <span className="label-caps">{t('status.bad')}</span>
        </span>
      )}
      <span className="statusbar__item" title={t('status.ringTip')}>
        <span className="label-caps">
          {t('status.ring', { used: formatBytes(ringUsed), cap: formatBytes(PIPELINE_RAW_BYTES) })}
        </span>
      </span>
      {hist.length > 2 && <Sparkline values={hist} />}
      <span className="sb-grow" />
      {isOpen && elapsed && <span className="statusbar__item mono">{elapsed}</span>}
      <span className="statusbar__item mono statusbar__conn">
        {isOpen
          ? t('status.connectedAs', {
              port: portLabel,
              baud:
                transportId === 'demo' ? `${settings.demo.rateHz} Hz` : settings.serial.baudRate,
            })
          : status === 'opening'
            ? '…'
            : t('status.disconnected')}
      </span>
      <div className="statusbar__menu">
        <button
          className="sb-btn sb-btn--sm sb-btn--icon"
          onClick={() => setMenu((m) => !m)}
          disabled={!hasData}
          title={t('status.export')}
          aria-label={t('status.export')}
          aria-haspopup="menu"
        >
          <Icon name="download" size={12} />
        </button>
        {menu && (
          <div className="popover popover--up" role="menu" onPointerLeave={() => setMenu(false)}>
            <button
              className="menu__item"
              role="menuitem"
              onClick={() => {
                void exportRaw(session)
                setMenu(false)
              }}
            >
              <Icon name="download" size={14} /> {t('status.exportRaw')}
            </button>
            <button
              className="menu__item"
              role="menuitem"
              onClick={() => {
                void exportCsv(session)
                setMenu(false)
              }}
            >
              <Icon name="download" size={14} /> {t('status.exportCsv')}
            </button>
          </div>
        )}
      </div>
      <button
        className="sb-btn sb-btn--sm"
        onClick={() => session.clear()}
        title={t('status.clearConfirm')}
      >
        <Icon name="trash" size={12} /> <span>{t('status.clear')}</span>
      </button>
    </footer>
  )
}

function Sparkline({ values }: { values: number[] }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const dpr = window.devicePixelRatio || 1
    if (c.width !== 80 * dpr) {
      c.width = 80 * dpr
      c.height = 14 * dpr
    }
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, 80, 14)
    const max = Math.max(1, ...values)
    ctx.fillStyle =
      getComputedStyle(document.documentElement).getPropertyValue('--rx').trim() || '#3ecf8e'
    const n = values.length
    const bw = 80 / n
    for (let i = 0; i < n; i++) {
      const h = Math.max(1, (values[i] / max) * 14)
      ctx.fillRect(i * bw, 14 - h, Math.max(1, bw - 0.5), h)
    }
  }, [values])
  return <canvas ref={ref} className="sparkline" aria-hidden="true" />
}
