import type { Snapshot } from '../core/types'
import type { PipelineOptions } from '../core/Pipeline'
import type { FromWorker, ToWorker, ViewMode } from './pipeline.worker'

/** Main-thread handle to the ingest worker. */
export class PipelineClient {
  private readonly worker: Worker
  private readonly pending = new Map<number, (value: unknown) => void>()
  private reqId = 0
  onSnapshot: ((snap: Snapshot) => void) | null = null

  constructor() {
    this.worker = new Worker(new URL('./pipeline.worker.ts', import.meta.url), { type: 'module' })
    this.worker.onmessage = (e: MessageEvent<FromWorker>) => {
      const m = e.data
      if (m.type === 'snapshot') this.onSnapshot?.(m.snap)
      else {
        const resolve = this.pending.get(m.reqId)
        if (resolve) {
          this.pending.delete(m.reqId)
          resolve(m.type === 'raw' ? new Uint8Array(m.bytes) : m.text)
        }
      }
    }
    this.worker.onerror = (e) => console.error('[StopBits] worker error', e.message)
  }

  /** Hand RX bytes to the worker. The buffer is transferred, so `bytes` must not be reused. */
  pushRx(bytes: Uint8Array, t: number): void {
    const copy =
      bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes : bytes.slice()
    const buffer = copy.buffer as ArrayBuffer
    this.worker.postMessage({ type: 'rx', t, bytes: buffer } satisfies ToWorker, [buffer])
  }

  pushTx(bytes: Uint8Array, t: number): void {
    this.worker.postMessage({ type: 'tx', t, bytes } satisfies ToWorker)
  }

  sys(text: string, t: number): void {
    this.worker.postMessage({ type: 'sys', t, text } satisfies ToWorker)
  }

  configure(opts: Partial<PipelineOptions>): void {
    this.worker.postMessage({ type: 'configure', opts } satisfies ToWorker)
  }

  setView(view: ViewMode): void {
    this.worker.postMessage({ type: 'view', view } satisfies ToWorker)
  }

  clear(): void {
    this.worker.postMessage({ type: 'clear' } satisfies ToWorker)
  }

  redetect(): void {
    this.worker.postMessage({ type: 'redetect' } satisfies ToWorker)
  }

  getRaw(): Promise<Uint8Array> {
    return this.request('raw') as Promise<Uint8Array>
  }

  getCsv(): Promise<string> {
    return this.request('csv') as Promise<string>
  }

  private request(kind: 'raw' | 'csv'): Promise<unknown> {
    const reqId = ++this.reqId
    return new Promise((resolve) => {
      this.pending.set(reqId, resolve)
      this.worker.postMessage({ type: kind, reqId } satisfies ToWorker)
    })
  }

  dispose(): void {
    this.worker.terminate()
    this.pending.clear()
  }
}
