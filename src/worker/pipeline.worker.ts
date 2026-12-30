/*
 * Ingest worker. Owns the Pipeline; receives raw bytes (transferred, zero-copy) from the main
 * thread and pushes decimated snapshots back at most every EMIT_MS, and only when new data
 * arrived. The timer stops when the stream stops, so an idle connection costs nothing.
 *
 * All data timestamps come from the main thread's performance.now() (stamped on every
 * message), so the UI and the engine share one clock.
 */
import { Pipeline, type PipelineOptions } from '../core/Pipeline'
import type { Snapshot } from '../core/types'

export type ViewMode =
  | {
      mode: 'rolling'
      spanMs: number
      offsetMs?: number
      buckets: number
      visible: number[] | null
    }
  | { mode: 'fixed'; t0: number; t1: number; buckets: number; visible: number[] | null }

export type ToWorker =
  | { type: 'rx'; t: number; bytes: ArrayBuffer }
  | { type: 'tx'; t: number; bytes: Uint8Array }
  | { type: 'sys'; t: number; text: string }
  | { type: 'configure'; opts: Partial<PipelineOptions> }
  | { type: 'view'; view: ViewMode }
  | { type: 'clear' }
  | { type: 'redetect' }
  | { type: 'raw'; reqId: number }
  | { type: 'csv'; reqId: number }

export type FromWorker =
  | { type: 'snapshot'; snap: Snapshot }
  | { type: 'raw'; reqId: number; bytes: ArrayBuffer }
  | { type: 'csv'; reqId: number; text: string }

export const EMIT_MS = 33

const ctx = self as unknown as {
  postMessage(msg: FromWorker, transfer?: Transferable[]): void
  onmessage: ((e: MessageEvent<ToWorker>) => void) | null
}

const pipeline = new Pipeline()
let view: ViewMode = { mode: 'rolling', spanMs: 5000, buckets: 1000, visible: null }
let dirty = false
let timer: ReturnType<typeof setTimeout> | null = null

ctx.onmessage = (e) => {
  const m = e.data
  switch (m.type) {
    case 'rx':
      pipeline.ingestRx(new Uint8Array(m.bytes), m.t)
      dirty = true
      break
    case 'tx':
      pipeline.ingestTx(m.bytes, m.t)
      dirty = true
      break
    case 'sys':
      pipeline.ingestSys(m.text, m.t)
      dirty = true
      break
    case 'configure':
      pipeline.configure(m.opts)
      dirty = true
      break
    case 'view':
      view = m.view
      dirty = true
      break
    case 'clear':
      pipeline.clear()
      dirty = true
      break
    case 'redetect':
      pipeline.redetect()
      dirty = true
      break
    case 'raw': {
      const bytes = pipeline.drainRaw()
      const buffer = bytes.buffer as ArrayBuffer
      ctx.postMessage({ type: 'raw', reqId: m.reqId, bytes: buffer }, [buffer])
      break
    }
    case 'csv':
      ctx.postMessage({ type: 'csv', reqId: m.reqId, text: pipeline.exportCsv() })
      break
  }
  if (dirty) schedule()
}

function schedule(): void {
  if (timer) return
  timer = setTimeout(flush, EMIT_MS)
}

function flush(): void {
  timer = null
  if (!dirty) return
  dirty = false
  if (view.mode === 'rolling') {
    // Right edge sits `offsetMs` behind the newest sample (pan without pausing).
    const now = pipeline.lastTime - (view.offsetMs ?? 0)
    const lead = view.spanMs * 0.02
    pipeline.setView(now - view.spanMs + lead, now + lead, view.buckets, view.visible)
  } else {
    pipeline.setView(view.t0, view.t1, view.buckets, view.visible)
  }
  const snap = pipeline.snapshot()
  ctx.postMessage({ type: 'snapshot', snap })
}
