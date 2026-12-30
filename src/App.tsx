import { useEffect, useState } from 'react'
import { I18nProvider, useI18n } from './i18n'
import { updateSettings, useSettings, type Theme } from './lib/settings'
import { session } from './lib/session'
import { registerServiceWorker, watchInstallPrompt } from './lib/pwa'
import { TopBar } from './components/TopBar'
import { SidePanel } from './components/SidePanel'
import { ScopeView } from './components/ScopeView'
import { TerminalView } from './components/TerminalView'
import { DashboardView } from './components/DashboardView'
import { StatusBar } from './components/StatusBar'
import { Toasts } from './components/Toasts'
import { Icon, type IconName } from './components/Icon'

type ViewTab = 'scope' | 'terminal' | 'dashboard' | 'split'
const TABS: Array<{ id: ViewTab; icon: IconName }> = [
  { id: 'scope', icon: 'wave' },
  { id: 'terminal', icon: 'terminal' },
  { id: 'dashboard', icon: 'grid' },
  { id: 'split', icon: 'split' },
]

// ↑↑↓↓←→←→BA toggles the CRT phosphor theme. A secret for people who read the source.
const KONAMI = [
  'ArrowUp',
  'ArrowUp',
  'ArrowDown',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ArrowLeft',
  'ArrowRight',
  'b',
  'a',
]

function applyTheme(theme: Theme, crt: boolean): void {
  const root = document.documentElement
  if (crt) {
    root.dataset.theme = 'dark'
    root.dataset.crt = 'on'
    return
  }
  delete root.dataset.crt
  if (theme === 'system') delete root.dataset.theme
  else root.dataset.theme = theme
}

export default function App() {
  const { t } = useI18n()
  const settings = useSettings()
  const [view, setView] = useState<ViewTab>('scope')
  const [sideOpen, setSideOpen] = useState(() => window.innerWidth > 1100)
  const transportId = session.ui.use('transportId')

  useEffect(() => applyTheme(settings.theme, settings.crt), [settings.theme, settings.crt])
  useEffect(() => {
    registerServiceWorker()
    return watchInstallPrompt()
  }, [])
  useEffect(() => {
    void session.refreshPorts()
  }, [transportId])

  useEffect(() => {
    let pos = 0
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      )
        return
      if (e.key === KONAMI[pos]) {
        pos++
        if (pos === KONAMI.length) {
          pos = 0
          updateSettings({ crt: !settings.crt, theme: 'dark' })
        }
      } else pos = e.key === KONAMI[0] ? 1 : 0
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [settings.crt])

  return (
    <div className="app">
      <TopBar />
      <div className="main">
        {sideOpen && <SidePanel />}
        <div className="content">
          <div className="content__bar">
            <div className="sb-tabs" role="tablist">
              {TABS.map((tab) => (
                <button
                  key={tab.id}
                  className={`sb-tab${view === tab.id ? ' sb-tab--on' : ''}`}
                  role="tab"
                  aria-selected={view === tab.id}
                  onClick={() => setView(tab.id)}
                  title={t(`view.${tab.id}`)}
                >
                  <Icon name={tab.icon} size={14} />
                  <span className="tab__label">{t(`view.${tab.id}`)}</span>
                </button>
              ))}
            </div>
            <span className="sb-grow" />
            <button
              className={`sb-btn sb-btn--icon${sideOpen ? ' is-active' : ''}`}
              onClick={() => setSideOpen((o) => !o)}
              aria-label="toggle panel"
              aria-pressed={sideOpen}
            >
              <Icon name="grid" />
            </button>
          </div>
          <div className={`content__view content__view--${view}`}>
            {view === 'scope' && <ScopeView active />}
            {view === 'terminal' && <TerminalView active />}
            {view === 'dashboard' && <DashboardView />}
            {view === 'split' && (
              <>
                <ScopeView active />
                <TerminalView active />
              </>
            )}
          </div>
        </div>
      </div>
      <StatusBar />
      <Toasts />
    </div>
  )
}

export function Root() {
  return (
    <I18nProvider>
      <App />
    </I18nProvider>
  )
}
