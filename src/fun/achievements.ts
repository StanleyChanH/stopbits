/*
 * Achievements: light, optional, persisted. Checked at most a few times a second from the
 * snapshot path; each definition is a pure predicate over counters so they are easy to test.
 */
import type { I18nKey } from '../i18n/en'
import type { Snapshot } from '../core/types'

export interface AchievementDef {
  id: string
  name: I18nKey
  desc: I18nKey
}

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'firstByte', name: 'ach.firstByte.name', desc: 'ach.firstByte.desc' },
  { id: 'megabyte', name: 'ach.megabyte.name', desc: 'ach.megabyte.desc' },
  { id: 'gigabyte', name: 'ach.gigabyte.name', desc: 'ach.gigabyte.desc' },
  { id: 'speed', name: 'ach.speed.name', desc: 'ach.speed.desc' },
  { id: 'marathon', name: 'ach.marathon.name', desc: 'ach.marathon.desc' },
  { id: 'nightOwl', name: 'ach.nightOwl.name', desc: 'ach.nightOwl.desc' },
  { id: 'polyglot', name: 'ach.polyglot.name', desc: 'ach.polyglot.desc' },
  { id: 'hexWizard', name: 'ach.hexWizard.name', desc: 'ach.hexWizard.desc' },
  { id: 'simulator', name: 'ach.simulator.name', desc: 'ach.simulator.desc' },
  { id: 'bespoke', name: 'ach.bespoke.name', desc: 'ach.bespoke.desc' },
]

const KEY = 'stopbits.achievements.v1'
const MiB = 1024 * 1024

export class AchievementTracker {
  readonly unlocked = new Set<string>()
  private protocolsSeen = new Set<string>()
  private hexSends = 0
  private fastSince: number | null = null
  private connectedAt: number | null = null
  private customFrames = 0
  private enabled = true

  constructor(private readonly onUnlock: (id: string) => void) {
    try {
      const raw = localStorage.getItem(KEY)
      if (raw) for (const id of JSON.parse(raw) as string[]) this.unlocked.add(id)
    } catch {
      /* ignore */
    }
  }

  setEnabled(on: boolean): void {
    this.enabled = on
  }

  onConnect(isDemo: boolean): void {
    this.connectedAt = Date.now()
    this.fastSince = null
    this.customFrames = 0
    if (isDemo) this.unlock('simulator')
  }

  onDisconnect(): void {
    this.connectedAt = null
    this.fastSince = null
  }

  onSend(hex: boolean): void {
    if (!hex) return
    this.hexSends++
    if (this.hexSends >= 10) this.unlock('hexWizard')
  }

  onSnapshot(snap: Snapshot, rxBytesPerSec: number, now = Date.now()): void {
    if (!this.enabled) return
    const c = snap.counters
    if (c.rxBytes > 0) this.unlock('firstByte')
    if (c.rxBytes >= MiB) this.unlock('megabyte')
    if (c.rxBytes >= 1024 * MiB) this.unlock('gigabyte')

    if (snap.detection.locked) {
      this.protocolsSeen.add(snap.detection.locked)
      if (this.protocolsSeen.size >= 3) this.unlock('polyglot')
      if (snap.detection.locked === 'custom') {
        this.customFrames = c.frames
        if (this.customFrames >= 1000) this.unlock('bespoke')
      }
    }

    if (rxBytesPerSec >= MiB) {
      if (this.fastSince === null) this.fastSince = now
      else if (now - this.fastSince >= 5000) this.unlock('speed')
    } else this.fastSince = null

    if (this.connectedAt !== null) {
      if (now - this.connectedAt >= 3_600_000) this.unlock('marathon')
      const h = new Date(now).getHours()
      if (h >= 2 && h < 4 && c.rxBytes > 0) this.unlock('nightOwl')
    }
  }

  private unlock(id: string): void {
    if (this.unlocked.has(id)) return
    this.unlocked.add(id)
    try {
      localStorage.setItem(KEY, JSON.stringify([...this.unlocked]))
    } catch {
      /* ignore */
    }
    if (this.enabled) this.onUnlock(id)
  }
}
