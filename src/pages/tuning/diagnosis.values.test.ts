import { describe, expect, it } from 'vitest'
import { runDataChecks } from '../../core/analysis/checks'
import { diagnose, estimateRobotGains, oscillationBehindRefusal } from '../../core/analysis/diagnose'
import { computeArmFeedforward } from '../../core/arm/feedforward'
import { armSampleAlignedLog } from '../../core/arm/sampleLog'
import type { Slot0Gains } from '../../core/controller/slot0'
import { computeFeedforward } from '../../core/feedforward'
import { sampleAlignedLog } from '../../core/log/sampleLog'
import { DEFAULT_ARM } from '../../schema/armParameterSet'
import { DEFAULT_MECHANISM } from '../../schema/parameterSet'

/**
 * 2F 建議的「數值」對不對：不只問題要找對，照著改完要真的接近機構的值。
 * 6 種機構 × 閉迴路在 TalonFX（1 kHz）或 roboRIO（50 Hz）；合成資料，不是實機。
 */
const ELEVATORS = [
  DEFAULT_MECHANISM,
  { ...DEFAULT_MECHANISM, rig: 'continuous' as const, stages: [{ mass: 9, speedRatio: 1 }], payloadMass: 2, gearRatio: 9, travel: 1.0 },
  { ...DEFAULT_MECHANISM, stages: [{ mass: 5, speedRatio: 1 }, { mass: 3.5, speedRatio: 2 }, { mass: 2.5, speedRatio: 3 }], gearRatio: 12, drumRadius: 0.022, travel: 0.9 },
]
const ARMS = [
  DEFAULT_ARM,
  { ...DEFAULT_ARM, motorCount: 2, gearRatio: 80, armMass: 6, armLength: 0.8, cgDistance: 0.4, payloadMass: 2, payloadDistance: 0.8 },
  { ...DEFAULT_ARM, gearRatio: 100, armMass: 3, armLength: 0.5, cgDistance: 0.22, payloadMass: 0.5, payloadDistance: 0.5 },
]
type Ff = { kG: number; kV: number; kA: number; maxVelocity: number; maxAccelUp: number }
type Run = (g: Slot0Gains, controlPeriod: number, motionMagic: { cruiseVelocity: number; acceleration: number }) => ReturnType<typeof sampleAlignedLog>
const CASES: { name: string; kind: 'elevator' | 'arm'; limit: number; ff: Ff; run: Run }[] = [
  ...ELEVATORS.map((m, i) => {
    const ff = computeFeedforward(m)
    return { name: `電梯 ${i + 1}`, kind: 'elevator' as const, limit: m.statorCurrentLimit, ff, run: ((gains, controlPeriod, motionMagic) => sampleAlignedLog({ mechanism: m, ff, gains, controlPeriod, motionMagic })) as Run }
  }),
  ...ARMS.map((arm, i) => {
    const ff = computeArmFeedforward(arm)
    return { name: `手臂 ${i + 1}`, kind: 'arm' as const, limit: arm.statorCurrentLimit, ff, run: ((gains, controlPeriod, motionMagic) => armSampleAlignedLog({ arm, ff, gains, controlPeriod, motionMagic })) as Run }
  }),
]

for (const c of CASES)
  for (const T of [0.001, 0.02])
    describe(`${c.name}・${T === 0.02 ? 'roboRIO 50 Hz' : 'TalonFX 1 kHz'}`, () => {
      const { ff, kind } = c
      // 50 Hz 下大約從 k0 的 2.4 倍以上開始抖
      const k0 = (ff.kA + ff.kV * 0.02) / 0.02 ** 2
      const cruiseVelocity = ff.maxVelocity * (kind === 'arm' ? 0.3 : 0.6)
      const mm = { cruiseVelocity, acceleration: Math.min(ff.maxAccelUp * 0.4, cruiseVelocity / 0.15) }
      const truth: Slot0Gains = { kS: 0.15, kG: ff.kG, kV: ff.kV, kA: ff.kA, kP: T === 0.02 ? 0.4 * k0 : kind === 'arm' ? 17 : 50, kI: 0, kD: 0 }
      // 跟畫面一樣：參數從日誌推，kP 推不準才用參數組裡的（故意給一個不同的）
      const go = (change: Partial<Slot0Gains>) => {
        const log = c.run({ ...truth, ...change }, T, mm)
        const est = estimateRobotGains(log, { ...truth, kP: 50 }, undefined, kind)!.gains
        const report = runDataChecks(log, { statorCurrentLimit: c.limit, angle: kind === 'arm' })
        const p = report.ok ? diagnose(log, report, est, mm, { mechanism: kind, statorCurrentLimit: c.limit, controlPeriod: T }).primary : oscillationBehindRefusal(log, est, kind)
        return { p, est }
      }
      const suggested = (change: Partial<Slot0Gains>) => {
        const p = go(change).p
        return p?.change?.kind === 'gain' ? p.change : null
      }

      it('參數都對 → 沒有問題', () => expect(go({}).p).toBeNull())
      it('kG 差 40～50%：建議值跟真的差 5% 以內', () => {
        for (const k of [0.6, 1.5]) {
          const s = suggested({ kG: ff.kG * k })
          expect(s?.param).toBe('kG')
          expect(Math.abs(s!.to / ff.kG - 1)).toBeLessThan(0.05)
        }
      })
      it('kS 設錯：建議值跟真的差 0.06 V 以內', () => {
        for (const kS of [0, 0.4]) {
          const s = suggested({ kS })
          expect(s?.param).toBe('kS')
          expect(Math.abs(s!.to - 0.15)).toBeLessThan(0.06)
        }
      })
      it('kV 差 25%：建議值跟真的差 3% 以內', () => {
        for (const k of [0.75, 1.25]) {
          const s = suggested({ kV: ff.kV * k })
          expect(s?.param).toBe('kV')
          expect(Math.abs(s!.to / ff.kV - 1)).toBeLessThan(0.03)
        }
      })
      if (T === 0.001 && ff.kA * mm.acceleration > 0.4)
        it('kA 只有 30%：建議值跟真的差 15% 以內', () => {
          const s = suggested({ kA: ff.kA * 0.3 })
          expect(s?.param).toBe('kA')
          expect(Math.abs(s!.to / ff.kA - 1)).toBeLessThan(0.15)
        })
      if (T === 0.02)
        it('kP 太大在抖：從日誌推回的 kP 差 5% 以內，叫你降 kP（不是 kD）', () => {
          for (const f of [2.6, 3, 4, 6]) {
            const { p, est } = go({ kP: f * k0 })
            expect(Math.abs(est.kP / (f * k0) - 1)).toBeLessThan(0.05)
            expect(p?.key).toBe('oscillation')
            expect(p?.change?.kind === 'gain' && p.change.param).toBe('kP')
          }
        })
    })
