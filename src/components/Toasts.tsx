import { useI18n, type Locale } from '../i18n'
import type { I18nKey } from '../i18n/en'
import { session } from '../lib/session'
import { ACHIEVEMENTS } from '../fun/achievements'
import { Icon } from './Icon'

const ACH_NAME = Object.fromEntries(ACHIEVEMENTS.map((a) => [a.id, a.name])) as Record<
  string,
  I18nKey
>
const ACH_DESC = Object.fromEntries(ACHIEVEMENTS.map((a) => [a.id, a.desc])) as Record<
  string,
  I18nKey
>

/** Toast stack: errors (with the raw detail), infos, and achievement unlocks. */
export function Toasts() {
  const { t } = useI18n()
  const toasts = session.ui.use('toasts')
  if (toasts.length === 0) return null
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast toast--${toast.kind}`}>
          <span className="toast__icon">
            <Icon
              name={
                toast.kind === 'error'
                  ? 'warning'
                  : toast.kind === 'achievement'
                    ? 'trophy'
                    : 'info'
              }
            />
          </span>
          <div className="toast__body">
            {toast.kind === 'achievement' && toast.ach ? (
              <>
                <div className="label-caps">{t('ach.unlocked')}</div>
                <div className="toast__title">{t(ACH_NAME[toast.ach] ?? 'ach.firstByte.name')}</div>
                <div className="toast__desc">{t(ACH_DESC[toast.ach] ?? 'ach.firstByte.desc')}</div>
              </>
            ) : (
              <>
                {toast.key && <div className="toast__title">{t(toast.key, toast.params)}</div>}
                {toast.detail && <div className="toast__desc mono">{toast.detail}</div>}
              </>
            )}
          </div>
          <button
            className="sb-btn sb-btn--icon sb-btn--sm"
            onClick={() => session.dismissToast(toast.id)}
            aria-label={t('common.close')}
          >
            <Icon name="close" size={12} />
          </button>
        </div>
      ))}
    </div>
  )
}

export type { Locale }
