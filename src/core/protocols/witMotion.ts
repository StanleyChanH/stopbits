import type { BinaryProtocol, ParseSink } from './types'
import { sum8 } from '../checksum'
import { ByteWindow, fmt } from './util'

/**
 * WitMotion JY61 / JY901 / WT901 inertial modules (and the many MPU6050 boards that emulate
 * them over UART). 11-byte packets, 8N1:
 *
 *   0x55 | TYPE | 8 data bytes (little-endian int16 ×4, or float32 ×4 for quaternions) | SUM8
 *
 * SUM8 is the low byte of the sum of the first 10 bytes. TYPE selects the payload:
 *   0x50 time, 0x51 acceleration (±16 g), 0x52 angular velocity (±2000 °/s),
 *   0x53 angle (±180°), 0x54 magnetometer (raw), 0x59 quaternion (float32 ×4).
 */
export class WitMotionProtocol implements BinaryProtocol {
  readonly id = 'witmotion'
  readonly kind = 'binary' as const
  ok = 0
  bad = 0

  private readonly w = new ByteWindow(256)

  feedBytes(bytes: Uint8Array, sink: ParseSink): void {
    this.w.feed(bytes, () => this.drain(sink))
  }

  private drain(sink: ParseSink): void {
    for (;;) {
      const h = this.w.find([0x55])
      if (h < 0) {
        this.w.clear()
        return
      }
      if (h > 0) {
        // Bytes before a packet header are noise; skipping them is not an error.
        this.w.drop(h)
      }
      if (this.w.length < 11) return
      if (sum8(this.w.bytes(0, 10)) !== this.w.u8(10)) {
        this.bad++
        this.w.drop(1)
        continue
      }
      this.decode(this.w.u8(1), sink)
      this.ok++
      this.w.drop(11)
    }
  }

  reset(): void {
    this.w.clear()
  }

  private decode(type: number, sink: ParseSink): void {
    const w = this.w
    const i16 = (i: number) => w.i16le(i)
    switch (type) {
      case 0x51: {
        const x = (i16(2) / 32768) * 16
        const y = (i16(4) / 32768) * 16
        const z = (i16(6) / 32768) * 16
        sink.samples(['acc.x', 'acc.y', 'acc.z'], [x, y, z], ['g', 'g', 'g'])
        sink.frame(`ACC x:${fmt(x, 2)} y:${fmt(y, 2)} z:${fmt(z, 2)} g`)
        return
      }
      case 0x52: {
        const x = (i16(2) / 32768) * 2000
        const y = (i16(4) / 32768) * 2000
        const z = (i16(6) / 32768) * 2000
        sink.samples(['gyro.x', 'gyro.y', 'gyro.z'], [x, y, z], ['°/s', '°/s', '°/s'])
        sink.frame(`GYRO x:${fmt(x, 1)} y:${fmt(y, 1)} z:${fmt(z, 1)} °/s`)
        return
      }
      case 0x53: {
        const roll = (i16(2) / 32768) * 180
        const pitch = (i16(4) / 32768) * 180
        const yaw = (i16(6) / 32768) * 180
        sink.samples(['roll', 'pitch', 'yaw'], [roll, pitch, yaw], ['°', '°', '°'])
        sink.frame(`ANGLE roll:${fmt(roll, 2)} pitch:${fmt(pitch, 2)} yaw:${fmt(yaw, 2)} °`)
        return
      }
      case 0x54: {
        const x = i16(2)
        const y = i16(4)
        const z = i16(6)
        sink.samples(['mag.x', 'mag.y', 'mag.z'], [x, y, z])
        sink.frame(`MAG x:${x} y:${y} z:${z}`)
        return
      }
      case 0x59: {
        const q = [w.f32le(2), w.f32le(4), w.f32le(6), w.f32le(8)]
        sink.samples(['quat.w', 'quat.x', 'quat.y', 'quat.z'], q)
        sink.frame(`QUAT w:${fmt(q[0], 3)} x:${fmt(q[1], 3)} y:${fmt(q[2], 3)} z:${fmt(q[3], 3)}`)
        return
      }
      case 0x50: {
        const yy = w.u8(2)
        const mm = w.u8(3)
        const dd = w.u8(4)
        const hh = w.u8(5)
        const mi = w.u8(6)
        const ss = w.u8(7)
        const ms = w.u16le(8)
        const p = (n: number) => String(n).padStart(2, '0')
        sink.frame(
          `TIME 20${p(yy)}-${p(mm)}-${p(dd)} ${p(hh)}:${p(mi)}:${p(ss)}.${String(ms).padStart(3, '0')}`,
        )
        return
      }
      default:
        sink.frame(`WIT type:0x${type.toString(16).toUpperCase()}`)
      // Unknown but checksum-valid packet: counted as ok, nothing decoded.
    }
  }
}
