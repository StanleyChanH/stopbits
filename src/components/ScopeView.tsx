import { useEffect, useMemo, useRef, useState } from 'react'
import { useI18n } from '../i18n'
import { updateSettings, useSettings, type ChannelPref } from '../lib/settings'
import { session } from '../lib/session'
import { paletteFor, useSystemLight } from '../lib/palette'
import { formatNumber, formatTick, niceStep, clamp } from '../lib/format'
import { exportPng } from '../lib/export'
import type { Trace } from '../core/types'
import type { ViewMode } from '../worker/pipeline.worker'
import { Icon } from './Icon'

const WINDOWS = [
  { ms: 1000, label: '1 s' },
  { ms: 2000, label: '2 s' },
  { ms: 5000, label: '5 s' },
  { ms: 10_000, label: '10 s' },
  { ms: 30_000, label: '30 s' },
  { ms: 60_000, label: '1 min' },
  { ms: 300_000, label: '5 min' },
]
const css = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim()

interface VisChannel {
  id: number
  name: string
  unit: string
  color: string
  scale: number
  offset: number
  axis: 'A' | 'B'
  visible: boolean
  last: number
  pref: ChannelPref
}

interface Interaction {
  zoom: number
  panMs: number
  fixed: { t0: number; t1: number } | null
  locked: boolean
  yA: [number, number] | null
  yB: [number, number] | null
  mouse: {
    x: number
    y: number
    inside: boolean
    down: boolean
    moved: boolean
    startX: number
    startPan: number
  }
  plot: { x: number; y: number; w: number; h: number }
  legend: Array<{ x: number; y: number; w: number; h: number; id: number }>
}

/**
 * The oscilloscope. Draws the worker's min/max traces as vertical envelopes per pixel column
 * with a two-pass glow (wide translucent under thin solid — cheaper than shadowBlur), on a
 * 10×8 graticule with one or two Y axes. Scroll zooms time around the cursor, drag pans,
 * double-click resets, Space pauses. Everything drawn is on canvas so PNG export is WYSIWYG.
 */
