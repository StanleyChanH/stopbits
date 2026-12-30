/** File downloads: raw capture, CSV, PNG, presets. */
import type { Session } from './session'
import type { Preset } from './settings'

export function downloadBlob(name: string, blob: Blob): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

const stamp = () => {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

export async function exportRaw(session: Session): Promise<void> {
  const bytes = await session.pipeline.getRaw()
  downloadBlob(
    `stopbits-${stamp()}.bin`,
    new Blob([bytes as BlobPart], { type: 'application/octet-stream' }),
  )
}

export async function exportCsv(session: Session): Promise<void> {
  const text = await session.pipeline.getCsv()
  downloadBlob(`stopbits-${stamp()}.csv`, new Blob([text], { type: 'text/csv;charset=utf-8' }))
}

export function exportPng(canvas: HTMLCanvasElement): void {
  canvas.toBlob((blob) => {
    if (blob) downloadBlob(`stopbits-scope-${stamp()}.png`, blob)
  }, 'image/png')
}

/** The on-disk shape is read back by `parsePresetFile`; keep the two in step. */
export function exportPresets(presets: Preset[]): void {
  const json = JSON.stringify({ app: 'stopbits', kind: 'presets', version: 1, presets }, null, 2)
  downloadBlob(`stopbits-presets-${stamp()}.json`, new Blob([json], { type: 'application/json' }))
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}
