import { describe, expect, it } from 'vitest'
import { computeFeedforward } from '../feedforward'
import { sampleAlignedLog } from '../log/sampleLog'
import { DEFAULT_MECHANISM } from '../../schema/parameterSet'
import { randomHiddenPlant } from '../challenge'
import { calibrate, fitPlantFromLog } from './calibrate'

const m = DEFAULT_MECHANISM
const ff = computeFeedforward(m)
const gains = { kS: 0.15, kG: ff.kG, kV: ff.kV, kA: ff.kA, kP: 50, kI: 0, kD: 0 }
// 加速度調低，50 Hz 日誌才抓得到夠多的加速段
const mm = { cruiseVelocity: ff.cruiseVelocity * 0.8, acceleration: ff.acceleration * 0.4 }

describe('模型校正（步驟 9）', () => {
  it('從日誌擬合出真實機構：重 20%、慣性 30%、kV 多 10%、摩擦 0.25 V', () => {
    const log = sampleAlignedLog({ mechanism: m, ff, gains, motionMagic: mm, plant: { realistic: true, kGScale: 1.2, kAScale: 1.3, kVScale: 1.1, frictionKs: 0.25 } })
    const c = calibrate(log, m, ff)!
    expect(c).not.toBeNull()
    expect(c.kGScale).toBeCloseTo(1.2, 1)
    expect(c.kVScale).toBeCloseTo(1.1, 1)
    expect(c.kAScale).toBeGreaterThan(1.1)
    expect(c.kAScale).toBeLessThan(1.5)
    expect(c.friction).toBeGreaterThan(0.18)
    expect(c.friction).toBeLessThan(0.32)
    // 校正後重播比理論模型準很多，而且在門檻內
    expect(c.calibrated.rms).toBeLessThan(c.theory.rms / 3)
    expect(c.ok).toBe(true)
    expect(c.problems).toEqual([])
  })

  it('機構跟理論一樣時，倍率接近 1', () => {
    const log = sampleAlignedLog({ mechanism: m, ff, gains, motionMagic: mm, plant: { realistic: true, frictionKs: 0.15 } })
    const c = calibrate(log, m, ff)!
    expect(c.kGScale).toBeCloseTo(1, 1)
    expect(c.kVScale).toBeCloseTo(1, 1)
    expect(c.ok).toBe(true)
  })

  it('隨機機構：重力、kV、慣性、摩擦都校得準（加速段 0.2 s 的日誌）', () => {
    const light = { ...m, rig: 'continuous' as const, stages: [{ mass: 9, speedRatio: 1 }], payloadMass: 2, gearRatio: 9, travel: 1.0 }
    for (const mech of [m, light])
      for (let s = 0; s < 15; s++) {
        const h = randomHiddenPlant(1 + s * 7919, 'hard')
        const fr = (h.frictionUp + h.frictionDown) / 2
        const f = computeFeedforward(mech)
        const v = f.cruiseVelocity * 0.6
        const log = sampleAlignedLog({ mechanism: mech, ff: f, gains: { kS: fr, kG: f.kG, kV: f.kV, kA: f.kA, kP: 50, kI: 0, kD: 0 }, motionMagic: { cruiseVelocity: v, acceleration: Math.min(f.acceleration * 0.4, v / 0.2) }, plant: { realistic: true, kGScale: h.kGScale, kVScale: h.kVScale, kAScale: h.kAScale, frictionKs: fr }, seed: 1 + s })
        const c = calibrate(log, mech, f)!
        expect(c.ok).toBe(true)
        expect(Math.abs(c.kVScale / h.kVScale - 1)).toBeLessThan(0.02)
        expect(Math.abs(c.kGScale - h.kGScale) * f.kG).toBeLessThan(0.03)
        expect(Math.abs(c.friction - fr)).toBeLessThan(0.05)
        // 慣性很小的那台，kA 差一半也只有 0.1 V，看的是加速時差幾伏特
        expect(Math.abs(c.kAScale - h.kAScale) * f.kA * (v / 0.2)).toBeLessThan(0.12)
      }
  })

  it('沒有移動的日誌：擬合不出來', () => {
    const log = sampleAlignedLog({ mechanism: m, ff, gains, motionMagic: mm, moves: [], duration: 3 })
    expect(fitPlantFromLog(log)).toBeNull()
  })
})