export function ScopeView({ active }: { active: boolean }) {
  const { t } = useI18n()
  const settings = useSettings()
  const channels = session.ui.use('channels')
  const [paused, setPaused] = useState(false)
  const [lockedUi, setLockedUi] = useState(false)
  const [stats, setStats] = useState(settings.scope.stats)
  const [hasData, setHasData] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const raf = useRef(0)
  const dirty = useRef(true)
  const st = useRef<Interaction>({
    zoom: 1,
    panMs: 0,
    fixed: null,
    locked: false,
    yA: null,
    yB: null,
    mouse: { x: -1, y: -1, inside: false, down: false, moved: false, startX: 0, startPan: 0 },
    plot: { x: 0, y: 0, w: 0, h: 0 },
    legend: [],
  })
  const pausedRef = useRef(paused)
  useEffect(() => {
    pausedRef.current = paused
  }, [paused])
  const lastVersion = useRef(-1)
  const lastHasData = useRef(0)
  const systemLight = useSystemLight()
  const palette = paletteFor(settings.theme, settings.crt, systemLight)

  const vis = useMemo<VisChannel[]>(
    () =>
      channels.map((c) => {
        const pref = settings.channelPrefs[c.name] ?? {}
        return {
          id: c.id,
          name: pref.label ?? c.name,
          unit: pref.unit ?? c.unit ?? '',
          color: pref.color ?? palette[c.id % palette.length],
          scale: pref.scale ?? 1,
          offset: pref.offset ?? 0,
          axis: pref.axis ?? 'A',
          visible: pref.visible ?? true,
          last: c.stats.last,
          pref,
        }
      }),
    [channels, settings.channelPrefs, palette],
  )
  const visible = useMemo(() => vis.filter((v) => v.visible), [vis])
  const visRef = useRef(visible)
  useEffect(() => {
    visRef.current = visible
  }, [visible])

  const spanMs = settings.scope.spanMs

  // Tell the worker what to decimate for.
  useEffect(() => {
    const s = st.current
    const ids = visible.map((v) => v.id)
    const buckets = Math.max(100, Math.floor(s.plot.w || 1000))
    let view: ViewMode
    if (pausedRef.current && s.fixed)
      view = { mode: 'fixed', t0: s.fixed.t0, t1: s.fixed.t1, buckets, visible: ids }
    else
      view = { mode: 'rolling', spanMs: spanMs / s.zoom, offsetMs: s.panMs, buckets, visible: ids }
    session.setView(view)
    dirty.current = true
  }, [visible, spanMs, paused])

  // ---- Draw ----
  const draw = () => {
    raf.current = 0
    const canvas = canvasRef.current
    const wrap = wrapRef.current
    if (!canvas || !wrap) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const dpr = window.devicePixelRatio || 1
    const W = wrap.clientWidth
    const H = wrap.clientHeight
    if (W === 0 || H === 0) return
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr)
      canvas.height = Math.round(H * dpr)
      canvas.style.width = `${W}px`
      canvas.style.height = `${H}px`
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

    const colors = {
      bg: css('--scope-bg'),
      fg: css('--fg'),
      muted: css('--fg-muted'),
      faint: css('--fg-faint'),
      grid: css('--grid'),
      gridStrong: css('--grid-strong'),
      border: css('--border-strong'),
      hi: css('--accent'),
    }
    const v = visRef.current
    const anyB = v.some((c) => c.axis === 'B')
    const plot = {
      x: 52,
      y: 10,
      w: Math.max(50, W - 52 - (anyB ? 52 : 12)),
      h: Math.max(50, H - 10 - 24),
    }
    st.current.plot = plot
    st.current.legend = []

    ctx.fillStyle = colors.bg
    ctx.fillRect(0, 0, W, H)

    // Graticule: 10 × 8 divisions, centre lines and ticks like a bench scope.
    ctx.lineWidth = 1
    for (let i = 0; i <= 10; i++) {
      const x = Math.round(plot.x + (plot.w * i) / 10) + 0.5
      ctx.strokeStyle = i === 5 ? colors.gridStrong : colors.grid
      ctx.beginPath()
      ctx.moveTo(x, plot.y)
      ctx.lineTo(x, plot.y + plot.h)
      ctx.stroke()
    }
    for (let j = 0; j <= 8; j++) {
      const y = Math.round(plot.y + (plot.h * j) / 8) + 0.5
      ctx.strokeStyle = j === 4 ? colors.gridStrong : colors.grid
      ctx.beginPath()
      ctx.moveTo(plot.x, y)
      ctx.lineTo(plot.x + plot.w, y)
      ctx.stroke()
    }
    ctx.strokeStyle = colors.gridStrong
    for (let i = 1; i < 10; i++) {
      const x = Math.round(plot.x + (plot.w * i) / 10) + 0.5
      ctx.beginPath()
      ctx.moveTo(x, plot.y + plot.h / 2 - 3)
      ctx.lineTo(x, plot.y + plot.h / 2 + 3)
      ctx.stroke()
    }
    ctx.strokeStyle = colors.border
    ctx.strokeRect(plot.x + 0.5, plot.y + 0.5, plot.w - 1, plot.h - 1)

    const snap = session.live.snapshot
    const mono = css('--font-mono')
    const sans = css('--font-ui')
    ctx.font = `11px ${mono}`
    ctx.textBaseline = 'middle'

    if (!snap || v.length === 0 || snap.channels.length === 0) {
      ctx.fillStyle = colors.faint
      ctx.font = `13px ${sans}`
      ctx.textAlign = 'center'
      // Only claim "hidden" once React knows the channels and every one is switched off.
      const allHidden =
        !!snap &&
        channels.length > 0 &&
        snap.channels.length > 0 &&
        vis.length > 0 &&
        v.length === 0
      ctx.fillText(
        allHidden ? t('scope.noVisible') : t('scope.empty'),
        plot.x + plot.w / 2,
        plot.y + plot.h / 2,
      )
      ctx.textAlign = 'left'
      setHasData(false)
      return
    }
    const now = performance.now()
    if (now - lastHasData.current > 400) {
      lastHasData.current = now
      setHasData(true)
    }

    const t1 = snap.t1
    const t0 = snap.t0
    const span = t1 - t0 || 1
    const traces = snap.traces
    const byId = new Map<number, { trace: Trace; ch: VisChannel }>()
    for (const tr of traces) {
      const ch = v.find((c) => c.id === tr.id)
      if (ch) byId.set(tr.id, { trace: tr, ch })
    }

    // Y ranges per axis from the envelopes, honouring scale/offset and the lock.
    const computeRange = (axis: 'A' | 'B'): [number, number] => {
      let lo = Infinity
      let hi = -Infinity
      for (const { trace, ch } of byId.values()) {
        if (ch.axis !== axis) continue
        const { min, max, n } = trace
        for (let i = 0; i < n.length; i++) {
          if (n[i] === 0 && i > 0) continue
          const a = min[i] * ch.scale + ch.offset
          const b = max[i] * ch.scale + ch.offset
          if (a < lo) lo = a
          if (b > hi) hi = b
        }
      }
      if (!Number.isFinite(lo) || !Number.isFinite(hi)) return axis === 'A' ? [0, 1] : [0, 1]
      if (hi - lo < 1e-12) {
        lo -= 1
        hi += 1
      }
      const pad = (hi - lo) * 0.08
      return [lo - pad, hi + pad]
    }
    if (!st.current.locked) {
      st.current.yA = computeRange('A')
      st.current.yB = anyB ? computeRange('B') : null
    }
    const yA = st.current.yA ?? [0, 1]
    const yB = st.current.yB ?? yA
    const yOf = (val: number, axis: 'A' | 'B') => {
      const [lo, hi] = axis === 'A' ? yA : yB
      return plot.y + plot.h - ((val - lo) / (hi - lo || 1)) * plot.h
    }
    const xOf = (b: number, buckets: number) => plot.x + (b / buckets) * plot.w

    // Axis labels
    ctx.fillStyle = colors.muted
    ctx.textAlign = 'right'
    const stepA = niceStep(yA[1] - yA[0], 6)
    for (let val = Math.ceil(yA[0] / stepA) * stepA; val <= yA[1]; val += stepA) {
      const y = yOf(val, 'A')
      if (y < plot.y + 8 || y > plot.y + plot.h - 6) continue
      ctx.fillText(formatTick(val, stepA), plot.x - 6, y)
    }
    if (anyB) {
      ctx.textAlign = 'left'
      const stepB = niceStep(yB[1] - yB[0], 6)
      for (let val = Math.ceil(yB[0] / stepB) * stepB; val <= yB[1]; val += stepB) {
        const y = yOf(val, 'B')
        if (y < plot.y + 8 || y > plot.y + plot.h - 6) continue
        ctx.fillText(formatTick(val, stepB), plot.x + plot.w + 6, y)
      }
    }
    ctx.textAlign = 'center'
    const stepT = niceStep(span, 8)
    const right = t1 - span * 0.02 // the small lead the worker adds
    const fmtTime = (s: number) =>
      stepT < 1000 ? `${Math.round(s * 1000)}ms` : `${s.toFixed(stepT < 10_000 ? 1 : 0)}s`
    for (let time = Math.ceil((right - span) / stepT) * stepT; time <= right; time += stepT) {
      const x = plot.x + ((time - (right - span)) / span) * plot.w
      if (x < plot.x + 14 || x > plot.x + plot.w - 14) continue
      ctx.fillText(fmtTime((time - right) / 1000), x, plot.y + plot.h + 12)
    }
    ctx.textAlign = 'left'

    // Traces: glow pass then crisp pass.
    const glow = settings.scope.glow && parseFloat(css('--scope-glow')) > 0
    for (const pass of glow ? [0, 1] : [1]) {
      ctx.lineWidth = pass === 0 ? 6 : 1.5
      ctx.lineJoin = 'round'
      ctx.globalAlpha = pass === 0 ? 0.16 : 1
      for (const { trace, ch } of byId.values()) {
        const { min, max, first, last, n } = trace
        const buckets = n.length
        ctx.strokeStyle = ch.color
        ctx.beginPath()
        let started = false
        for (let b = 0; b < buckets; b++) {
          if (!Number.isFinite(min[b]) || !Number.isFinite(max[b])) {
            started = false
            continue
          }
          const x = xOf(b, buckets)
          const lo = yOf(min[b] * ch.scale + ch.offset, ch.axis)
          const hi = yOf(max[b] * ch.scale + ch.offset, ch.axis)
          const f = yOf(first[b] * ch.scale + ch.offset, ch.axis)
          const l = yOf(last[b] * ch.scale + ch.offset, ch.axis)
          if (!started) {
            ctx.moveTo(x, f)
            started = true
          } else ctx.lineTo(x, f)
          ctx.lineTo(x, hi)
          ctx.lineTo(x, lo)
          ctx.lineTo(x, l)
        }
        ctx.stroke()
      }
      ctx.globalAlpha = 1
    }

    // Legend (top-left) with hit boxes for click-to-toggle.
    ctx.font = `11px ${mono}`
    let lx = plot.x + 10
    const ly = plot.y + 8
    for (const ch of v) {
      const entry = byId.get(ch.id)
      const label = `${ch.name} ${entry ? formatNumber(ch.last) : '—'}${ch.unit ? ' ' + ch.unit : ''}`
      const w = ctx.measureText(label).width + 24
      if (lx + w > plot.x + plot.w - 10 && lx > plot.x + 10) break
      ctx.fillStyle = colors.bg
      ctx.globalAlpha = 0.7
      ctx.fillRect(lx, ly, w, 18)
      ctx.globalAlpha = 1
      ctx.fillStyle = ch.color
      ctx.fillRect(lx + 6, ly + 7, 10, 3)
      ctx.fillStyle = colors.fg
      ctx.fillText(label, lx + 20, ly + 9)
      st.current.legend.push({ x: lx, y: ly, w, h: 18, id: ch.id })
      lx += w + 6
    }

    // Statistics table (top-right).
    if (stats) {
      ctx.font = `11px ${mono}`
      const rows = v.map((ch) => {
        const s = snap.channels.find((c) => c.id === ch.id)?.stats
        return s
          ? [
              ch.name,
              `${t('chan.last')} ${formatNumber(s.last)}`,
              `${t('chan.min')} ${formatNumber(s.min)}`,
              `${t('chan.max')} ${formatNumber(s.max)}`,
              `${t('chan.mean')} ${formatNumber(s.mean)}`,
              `σ ${formatNumber(s.stddev, 2)}`,
              `${formatNumber(s.rate, 1)} ${t('chan.rate')}`,
            ]
          : [ch.name, '—']
      })
      const colW = [0, 1, 2, 3, 4, 5, 6].map(
        (c) => Math.max(...rows.map((r) => ctx.measureText(r[c] ?? '').width)) + 10,
      )
      const total = colW.reduce((a, b) => a + b, 0)
      const bx = plot.x + plot.w - total - 10
      ctx.fillStyle = colors.bg
      ctx.globalAlpha = 0.75
      ctx.fillRect(bx, plot.y + 8, total, rows.length * 15 + 8)
      ctx.globalAlpha = 1
      ctx.strokeStyle = colors.border
      ctx.strokeRect(bx + 0.5, plot.y + 8.5, total - 1, rows.length * 15 + 7)
      rows.forEach((r, i) => {
        let x = bx + 5
        const y = plot.y + 8 + 11 + i * 15
        r.forEach((cell, c) => {
          ctx.fillStyle = c === 0 ? v[i].color : c % 2 === 1 ? colors.muted : colors.fg
          ctx.fillText(cell ?? '', x, y)
          x += colW[c]
        })
      })
    }

    // Crosshair with readout.
    const m = st.current.mouse
    if (
      m.inside &&
      m.x >= plot.x &&
      m.x <= plot.x + plot.w &&
      m.y >= plot.y &&
      m.y <= plot.y + plot.h
    ) {
      ctx.strokeStyle = colors.hi
      ctx.lineWidth = 1
      ctx.setLineDash([4, 3])
      ctx.beginPath()
      ctx.moveTo(Math.round(m.x) + 0.5, plot.y)
      ctx.lineTo(Math.round(m.x) + 0.5, plot.y + plot.h)
      ctx.moveTo(plot.x, Math.round(m.y) + 0.5)
      ctx.lineTo(plot.x + plot.w, Math.round(m.y) + 0.5)
      ctx.stroke()
      ctx.setLineDash([])
      const fx = (m.x - plot.x) / plot.w
      const time = t0 + fx * span
      const lines = [fmtTime((time - right) / 1000)]
      for (const { trace, ch } of byId.values()) {
        const b = clamp(Math.floor(fx * trace.n.length), 0, trace.n.length - 1)
        if (trace.n[b] || trace.min[b] === trace.min[b])
          lines.push(
            `${ch.name} ${formatNumber(trace.last[b] * ch.scale + ch.offset)}${ch.unit ? ' ' + ch.unit : ''}`,
          )
      }
      ctx.font = `11px ${mono}`
      const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 12
      const h = lines.length * 14 + 8
      const bx = m.x + 14 + w > plot.x + plot.w ? m.x - 14 - w : m.x + 14
      const by = Math.min(Math.max(plot.y + 6, m.y - h / 2), plot.y + plot.h - h - 6)
      ctx.fillStyle = colors.bg
      ctx.globalAlpha = 0.9
      ctx.fillRect(bx, by, w, h)
      ctx.globalAlpha = 1
      ctx.strokeStyle = colors.hi
      ctx.strokeRect(bx + 0.5, by + 0.5, w - 1, h - 1)
      lines.forEach((l, i) => {
        ctx.fillStyle = i === 0 ? colors.hi : colors.fg
        ctx.fillText(l, bx + 6, by + 11 + i * 14)
      })
      // Markers
      for (const { trace, ch } of byId.values()) {
        const b = clamp(Math.floor(fx * trace.n.length), 0, trace.n.length - 1)
        if (!Number.isFinite(trace.last[b])) continue
        ctx.fillStyle = ch.color
        ctx.beginPath()
        ctx.arc(
          xOf(b, trace.n.length),
          yOf(trace.last[b] * ch.scale + ch.offset, ch.axis),
          3,
          0,
          Math.PI * 2,
        )
        ctx.fill()
      }
    }

    if (pausedRef.current) {
      ctx.font = `600 11px ${sans}`
      ctx.fillStyle = colors.hi
      ctx.textAlign = 'center'
      const label = t('scope.paused').toUpperCase()
      const w = ctx.measureText(label).width + 16
      ctx.fillStyle = colors.bg
      ctx.globalAlpha = 0.8
      ctx.fillRect(plot.x + plot.w / 2 - w / 2, plot.y + 8, w, 18)
      ctx.globalAlpha = 1
      ctx.fillStyle = colors.hi
      ctx.fillText(label, plot.x + plot.w / 2, plot.y + 17)
      ctx.textAlign = 'left'
    }
  }

  useEffect(() => {
    if (!active) return
    const loop = () => {
      const version = session.live.version
      if (dirty.current || version !== lastVersion.current) {
        dirty.current = false
        lastVersion.current = version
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
    // draw reads everything through refs; the effect only needs to restart with `active`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, t, stats, settings.scope.glow, visible])

  // ---- Interaction ----
  const togglePause = () => {
    const s = st.current
    const snap = session.live.snapshot
    const next = !paused
    if (next && snap) {
      const span = (snap.t1 - snap.t0) / (1 + 0.02)
      s.fixed = { t0: snap.t0, t1: snap.t0 + span }
    } else {
      s.fixed = null
      s.zoom = 1
      s.panMs = 0
    }
    setPaused(next)
    dirty.current = true
  }

  const onWheel = (e: React.WheelEvent) => {
    const s = st.current
    const snap = session.live.snapshot
    if (!snap) return
    e.preventDefault()
    const plot = s.plot
    const fx = clamp(
      (e.clientX - canvasRef.current!.getBoundingClientRect().left - plot.x) / plot.w,
      0,
      1,
    )
    const factor = Math.exp(e.deltaY * 0.0015)
    if (paused && s.fixed) {
      const span = s.fixed.t1 - s.fixed.t0
      const time = s.fixed.t0 + fx * span
      const newSpan = clamp(span * factor, 50, 600_000)
      s.fixed = { t0: time - fx * newSpan, t1: time - fx * newSpan + newSpan }
    } else {
      const curSpan = spanMs / s.zoom
      const time = snap.t1 - (1 - fx) * curSpan
      const newSpan = clamp(curSpan * factor, 50, 600_000)
      s.zoom = spanMs / newSpan
      s.panMs = clamp(snap.t1 - (time + (1 - fx) * newSpan), 0, 3_600_000)
    }
    session.setView(viewNow())
    dirty.current = true
  }

  const viewNow = (): ViewMode => {
    const s = st.current
    const ids = visRef.current.map((v) => v.id)
    const buckets = Math.max(100, Math.floor(s.plot.w || 1000))
    if (pausedRef.current && s.fixed)
      return { mode: 'fixed', t0: s.fixed.t0, t1: s.fixed.t1, buckets, visible: ids }
    return { mode: 'rolling', spanMs: spanMs / s.zoom, offsetMs: s.panMs, buckets, visible: ids }
  }

  const onPointerDown = (e: React.PointerEvent) => {
    const s = st.current
    if (!paused && e.pointerType === 'mouse' && e.button !== 0) return
    s.mouse.down = true
    s.mouse.moved = false
    s.mouse.startX = e.clientX
    s.mouse.startPan = paused ? 0 : s.panMs
    if (paused && s.fixed) s.mouse.startPan = 0
    canvasRef.current?.setPointerCapture(e.pointerId)
  }

  const onPointerMove = (e: React.PointerEvent) => {
    const s = st.current
    const rect = canvasRef.current!.getBoundingClientRect()
    s.mouse.x = e.clientX - rect.left
    s.mouse.y = e.clientY - rect.top
    s.mouse.inside = true
    if (s.mouse.down) {
      const dx = e.clientX - s.mouse.startX
      if (Math.abs(dx) > 3) s.mouse.moved = true
      const msPerPx =
        (session.live.snapshot ? session.live.snapshot.t1 - session.live.snapshot.t0 : spanMs) /
        s.plot.w
      if (paused && s.fixed) {
        s.fixed = { t0: s.fixed.t0 - dx * msPerPx, t1: s.fixed.t1 - dx * msPerPx }
      } else {
        s.panMs = clamp(s.mouse.startPan + dx * msPerPx, 0, 3_600_000)
      }
      session.setView(viewNow())
    }
    dirty.current = true
  }

  const onPointerUp = (e: React.PointerEvent) => {
    const s = st.current
    s.mouse.down = false
    if (!s.mouse.moved) {
      const hit = s.legend.find(
        (b) =>
          s.mouse.x >= b.x && s.mouse.x <= b.x + b.w && s.mouse.y >= b.y && s.mouse.y <= b.y + b.h,
      )
      if (hit) {
        const ch = visRef.current.find((c) => c.id === hit.id)
        if (ch) {
          const name = channels.find((c) => c.id === hit.id)?.name
          if (name)
            updateSettings({
              channelPrefs: {
                ...settings.channelPrefs,
                [name]: { ...settings.channelPrefs[name], visible: false },
              },
            })
        }
      }
    }
    canvasRef.current?.releasePointerCapture(e.pointerId)
  }

  const autoscale = () => {
    st.current.locked = false
    st.current.yA = null
    st.current.yB = null
    setLockedUi(false)
    dirty.current = true
  }

  return (
    <div className="view view--scope">
      <div className="toolbar">
        <button
          className={`sb-btn sb-btn--sm${paused ? ' is-active' : ''}`}
          onClick={togglePause}
          title="Space"
        >
          <Icon name={paused ? 'play' : 'pause'} size={14} />{' '}
          {paused ? t('scope.resume') : t('scope.pause')}
        </button>
        <label className="sb-row toolbar__item">
          <span className="label-caps">{t('scope.window')}</span>
          <select
            className="sb-select sb-select--sm"
            value={WINDOWS.some((w) => w.ms === spanMs) ? spanMs : 'custom'}
            onChange={(e) => {
              const ms = Number(e.target.value)
              if (ms) updateSettings({ scope: { ...settings.scope, spanMs: ms } })
            }}
          >
            {WINDOWS.map((w) => (
              <option key={w.ms} value={w.ms}>
                {w.label}
              </option>
            ))}
            {!WINDOWS.some((w) => w.ms === spanMs) && <option value="custom">—</option>}
          </select>
        </label>
        <button
          className={`sb-btn sb-btn--sm${lockedUi ? ' is-active' : ''}`}
          onClick={() => {
            st.current.locked = !st.current.locked
            setLockedUi(st.current.locked)
          }}
          title={lockedUi ? t('scope.unlockY') : t('scope.lockY')}
        >
          <Icon name="fit" size={14} /> {lockedUi ? t('scope.unlockY') : t('scope.lockY')}
        </button>
        <button className="sb-btn sb-btn--sm" onClick={autoscale} disabled={!lockedUi}>
          {t('scope.autoscale')}
        </button>
        <button
          className={`sb-btn sb-btn--icon sb-btn--sm${stats ? ' is-active' : ''}`}
          onClick={() => {
            setStats((s) => !s)
            updateSettings({ scope: { ...settings.scope, stats: !stats } })
          }}
          title={t('scope.stats')}
          aria-label={t('scope.stats')}
          aria-pressed={stats}
        >
          <Icon name="bar" size={14} />
        </button>
        <button
          className="sb-btn sb-btn--icon sb-btn--sm"
          onClick={() => canvasRef.current && exportPng(canvasRef.current)}
          title={t('scope.png')}
          aria-label={t('scope.png')}
        >
          <Icon name="image" size={14} />
        </button>
        <span className="sb-grow" />
        <span className="label-caps toolbar__hint">{t('scope.hint')}</span>
      </div>
      <div className="view__canvas-wrap" ref={wrapRef}>
        <canvas
          ref={canvasRef}
          className={`view__canvas view__canvas--scope${hasData ? '' : ' is-empty'}`}
          tabIndex={0}
          onWheel={onWheel}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerLeave={() => {
            st.current.mouse.inside = false
            dirty.current = true
          }}
          onDoubleClick={() => {
            const s = st.current
            s.zoom = 1
            s.panMs = 0
            s.fixed = null
            s.locked = false
            setLockedUi(false)
            setPaused(false)
            session.setView(viewNow())
            dirty.current = true
          }}
          onKeyDown={(e) => {
            if (e.key === ' ') {
              e.preventDefault()
              togglePause()
            }
          }}
        />
      </div>
    </div>
  )
}
