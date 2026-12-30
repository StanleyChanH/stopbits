import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { en, type I18nKey } from './en'
import { zhCN } from './zh-CN'

export type Locale = 'en' | 'zh-CN'

const TABLES: Record<Locale, typeof en> = { en, 'zh-CN': zhCN }

export function detectLocale(): Locale {
  try {
    const saved = localStorage.getItem('stopbits.locale')
    if (saved === 'en' || saved === 'zh-CN') return saved
  } catch {
    /* storage unavailable */
  }
  return navigator.language.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en'
}

/** Replace `{name}` placeholders. */
export function interpolate(template: string, params?: Record<string, string | number>): string {
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m))
}

type T = (key: I18nKey, params?: Record<string, string | number>) => string
/** Like `t` but for keys computed at runtime (protocol ids from the worker, etc.). Falls back to the key. */
type Tx = (key: string, params?: Record<string, string | number>) => string

const I18nContext = createContext<{ t: T; tx: Tx; locale: Locale; setLocale: (l: Locale) => void }>(
  {
    t: (k) => k,
    tx: (k) => k,
    locale: 'en',
    setLocale: () => {},
  },
)

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(detectLocale)

  const setLocale = useCallback((l: Locale) => {
    setLocaleState(l)
    try {
      localStorage.setItem('stopbits.locale', l)
    } catch {
      /* ignore */
    }
  }, [])

  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])

  const t = useCallback<T>(
    (key, params) => {
      const s = TABLES[locale][key] ?? en[key] ?? key
      return interpolate(s, params)
    },
    [locale],
  )
  const tx = useCallback<Tx>(
    (key, params) => {
      const s =
        (TABLES[locale] as Record<string, string>)[key] ??
        (en as Record<string, string>)[key] ??
        key
      return interpolate(s, params)
    },
    [locale],
  )

  const value = useMemo(() => ({ t, tx, locale, setLocale }), [t, tx, locale, setLocale])
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n() {
  return useContext(I18nContext)
}
