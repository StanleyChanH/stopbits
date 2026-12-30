import { useI18n } from '../../i18n'
import { useSettings, updateSettings, getSettings } from '../../lib/settings'
import { session } from '../../lib/session'
import { formatBytes } from '../../lib/format'
import type { SerialSettings } from '../../core/types'

export function Section({
  title,
  children,
  defaultOpen = true,
  right,
}: {
  title: string
  children: React.ReactNode
  defaultOpen?: boolean
  right?: React.ReactNode
}) {
  return (
    <details className="section" open={defaultOpen}>
      <summary className="section__head">
        <span className="label-caps">{title}</span>
        <span className="section__right">{right}</span>
      </summary>
      <div className="section__body">{children}</div>
    </details>
  )
}

const setSerial = (patch: Partial<SerialSettings>) =>
  updateSettings({ serial: { ...getSettings().serial, ...patch } })

export function ConnectionSection() {
  const { t } = useI18n()
  const s = useSettings()
  const status = session.ui.use('status')
  const signals = session.ui.use('signals')
  const transportId = session.ui.use('transportId')
  const isDemo = transportId === 'demo'
  const isOpen = status === 'open'
  const ser = s.serial

  return (
    <Section title={t('conn.title')}>
      {isDemo ? (
        <div className="sb-field">
          <label className="label-caps">
            {t('conn.simRate')}: <span className="mono">{s.demo.rateHz} Hz</span>
          </label>
          <input
            type="range"
            min={1}
            max={1000}
            step={1}
            value={s.demo.rateHz}
            onChange={(e) => session.setDemo(s.demo.format, Number(e.target.value))}
            aria-label={t('conn.simRate')}
          />
          <div className="hint">{t('app.demoHint')}</div>
        </div>
      ) : (
        <>
          <div className="sb-row">
            <label className="sb-field sb-grow">
              <span className="label-caps">{t('conn.baud')}</span>
              <input
                className="sb-input mono"
                type="number"
                min={50}
                max={12_000_000}
                list="stopbits-bauds"
                value={ser.baudRate}
                onChange={(e) => {
                  const v = Number(e.target.value)
                  if (v > 0) setSerial({ baudRate: v })
                }}
                disabled={isOpen}
              />
            </label>
            <label className="sb-field">
              <span className="label-caps">{t('conn.dataBits')}</span>
              <select
                className="sb-select"
                value={ser.dataBits}
                onChange={(e) => setSerial({ dataBits: Number(e.target.value) as 7 | 8 })}
                disabled={isOpen}
              >
                <option value={8}>8</option>
                <option value={7}>7</option>
              </select>
            </label>
          </div>
          <div className="sb-row">
            <label className="sb-field sb-grow">
              <span className="label-caps">{t('conn.parity')}</span>
              <select
                className="sb-select"
                value={ser.parity}
                onChange={(e) => setSerial({ parity: e.target.value as SerialSettings['parity'] })}
                disabled={isOpen}
              >
                <option value="none">{t('conn.none')}</option>
                <option value="even">Even</option>
                <option value="odd">Odd</option>
              </select>
            </label>
            <label className="sb-field">
              <span className="label-caps">{t('conn.stopBits')}</span>
              <select
                className="sb-select"
                value={ser.stopBits}
                onChange={(e) => setSerial({ stopBits: Number(e.target.value) as 1 | 2 })}
                disabled={isOpen}
              >
                <option value={1}>1</option>
                <option value={2}>2</option>
              </select>
            </label>
          </div>
          <label className="sb-field">
            <span className="label-caps">{t('conn.flow')}</span>
            <select
              className="sb-select"
              value={ser.flowControl}
              onChange={(e) =>
                setSerial({ flowControl: e.target.value as SerialSettings['flowControl'] })
              }
              disabled={isOpen}
            >
              <option value="none">{t('conn.none')}</option>
              <option value="hardware">{t('conn.hardware')}</option>
            </select>
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={s.dtrOnOpen}
              onChange={(e) => updateSettings({ dtrOnOpen: e.target.checked })}
              disabled={isOpen}
            />
            <span>{t('conn.dtrOnOpen')}</span>
          </label>
          <div className="hint">{t('conn.dtrHint')}</div>
        </>
      )}

      {!isDemo && (
        <details className="subtle">
          <summary className="label-caps">{t('conn.advanced')}</summary>
          <label className="sb-field">
            <span className="label-caps">{t('conn.bufferSize')}</span>
            <select
              className="sb-select mono"
              value={String(ser.bufferSize)}
              onChange={(e) => setSerial({ bufferSize: Number(e.target.value) })}
              disabled={isOpen}
            >
              {[16 * 1024, 64 * 1024, 256 * 1024, 1 << 20, 4 << 20, 8 << 20].map((n) => (
                <option key={n} value={String(n)}>
                  {formatBytes(n)}
                </option>
              ))}
            </select>
          </label>
          <div className="sb-row sb-row--wrap">
            <button
              className="sb-btn sb-btn--sm"
              onClick={() => void session.touch1200()}
              disabled={isOpen}
              title={t('conn.touch1200Hint')}
            >
              {t('conn.touch1200')}
            </button>
            <button
              className="sb-btn sb-btn--sm"
              onClick={() => void session.forgetPort()}
              disabled={isOpen}
            >
              {t('conn.forget')}
            </button>
          </div>
        </details>
      )}

      <div className="modem">
        <div className="sb-row sb-row--between">
          <span className="label-caps">{t('conn.signals')}</span>
          <span className="leds">
            <Led label={t('conn.cts')} on={!!signals.clearToSend} />
            <Led label={t('conn.dsr')} on={!!signals.dataSetReady} />
            <Led label={t('conn.dcd')} on={!!signals.dataCarrierDetect} />
            <Led label={t('conn.ri')} on={!!signals.ringIndicator} />
          </span>
        </div>
        <div className="sb-row">
          <button
            className={`sb-btn sb-btn--sm sb-grow${signals.dataTerminalReady ? ' is-on' : ''}`}
            onClick={() =>
              void session.setSignals({ dataTerminalReady: !signals.dataTerminalReady })
            }
            disabled={!isOpen}
          >
            {t('conn.dtr')} <Led on={signals.dataTerminalReady} />
          </button>
          <button
            className={`sb-btn sb-btn--sm sb-grow${signals.requestToSend ? ' is-on' : ''}`}
            onClick={() => void session.setSignals({ requestToSend: !signals.requestToSend })}
            disabled={!isOpen}
          >
            {t('conn.rts')} <Led on={signals.requestToSend} />
          </button>
          <button
            className="sb-btn sb-btn--sm"
            onClick={async () => {
              await session.setSignals({ break: true })
              setTimeout(() => void session.setSignals({ break: false }), 250)
            }}
            disabled={!isOpen}
          >
            {t('conn.break')}
          </button>
        </div>
        {!isOpen && <div className="hint">{t('conn.openToUse')}</div>}
      </div>
    </Section>
  )
}

function Led({ label, on }: { label?: string; on: boolean }) {
  return (
    <span className="led" title={label}>
      <span className={`sb-led${on ? ' sb-led--ok' : ''}`} data-on={on} />
      {label && <span className="led__label mono">{label}</span>}
    </span>
  )
}
