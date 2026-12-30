import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../../i18n'
import { updateSettings, useSettings, type Macro } from '../../lib/settings'
import { session } from '../../lib/session'
import { Icon } from '../Icon'
import { Section } from './ConnectionSection'

type Ending = 'lf' | 'crlf' | 'cr' | 'none'
const ENDINGS: Record<Ending, string> = { lf: '\n', crlf: '\r\n', cr: '\r', none: '' }

let macroSeq = 1
const uid = () => `m${Date.now().toString(36)}${macroSeq++}`

export function SendSection() {
  const { t } = useI18n()
  const settings = useSettings()
  const status = session.ui.use('status')
  const [hex, setHex] = useState(false)
  const [text, setText] = useState('')
  const [ending, setEnding] = useState<Ending>('lf')
  const [repeat, setRepeat] = useState(false)
  const [interval, setIntervalMs] = useState(1000)
  const [historyIdx, setHistoryIdx] = useState(-1)
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState<Macro>({ id: '', label: '', payload: '', hex: false })
  const areaRef = useRef<HTMLTextAreaElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const isOpen = status === 'open'
  const history = settings.sendHistory

  const send = async () => {
    if (!text.trim()) return
    if (await session.sendText(text, ENDINGS[ending], hex)) {
      setText('')
      setHistoryIdx(-1)
      areaRef.current?.focus()
    }
  }

  // Periodic send
  useEffect(() => {
    if (!repeat || !isOpen) return
    const id = setInterval(
      () => {
        if (text.trim()) void session.sendText(text, ENDINGS[ending], hex)
      },
      Math.max(50, interval),
    )
    return () => clearInterval(id)
  }, [repeat, interval, text, ending, hex, isOpen])

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      void send()
    } else if (e.key === 'ArrowUp' && !hex) {
      e.preventDefault()
      const next = historyIdx === -1 ? 0 : Math.min(historyIdx + 1, history.length - 1)
      if (history[next] !== undefined) {
        setHistoryIdx(next)
        setText(history[next])
      }
    } else if (e.key === 'ArrowDown' && !hex) {
      e.preventDefault()
      const next = historyIdx === -1 ? -1 : historyIdx - 1
      setHistoryIdx(next)
      setText(next === -1 ? '' : history[next])
    } else if (e.key === 'Escape') {
      setText('')
      setHistoryIdx(-1)
    }
  }

  const sendMacro = (m: Macro) => {
    if (m.hex) void session.sendText(m.payload, '', true)
    else void session.sendText(m.payload, ENDINGS[ending], false)
  }

  const saveDraft = () => {
    if (!draft.payload.trim() || !draft.label.trim()) return
    const macro: Macro = { ...draft, id: draft.id || uid() }
    const rest = settings.macros.filter((m) => m.id !== macro.id)
    updateSettings({ macros: [...rest, macro] })
    setDraft({ id: '', label: '', payload: '', hex: false })
    setAdding(false)
  }

  return (
    <Section title={t('send.title')}>
      <div className="sb-tabs" role="tablist">
        <button
          className={`sb-tab${!hex ? ' sb-tab--on' : ''}`}
          role="tab"
          aria-selected={!hex}
          onClick={() => setHex(false)}
        >
          {t('send.text')}
        </button>
        <button
          className={`sb-tab${hex ? ' sb-tab--on' : ''}`}
          role="tab"
          aria-selected={hex}
          onClick={() => setHex(true)}
        >
          {t('send.hex')}
        </button>
      </div>

      {hex ? (
        <input
          ref={areaRef as unknown as React.RefObject<HTMLInputElement>}
          className="sb-input mono"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={t('send.placeholderHex')}
          spellCheck={false}
          autoComplete="off"
          aria-label={t('send.hex')}
        />
      ) : (
        <textarea
          ref={areaRef}
          className="sb-textarea mono send__area"
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={t('send.placeholder')}
          spellCheck={false}
          aria-label={t('send.text')}
        />
      )}

      <div className="sb-row">
        {!hex ? (
          <label className="sb-field sb-grow">
            <span className="label-caps">{t('send.ending')}</span>
            <select
              className="sb-select"
              value={ending}
              onChange={(e) => setEnding(e.target.value as Ending)}
            >
              {(Object.keys(ENDINGS) as Ending[]).map((k) => (
                <option key={k} value={k}>
                  {t(`send.${k}`)}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <span className="sb-grow" />
        )}
        <button
          className="sb-btn sb-btn--primary sb-grow"
          onClick={() => void send()}
          disabled={!text.trim() || !isOpen}
        >
          <Icon name="send" /> {t('send.send')}
        </button>
      </div>

      <div className="sb-row sb-row--wrap">
        <label className="check">
          <input
            type="checkbox"
            checked={repeat}
            onChange={(e) => setRepeat(e.target.checked)}
            disabled={!isOpen}
          />
          <span>{t('send.repeat')}</span>
        </label>
        <label className="sb-row">
          <span className="label-caps">{t('send.every')}</span>
          <input
            className="sb-input mono send__interval"
            type="number"
            min={50}
            step={50}
            value={interval}
            onChange={(e) => setIntervalMs(Number(e.target.value))}
            disabled={!repeat}
          />
          <span className="label-caps">{t('send.ms')}</span>
        </label>
      </div>

      <div className="label-caps send__macros">{t('send.macros')}</div>
      <div className="macros">
        {settings.macros.map((m) => (
          <button
            key={m.id}
            className={`macro${m.hex ? ' macro--hex' : ''}`}
            onClick={() => sendMacro(m)}
            disabled={!isOpen}
            title={`${m.payload}${m.hex ? ' (hex)' : ''}`}
          >
            <span className="macro__label">{m.label}</span>
            <span className="macro__payload mono">{m.payload}</span>
            <span
              className="macro__del"
              role="button"
              tabIndex={0}
              onClick={(e) => {
                e.stopPropagation()
                updateSettings({ macros: settings.macros.filter((x) => x.id !== m.id) })
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter')
                  updateSettings({ macros: settings.macros.filter((x) => x.id !== m.id) })
              }}
              title={t('send.delete')}
              aria-label={`${t('send.delete')} ${m.label}`}
            >
              <Icon name="close" size={12} />
            </span>
          </button>
        ))}
        {adding ? (
          <div className="macro-draft">
            <input
              className="sb-input"
              placeholder={t('send.macroLabel')}
              value={draft.label}
              onChange={(e) => setDraft({ ...draft, label: e.target.value })}
              autoFocus
            />
            <input
              className="sb-input mono"
              placeholder={t('send.macroPayload')}
              value={draft.payload}
              onChange={(e) => setDraft({ ...draft, payload: e.target.value })}
              spellCheck={false}
            />
            <label className="check">
              <input
                type="checkbox"
                checked={draft.hex}
                onChange={(e) => setDraft({ ...draft, hex: e.target.checked })}
              />
              <span className="label-caps">{t('send.hex')}</span>
            </label>
            <div className="sb-row">
              <button
                className="sb-btn sb-btn--sm sb-btn--primary"
                onClick={saveDraft}
                disabled={!draft.label.trim() || !draft.payload.trim()}
              >
                {t('send.addMacro')}
              </button>
              <button className="sb-btn sb-btn--sm" onClick={() => setAdding(false)}>
                {t('common.cancel')}
              </button>
            </div>
          </div>
        ) : (
          <button className="sb-btn sb-btn--sm sb-btn--block" onClick={() => setAdding(true)}>
            <Icon name="plus" size={12} /> {t('send.addMacro')}
          </button>
        )}
      </div>

      <div className="sb-row">
        <button
          className="sb-btn sb-btn--sm sb-grow"
          onClick={() => fileRef.current?.click()}
          disabled={!isOpen}
        >
          <Icon name="file" size={14} /> {t('send.file')}
        </button>
        <input
          ref={fileRef}
          type="file"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) await session.sendBytes(new Uint8Array(await f.arrayBuffer()))
          }}
        />
      </div>
    </Section>
  )
}
