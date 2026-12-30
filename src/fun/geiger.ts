/*
 * "Data Geiger": a soft tick per burst of frames, rate-limited to 30 ticks/s. Off by default.
 * Built on WebAudio; the AudioContext is created lazily from the click that enables it.
 */
export class Geiger {
  enabled = false
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private lastTick = 0

  async setEnabled(on: boolean): Promise<void> {
    this.enabled = on
    if (!on) return
    try {
      this.ctx ??= new AudioContext()
      this.master ??= (() => {
        const g = this.ctx!.createGain()
        g.gain.value = 0.1
        g.connect(this.ctx!.destination)
        return g
      })()
      if (this.ctx.state === 'suspended') await this.ctx.resume()
    } catch {
      this.enabled = false
    }
  }

  /** Call once per snapshot with how many frames arrived in it. */
  feed(frames: number): void {
    if (!this.enabled || frames <= 0 || !this.ctx || !this.master) return
    const now = performance.now()
    if (now - this.lastTick < 33) return
    this.lastTick = now
    const t0 = this.ctx.currentTime
    const osc = this.ctx.createOscillator()
    const g = this.ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.value = 1500 + Math.random() * 700
    g.gain.setValueAtTime(0.0001, t0)
    g.gain.exponentialRampToValueAtTime(1, t0 + 0.002)
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.035)
    osc.connect(g)
    g.connect(this.master)
    osc.start(t0)
    osc.stop(t0 + 0.05)
  }
}
