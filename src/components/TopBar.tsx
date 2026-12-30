import { useEffect, useState } from 'react'
import { Icon, Logo } from './Icon'
import { Popover } from './Popover'
import { useI18n } from '../i18n'
import { getSettings, updateSettings, useSettings, type Theme } from '../lib/settings'
import { session } from '../lib/session'
import { STANDARD_BAUDS } from '../core/types'
import { ACHIEVEMENTS } from '../fun/achievements'
import { DEMO_FORMATS, type DemoFormat } from '../transport/DemoTransport'
import { onInstallChange, promptInstall } from '../lib/pwa'

const REPO = 'https://github.com/StanleyChanH/stopbits'

export function TopBar() {
  const { t, locale, setLocale } = useI18n()
  const settings = useSettings()
  const status = session.ui.use('status')
  const transportId = session.ui.use('transportId')
  const ports = session.ui.use('ports')
  const selectedPort = session.ui.use('selectedPort')
  const [installable, setInstallable] = useState(false)

  useEffect(() => onInstallChange((e) => setInstallable(!!e)), [])

  const isOpen = status === 'open'
  const busy = status === 'opening'
  const isDemo = transportId === 'demo'
  const serialSupported = isDemo || session.transport.supported

  const setBaud = (v: number) =>
    updateSettings({ serial: { ...getSettings().serial, baudRate: v } })

  return (
    <header className="topbar">
      <div className="topbar__brand">
        <Logo size={22} />
        <span className="topbar__name">StopBits</span>
        <span className="topbar__tag label-caps">{t('app.tagline')}</span>
      </div>

      <div className="sb-tabs" role="tablist" aria-label="source">
        <button
          className="sb-tab"
          role="tab"
          aria-selected={!isDemo}
          disabled={isOpen}
          onClick={() => void session.setTransport('webserial')}
        >
          {t('topbar.port')}
        </button>
        <button
          className="sb-tab"
          role="tab"
          aria-selected={isDemo}
          disabled={isOpen}
          onClick={() => void session.setTransport('demo')}
          title={t('app.demoHint')}
        >
          {t('app.demo')}
        </button>
      </div>

      {!isDemo && (
        <div className="sb-row">
          <select
            className="sb-select mono topbar__port"
            value={selectedPort ?? ''}
            onChange={(e) => session.selectPort(e.target.value)}
            disabled={isOpen || !serialSupported}
            aria-label={t('conn.port')}
          >
            {ports.length === 0 && <option value="">{t('topbar.noPorts')}</option>}
            {ports.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
          <button
            className="sb-btn sb-btn--icon"
            onClick={() => void session.addPort()}
            disabled={isOpen || !serialSupported}
            title={t('topbar.addPort')}
            aria-label={t('topbar.addPort')}
          >
            <Icon name="plus" />
          </button>
          <button
            className="sb-btn sb-btn--icon"
            onClick={() => void session.refreshPorts()}
            disabled={isOpen}
            title={t('conn.refresh')}
            aria-label={t('conn.refresh')}
          >
            <Icon name="refresh" />
          </button>
        </div>
      )}

      {!isDemo && (
        <>
          <input
            className="sb-input mono topbar__baud"
            list="stopbits-bauds"
            type="number"
            inputMode="numeric"
            value={settings.serial.baudRate}
            min={50}
            max={12_000_000}
            step={1}
            onChange={(e) => {
              const v = Number(e.target.value)
              if (v > 0) setBaud(v)
            }}
            disabled={isOpen}
            aria-label={t('conn.baud')}
            title={t('conn.baud')}
          />
          <datalist id="stopbits-bauds">
            {STANDARD_BAUDS.map((b) => (
              <option key={b} value={b} />
            ))}
          </datalist>
        </>
      )}

      {isDemo && (
        <select
          className="sb-select topbar__demo"
          value={settings.demo.format}
          onChange={(e) => session.setDemo(e.target.value as DemoFormat, settings.demo.rateHz)}
          aria-label={t('conn.simFormat')}
          title={t('conn.simFormat')}
        >
          {DEMO_FORMATS.map((f) => (
            <option key={f} value={f}>
              {t(`proto.${f}.name`)}
            </option>
          ))}
        </select>
      )}

      <button
        className={`sb-btn sb-btn--primary topbar__connect${isOpen ? ' is-open' : ''}`}
        onClick={() => void (isOpen ? session.disconnect() : session.connect())}
        disabled={busy || !serialSupported}
        title={serialSupported ? undefined : t('app.unsupported')}
      >
        <Icon name={isOpen ? 'unplug' : 'plug'} />
        {isOpen ? t('topbar.disconnect') : busy ? t('topbar.connecting') : t('topbar.connect')}
      </button>

      <div className="topbar__spacer" />

      <button
        className={`sb-btn sb-btn--icon${settings.sound ? ' is-active' : ''}`}
        onClick={() => {
          const on = !settings.sound
          void session.geiger.setEnabled(on)
          updateSettings({ sound: on })
        }}
        title={t('topbar.soundHint')}
        aria-label={t('topbar.sound')}
        aria-pressed={settings.sound}
      >
        <Icon name={settings.sound ? 'volume' : 'volume-off'} />
      </button>

      <Popover
        title={t('topbar.achievements')}
        trigger={(open, toggle) => (
          <button
            className={`sb-btn sb-btn--icon${open ? ' is-active' : ''}`}
            onClick={toggle}
            title={t('topbar.achievements')}
            aria-label={t('topbar.achievements')}
          >
            <Icon name="trophy" />
          </button>
        )}
      >
        {() => (
          <AchievementsList
            enabled={settings.achievements}
            onToggle={() => {
              const on = !settings.achievements
              session.achievements.setEnabled(on)
              updateSettings({ achievements: on })
            }}
          />
        )}
      </Popover>

      <Popover
        title={t('topbar.theme')}
        trigger={(open, toggle) => (
          <button
            className={`sb-btn sb-btn--icon${open ? ' is-active' : ''}`}
            onClick={toggle}
            title={t('topbar.theme')}
            aria-label={t('topbar.theme')}
          >
            <Icon name={settings.crt ? 'crt' : settings.theme === 'light' ? 'sun' : 'moon'} />
          </button>
        )}
      >
        {() => (
          <div className="menu">
            {(['dark', 'light', 'system'] as Theme[]).map((th) => (
              <button
                key={th}
                className={`menu__item${!settings.crt && settings.theme === th ? ' is-selected' : ''}`}
                onClick={() => updateSettings({ theme: th, crt: false })}
              >
                <Icon name={th === 'light' ? 'sun' : th === 'dark' ? 'moon' : 'crt'} />
                {t(`theme.${th}`)}
              </button>
            ))}
            <div className="menu__sep" />
            <button
              className={`menu__item${settings.crt ? ' is-selected' : ''}`}
              onClick={() => updateSettings({ crt: true, theme: 'dark' })}
            >
              <Icon name="crt" />
              {t('theme.crt')}
            </button>
          </div>
        )}
      </Popover>

      <button
        className="sb-btn topbar__lang"
        onClick={() => setLocale(locale === 'en' ? 'zh-CN' : 'en')}
        lang={locale === 'en' ? 'zh-CN' : 'en'}
        title={locale === 'en' ? '切换到中文' : 'Switch to English'}
      >
        {locale === 'en' ? '中文' : 'EN'}
      </button>

      {installable && (
        <button
          className="sb-btn sb-btn--icon"
          onClick={() => void promptInstall()}
          title={t('topbar.install')}
          aria-label={t('topbar.install')}
        >
          <Icon name="install" />
        </button>
      )}

      <a
        className="sb-btn sb-btn--icon"
        href={REPO}
        target="_blank"
        rel="noreferrer noopener"
        title={t('topbar.github')}
        aria-label={t('topbar.github')}
      >
        <Icon name="github" />
      </a>
    </header>
  )
}

function AchievementsList({ enabled, onToggle }: { enabled: boolean; onToggle: () => void }) {
  const { t } = useI18n()
  const done = ACHIEVEMENTS.filter((a) => session.achievements.unlocked.has(a.id)).length
  return (
    <div className="ach">
      <div className="ach__head">
        <span className="label-caps">
          {t('ach.progress', { done, total: ACHIEVEMENTS.length })}
        </span>
        <label className="ach__toggle">
          <input type="checkbox" checked={enabled} onChange={onToggle} />
          <span>{t('common.on')}</span>
        </label>
      </div>
      <ul className="ach__list">
        {ACHIEVEMENTS.map((a) => {
          const on = session.achievements.unlocked.has(a.id)
          return (
            <li key={a.id} className={`ach__item${on ? ' is-unlocked' : ''}`}>
              <span className="ach__icon">
                <Icon name={on ? 'trophy' : 'square'} />
              </span>
              <div>
                <div className="ach__name">{t(a.name)}</div>
                <div className="ach__desc">{t(a.desc)}</div>
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
