/** Display formatting shared by the status bar, scope and dashboard. */

export function formatBytes(n: number): string {
  if (!Number.isFinite(n)) return '—'
  if (n < 1024) return `${Math.round(n)} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 2 : 1)} kB`
  if (n < 1024 * 1024 * 1024)
    return `${(n / (1024 * 1024)).toFixed(n < 10 * 1024 * 1024 ? 2 : 1)} MB`
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

export function formatRate(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '0 B/s'
  if (bytesPerSec < 1024) return `${bytesPerSec.toFixed(0)} B/s`
  if (bytesPerSec < 1024 * 1024)
    return `${(bytesPerSec / 1024).toFixed(bytesPerSec < 10 * 1024 ? 2 : 1)} kB/s`
  return `${(bytesPerSec / (1024 * 1024)).toFixed(2)} MB/s`
}

export function formatInt(n: number): string {
  return Math.round(n).toLocaleString('en-US')
}

/** Fixed decimals chosen by magnitude, never "-0.00". */
export function formatNumber(v: number, maxDigits = 3): string {
  if (!Number.isFinite(v)) return v > 0 ? '∞' : v < 0 ? '-∞' : 'NaN'
  const a = Math.abs(v)
  let s: string
  if (a === 0) s = (0).toFixed(Math.min(maxDigits, 1))
  else if (a >= 1e6 || a < 1e-4) s = v.toExponential(2)
  else if (a >= 1000) s = v.toFixed(Math.max(0, Math.min(1, maxDigits)))
  else if (a >= 10) s = v.toFixed(Math.max(0, Math.min(2, maxDigits)))
  else s = v.toFixed(maxDigits)
  if (s.startsWith('-') && parseFloat(s) === 0) s = s.slice(1)
  return s
}

/** A tick label for an axis: shortest representation that still distinguishes neighbours. */
export function formatTick(v: number, step: number): string {
  if (!Number.isFinite(v)) return ''
  const digits = Math.max(0, Math.min(6, Math.ceil(-Math.log10(step || 1))))
  const a = Math.abs(v)
  if (a !== 0 && (a >= 1e5 || a < 1e-3)) return v.toExponential(1)
  const s = v.toFixed(digits)
  return s.startsWith('-') && parseFloat(s) === 0 ? s.slice(1) : s
}

// Mapping between the performance.now() clock (data timestamps) and wall-clock time.
const origin = { perf: performance.now(), date: Date.now() }
export const perfToDate = (t: number) => new Date(origin.date + (t - origin.perf))

export function formatClock(t: number): string {
  const d = perfToDate(t)
  const p = (n: number, w = 2) => String(n).padStart(w, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`
}

export function formatElapsed(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) ms = 0
  const h = Math.floor(ms / 3_600_000)
  const m = Math.floor((ms % 3_600_000) / 60_000)
  const s = Math.floor((ms % 60_000) / 1000)
  const mil = Math.floor(ms % 1000)
  const p = (n: number, w = 2) => String(n).padStart(w, '0')
  return (h ? `${p(h)}:` : '') + `${p(m)}:${p(s)}.${p(mil, 3)}`
}

export function formatDelta(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) ms = 0
  return ms < 1000
    ? `+${ms.toFixed(1)}ms`
    : ms < 60_000
      ? `+${(ms / 1000).toFixed(2)}s`
      : `+${formatElapsed(ms)}`
}

/** Nice step for an axis covering `range` with about `target` ticks: 1, 2, 2.5 or 5 × 10^n. */
export function niceStep(range: number, target: number): number {
  if (!Number.isFinite(range) || range <= 0) return 1
  const raw = range / Math.max(1, target)
  const mag = Math.pow(10, Math.floor(Math.log10(raw)))
  const norm = raw / mag
  const step = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10
  return step * mag
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

export function padNum(n: number, w: number): string {
  return String(n).padStart(w, '0')
}
