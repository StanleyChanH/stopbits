import { useCallback, useEffect, useRef, useState } from 'react'
import { useI18n } from '../i18n'
import {
  useSettings,
  updateSettings,
  type Settings,
  type TimestampMode,
  type TermMode,
} from '../lib/settings'
import { session } from '../lib/session'
import { ByteRing } from '../core/ByteRing'
import type { TerminalLine } from '../core/types'
import { formatClock, formatDelta, formatElapsed } from '../lib/format'
import { copyText } from '../lib/export'
import { Icon } from './Icon'

type Row = TerminalLine & { kind: 'text' | 'frame' }
type TermPrefs = Settings['terminal']

const FS = 12.5
const MONO = () =>
  getComputedStyle(document.documentElement).getPropertyValue('--font-mono') || 'monospace'
const css = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim()

interface Geometry {
  charW: number
  lineH: number
  cols: number
  rows: number
  tsW: number
  dirW: number
}

const rowsOf = (r: Row, wrap: boolean, cols: number) =>
  wrap ? Math.max(1, Math.ceil(r.text.length / cols)) : 1

function showDir(r: Row, p: TermPrefs): boolean {
  if (r.kind === 'frame') return p.mode === 'frames' && p.showRx
  if (p.mode === 'frames') return r.dir !== 'rx'
  return r.dir === 'rx' ? p.showRx : r.dir === 'tx' ? p.showTx : p.showSys
}

/**
 * Canvas terminal. Rows live in a plain array (bounded by settings), the visible window is
 * rendered per frame from prefix sums of visual rows, so scrolling and wrapping never touch
 * off-screen rows. The display can be paused while capture continues in the worker.
 */
export function TerminalView({ active }: { active: boolean }) {
  const { t } = useI18n()
  const term = useSettings().terminal
  const connectedAt = session.ui.use('connectedAt')

  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const lines = useRef<Row[]>([])
  const cum = useRef<number[]>([0])
  const paused = useRef(false)
  const [pausedUi, setPausedUi] = useState(false)
  const queued = useRef<{ rows: Row[]; folded: number }>({ rows: [], folded: 0 })
  const scroll = useRef(0)
  const hexScroll = useRef(0)
  const dirty = useRef(true)
  const raf = useRef(0)
  const lastW = useRef(0)
  const filterRe = useRef<RegExp | null>(null)
  const [showFilter, setShowFilter] = useState(false)
  const [count, setCount] = useState(0)
  const lastCountUpdate = useRef(0)
  const rxTail = useRef(new ByteRing(64 * 1024))
  const rxTotal = useRef(0)
  const [copied, setCopied] = useState(false)
  const g = useRef<Geometry>({ charW: 7, lineH: 18, cols: 80, rows: 24, tsW: 0, dirW: 4 })
  const termRef = useRef(term)
  useEffect(() => {
    termRef.current = term
  }, [term])

  const append = useCallback((rows: Row[]) => {
    const arr = lines.current
    const c = cum.current
    const p = termRef.current
    const max = p.maxLines
    for (const r of rows) {
      arr.push(r)
      c.push(c[c.length - 1] + rowsOf(r, p.wrap, g.current.cols))
    }
    if (arr.length > max) {
      const excess = arr.length - max
      arr.splice(0, excess)
      c.splice(0, excess)
    }
    dirty.current = true
  }, [])

  useEffect(() => {
    session.onLines = (ls, folded) => {
      const rows: Row[] = ls.map((l) => ({ ...l, kind: 'text' }))
      if (folded)
        rows.push({
          id: -folded,
          t: ls.at(-1)?.t ?? performance.now(),
          dir: 'sys',
          kind: 'text',
          text: `⋯ ${folded}`,
        })
      if (paused.current) {
        const q = queued.current
        q.rows.push(...rows)
        if (q.rows.length > termRef.current.maxLines)
          q.rows.splice(0, q.rows.length - termRef.current.maxLines)
      } else append(rows)
    }
    session.onSnapshot = (snap) => {
      rxTotal.current += snap.rawTail.length
      rxTail.current.push(snap.rawTail)
      if (snap.frames.length)
        append(
          snap.frames.map<Row>((f) => ({
            id: f.t * 1000 + f.text.length,
            t: f.t,
            dir: 'rx',
            kind: 'frame',
            text: f.text,
          })),
        )
      else if (termRef.current.mode === 'hex' && snap.rawTail.length) dirty.current = true
    }
    session.onClear = () => {
      lines.current = []
      cum.current = [0]
      queued.current = { rows: [], folded: 0 }
      rxTail.current.clear()
      rxTotal.current = 0
      scroll.current = 0
      hexScroll.current = 0
      dirty.current = true
    }
    return () => {
      session.onLines = null
      session.onClear = null
    }
  }, [append])

  // ---- Rendering ----
  const draw = useCallback(() => {
    raf.current = 0
    const canvas = canvasRef.current
    const wrap = wrapRef.current
    if (!canvas || !wrap) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const p = termRef.current

    const dpr = window.devicePixelRatio || 1
    const W = wrap.clientWidth
    const H = wrap.clientHeight
    if (W === 0 || H === 0) return
    if (
      canvas.width !== Math.round(W * dpr) ||
      canvas.height !== Math.round(H * dpr) ||
      lastW.current !== W
    ) {
      canvas.width = Math.round(W * dpr)
      canvas.height = Math.round(H * dpr)
      canvas.style.width = `${W}px`
      canvas.style.height = `${H}px`
      lastW.current = W
      // Column count changed: recompute wrapped row counts.
      cum.current = [0]
      lines.current.forEach(
        (r, i) => (cum.current[i + 1] = cum.current[i] + rowsOf(r, p.wrap, g.current.cols)),
      )
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    const mono = MONO()
    ctx.font = `${FS}px ${mono}`
    const geo = g.current
    geo.charW = ctx.measureText('M').width || 7
    geo.lineH = Math.round(FS * 1.42)
    geo.rows = Math.max(1, Math.floor(H / geo.lineH))
    geo.dirW = 4
    geo.tsW = p.showTs === 'none' ? 0 : p.showTs === 'abs' ? 13 : p.showTs === 'rel' ? 14 : 9
    geo.cols = Math.max(10, Math.floor((W - (geo.tsW + geo.dirW + 2) * geo.charW - 16) / geo.charW))

    const colors = {
      bg: css('--scope-bg'),
      fg: css('--fg'),
      muted: css('--fg-muted'),
      faint: css('--fg-faint'),
      rx: css('--rx'),
      tx: css('--tx'),
      sys: css('--info'),
      warn: css('--warn'),
      border: css('--border'),
      hi: css('--accent-dim'),
    }
    ctx.fillStyle = colors.bg
    ctx.fillRect(0, 0, W, H)

    if (p.mode === 'hex') {
      drawHex(ctx, W, H, geo, colors, hexScroll.current, rxTail.current, rxTotal.current)
      if (hexScroll.current) badge(ctx, W, colors, `↑ ${hexScroll.current}`)
      return
    }

    const arr = lines.current
    const c = cum.current
    const total = c[c.length - 1]
    const re = filterRe.current
    const rows = geo.rows
    const startRow = Math.max(0, total - rows - scroll.current)
    let drawn = 0

    if (re) {
      let skipped = scroll.current
      const picked: Row[] = []
      for (let i = arr.length - 1; i >= 0 && picked.length < rows; i--) {
        const r = arr[i]
        if (!showDir(r, p) || !re.test(r.text)) continue
        if (skipped > 0) {
          skipped--
          continue
        }
        picked.push(r)
      }
      for (let k = picked.length - 1; k >= 0; k--) {
        drawLine(
          ctx,
          picked[k],
          0,
          drawn * geo.lineH,
          geo,
          colors,
          p.showTs,
          connectedAt,
          picked[k + 1]?.t,
          W,
          true,
        )
        drawn++
      }
    } else {
      let lo = 0
      let hi = c.length - 1
      while (lo < hi) {
        const mid = (lo + hi) >>> 1
        if (c[mid] <= startRow) lo = mid + 1
        else hi = mid
      }
      let rowIdx = c[lo]
      for (let i = lo; i < arr.length && drawn < rows; i++) {
        const r = arr[i]
        if (showDir(r, p)) {
          const vr = c[i + 1] - c[i]
          for (let k = Math.max(0, startRow - rowIdx); k < vr && drawn < rows; k++) {
            drawLine(
              ctx,
              r,
              k,
              drawn * geo.lineH,
              geo,
              colors,
              p.showTs,
              connectedAt,
              arr[i - 1]?.t,
              W,
              false,
            )
            drawn++
          }
        }
        rowIdx = c[i + 1]
      }
    }

    if (arr.length === 0) {
      ctx.fillStyle = colors.faint
      ctx.textAlign = 'center'
      ctx.fillText(t('term.empty'), W / 2, H / 2)
      ctx.textAlign = 'left'
    }
    if (scroll.current && arr.length) badge(ctx, W, colors, `↑ ${scroll.current}`)
    if (queued.current.rows.length)
      badge(ctx, W, colors, `+${queued.current.rows.length.toLocaleString()}`, colors.warn)

    const now = performance.now()
    if (now - lastCountUpdate.current > 500) {
      lastCountUpdate.current = now
      setCount(arr.length)
    }
  }, [connectedAt, t])

  useEffect(() => {
    if (!active) return
    const loop = () => {
      if (dirty.current) {
        dirty.current = false
        draw()
      }
      raf.current = requestAnimationFrame(loop)
    }
    raf.current = requestAnimationFrame(loop)
    const ro = new ResizeObserver(() => {
      dirty.current = true
    })
    if (wrapRef.current) ro.observe(wrapRef.current)
    return () => {
      cancelAnimationFrame(raf.current)
      ro.disconnect()
    }
  }, [active, draw])

  useEffect(() => {
    dirty.current = true
  }, [term])
  useEffect(() => {
    termRef.current = term
    dirty.current = true
  }, [term])

  // ---- Controls ----
  const setMode = (patch: Partial<TermPrefs>) => updateSettings({ terminal: { ...term, ...patch } })

  const togglePause = useCallback(() => {
    paused.current = !paused.current
    setPausedUi(paused.current)
    if (!paused.current) {
      const q = queued.current
      append(q.rows)
      q.rows = []
    }
    dirty.current = true
  }, [append])

  const onWheel = (e: React.WheelEvent) => {
    const step = Math.sign(e.deltaY) * 3
    if (term.mode === 'hex') hexScroll.current = Math.max(0, hexScroll.current + step)
    else {
      const total = cum.current[cum.current.length - 1]
      scroll.current = Math.min(
        Math.max(0, total - g.current.rows),
        Math.max(0, scroll.current + step),
      )
    }
    dirty.current = true
  }

  const applyFilter = (v: string) => {
    scroll.current = 0
    try {
      const s = v.trim()
      const m = /^\/(.+)\/([gimsuy]*)$/.exec(s)
      filterRe.current =
        s === ''
          ? null
          : m
            ? new RegExp(m[1], m[2])
            : new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')
    } catch {
      filterRe.current = null
    }
    dirty.current = true
  }

  const copyVisible = async () => {
    const re = filterRe.current
    const ok = await copyText(
      lines.current
        .filter((r) => showDir(r, term) && (!re || re.test(r.text)))
        .map((r) => r.text)
        .join('\n'),
    )
    if (ok) {
      setCopied(true)
      setTimeout(() => setCopied(false), 1200)
    }
  }

  return (
    <div className="view view--term">
      <div className="toolbar">
        <div className="sb-tabs" role="tablist">
          {(['text', 'frames', 'hex'] as TermMode[]).map((m) => (
            <button
              key={m}
              className={`sb-tab${term.mode === m ? ' sb-tab--on' : ''}`}
              role="tab"
              aria-selected={term.mode === m}
              onClick={() => setMode({ mode: m })}
            >
              {t(`term.mode.${m}`)}
            </button>
          ))}
        </div>
        {term.mode !== 'hex' && (
          <>
            <label className="sb-row toolbar__item">
              <span className="label-caps">{t('term.timestamps')}</span>
              <select
                className="sb-select sb-select--sm"
                value={term.showTs}
                onChange={(e) => setMode({ showTs: e.target.value as TimestampMode })}
              >
                {(['none', 'abs', 'rel', 'delta'] as TimestampMode[]).map((m) => (
                  <option key={m} value={m}>
                    {t(`term.ts.${m}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={term.wrap}
                onChange={(e) => {
                  const wrap = e.target.checked
                  cum.current = [0]
                  lines.current.forEach(
                    (r, i) =>
                      (cum.current[i + 1] = cum.current[i] + rowsOf(r, wrap, g.current.cols)),
                  )
                  setMode({ wrap })
                }}
              />
              <span>{t('term.wrap')}</span>
            </label>
          </>
        )}
        <button
          className={`sb-btn sb-btn--sm${pausedUi ? ' is-active' : ''}`}
          onClick={togglePause}
          title="Space"
        >
          <Icon name={pausedUi ? 'play' : 'pause'} size={14} />{' '}
          {pausedUi ? t('scope.resume') : t('scope.pause')}
        </button>
        {term.mode !== 'hex' && (
          <button
            className={`sb-btn sb-btn--icon sb-btn--sm${showFilter ? ' is-active' : ''}`}
            onClick={() => {
              setShowFilter((s) => !s)
              if (showFilter) applyFilter('')
            }}
            title={t('term.filter')}
            aria-label={t('term.filter')}
          >
            <Icon name="search" size={14} />
          </button>
        )}
        {showFilter && term.mode !== 'hex' && (
          <input
            className="sb-input sb-input--sm mono toolbar__filter"
            placeholder={t('term.filterPlaceholder')}
            onChange={(e) => applyFilter(e.target.value)}
            spellCheck={false}
            autoFocus
          />
        )}
        {term.mode !== 'hex' &&
          (['rx', 'tx', 'sys'] as const).map((d) => {
            const key = `show${d[0].toUpperCase()}${d.slice(1)}` as 'showRx' | 'showTx' | 'showSys'
            const labelKey =
              d === 'rx' ? 'term.showRx' : d === 'tx' ? 'term.showTx' : 'term.showSys'
            return (
              <label key={d} className="check check--sm">
                <input
                  type="checkbox"
                  checked={term[key]}
                  onChange={(e) => setMode({ [key]: e.target.checked } as Partial<TermPrefs>)}
                />
                <span className={`dir dir--${d}`}>{t(labelKey)}</span>
              </label>
            )
          })}
        <span className="sb-grow" />
        <span className="label-caps toolbar__count">
          {count ? t('term.rows', { n: count.toLocaleString() }) : ''}
        </span>
        <button
          className="sb-btn sb-btn--icon sb-btn--sm"
          onClick={() => void copyVisible()}
          title={copied ? t('term.copied') : t('term.copy')}
          aria-label={t('term.copy')}
        >
          <Icon name="copy" size={14} />
        </button>
        <button
          className="sb-btn sb-btn--icon sb-btn--sm"
          onClick={() => session.clear()}
          title={t('term.clear')}
          aria-label={t('term.clear')}
        >
          <Icon name="trash" size={14} />
        </button>
      </div>
      <div className="view__canvas-wrap" ref={wrapRef}>
        <canvas
          ref={canvasRef}
          className="view__canvas"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === ' ') {
              e.preventDefault()
              togglePause()
            }
          }}
          onWheel={onWheel}
        />
        {pausedUi && (
          <div className="overlay-banner">
            <Icon name="pause" size={14} /> {t('term.paused')}
          </div>
        )}
      </div>
    </div>
  )
}

function drawLine(
  ctx: CanvasRenderingContext2D,
  r: Row,
  visualIdx: number,
  y: number,
  g: Geometry,
  colors: Record<string, string>,
  tsMode: TimestampMode,
  connectedAt: number | null,
  prevT: number | undefined,
  W: number,
  highlight: boolean,
) {
  let x = 8
  const baseline = y + g.lineH - 4
  if (highlight) {
    ctx.fillStyle = colors.hi
    ctx.fillRect(0, y, W, g.lineH)
  }
  if (tsMode !== 'none') {
    const s =
      tsMode === 'abs'
        ? formatClock(r.t)
        : tsMode === 'rel'
          ? formatElapsed(connectedAt !== null ? r.t - connectedAt : r.t)
          : prevT === undefined
            ? ''
            : formatDelta(r.t - prevT)
    ctx.fillStyle = colors.faint
    ctx.fillText(s, x, baseline)
    x += (g.tsW + 1) * g.charW
  }
  ctx.fillStyle =
    r.kind === 'frame'
      ? colors.rx
      : r.dir === 'rx'
        ? colors.rx
        : r.dir === 'tx'
          ? colors.tx
          : colors.sys
  ctx.fillText((r.kind === 'frame' ? 'FRM' : r.dir.toUpperCase()).padEnd(g.dirW), x, baseline)
  x += (g.dirW + 1) * g.charW
  ctx.fillStyle = r.truncated
    ? colors.warn
    : r.dir === 'sys'
      ? colors.muted
      : r.dir === 'tx'
        ? colors.tx
        : r.kind === 'frame'
          ? colors.rx
          : colors.fg
  ctx.fillText(
    g.cols > 0 ? r.text.slice(visualIdx * g.cols, (visualIdx + 1) * g.cols) : r.text,
    x,
    baseline,
    Math.max(0, W - x - 8),
  )
}

function badge(
  ctx: CanvasRenderingContext2D,
  W: number,
  colors: Record<string, string>,
  text: string,
  color = colors.muted,
) {
  ctx.font = `${FS - 1}px ${MONO()}`
  const w = ctx.measureText(text).width + 12
  ctx.fillStyle = colors.bg
  ctx.globalAlpha = 0.85
  ctx.fillRect(W - w - 8, 8, w, 18)
  ctx.globalAlpha = 1
  ctx.strokeStyle = colors.border
  ctx.strokeRect(W - w - 7.5, 8.5, w - 1, 17)
  ctx.fillStyle = color
  ctx.fillText(text, W - w - 2, 21)
  ctx.font = `${FS}px ${MONO()}`
}

function drawHex(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  g: Geometry,
  colors: Record<string, string>,
  scrollRows: number,
  ring: ByteRing,
  total: number,
) {
  const perRow = 16
  const available = Math.floor(ring.length / perRow)
  const shown = Math.min(g.rows - 1, available)
  const startRow = Math.max(0, available - shown - scrollRows)
  const baseOffset = total - ring.length
  const x0 = 8
  const hexX = x0 + 9 * g.charW
  const asciiX = x0 + (9 + 48 + 3) * g.charW
  const asciiCols = Math.max(1, Math.floor((W - asciiX - 8) / g.charW))
  for (let i = 0; i < shown; i++) {
    const rowIdx = startRow + i
    const y = i * g.lineH + g.lineH - 4
    const bytes = ring.slice(rowIdx * perRow, rowIdx * perRow + perRow)
    ctx.fillStyle = colors.faint
    ctx.fillText((baseOffset + rowIdx * perRow).toString(16).padStart(8, '0').toUpperCase(), x0, y)
    let hexStr = ''
    let ascii = ''
    for (let b = 0; b < perRow; b++) {
      const v = bytes[b]
      if (v !== undefined) {
        hexStr += v.toString(16).padStart(2, '0').toUpperCase() + ' '
        ascii += v >= 0x20 && v < 0x7f ? String.fromCharCode(v) : '·'
      } else {
        hexStr += '   '
        ascii += ' '
      }
      if (b === 7) hexStr += ' '
    }
    ctx.fillStyle = colors.fg
    ctx.fillText(hexStr, hexX, y)
    ctx.fillStyle = colors.muted
    ctx.fillText(ascii.slice(0, asciiCols), asciiX, y)
  }
  if (ring.length === 0) {
    ctx.fillStyle = colors.faint
    ctx.textAlign = 'center'
    ctx.fillText('…', W / 2, H / 2)
    ctx.textAlign = 'left'
  }
}
