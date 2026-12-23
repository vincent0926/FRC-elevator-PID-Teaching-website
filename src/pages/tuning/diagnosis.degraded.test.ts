import { describe, expect, it } from 'vitest'
import { runDataChecks } from '../../core/analysis/checks'
import { diagnose, estimateRobotGains, oscillationBehindRefusal } from '../../core/analysis/diagnose'
import { computeArmFeedforward } from '../../core/arm/feedforward'
import { armSampleAlignedLog } from '../../core/arm/sampleLog'
import type { Slot0Gains } from '../../core/controller/slot0'
import { computeFeedforward, kPFromVoltsPerCm } from '../../core/feedforward'
import { checkFlywheelLog, diagnoseFlywheel, estimateFlywheelGains } from '../../core/flywheel/diagnose'
import { DEFAULT_FLYWHEEL, DEFAULT_KNOBS } from '../../core/flywheel/flywheel'
import { sampleAlignedLog } from '../../core/log/sampleLog'
import { DEFAULT_ARM } from '../../schema/armParameterSet'
import { DEFAULT_MECHANISM, type ParameterSet } from '../../schema/parameterSet'
import { ARM_LOG_SCENARIOS } from '../arm/armLogScenarios'
import { buildArmTheory } from '../arm/armStore'
import { FLYWHEEL_LOG_SCENARIOS, makeFlywheelSample } from '../flywheel/flywheelLogScenarios'
import { SCENARIOS } from './sampleScenarios'

/**
 * 範例日誌很乾淨，真的日誌不是：訊號慢一格、有雜訊、掉格、欄位沒記全。
 * 把範例日誌弄髒，診斷結果要一樣；真的看不出來的（記錄太慢、目標記錯）要講清楚原因，不可以說「沒問題」（決策 193–198）。
 */
type Cols = Record<string, Float64Array>
type Log = { t: Float64Array; cols: Cols }

let seed = 1
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff - 0.5) * 2
type Fix = (x: Float64Array) => Float64Array
const edit = (l: Log, fixes: Record<string, Fix>, without: string[] = []): Log => ({
  t: l.t,
  cols: Object.fromEntries(Object.entries(l.cols).filter(([k]) => !without.includes(k)).map(([k, v]) => [k, fixes[k] ? fixes[k](v) : v])),
})
const keep = (l: Log, pred: (i: number) => boolean): Log => {
  const ix = [...l.t.keys()].filter(pred)
  const take = (a: Float64Array) => Float64Array.from(ix, (i) => a[i])
  return { t: take(l.t), cols: Object.fromEntries(Object.entries(l.cols).map(([k, v]) => [k, take(v)])) }
}
const late: Fix = (x) => x.map((_, i) => x[Math.max(0, i - 1)])
const noisy = (share: number): Fix => (x) => {
  const top = x.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
  return x.map((v) => v + share * top * rnd())
}
const rounded = (step: number): Fix => (x) => x.map((v) => Math.round(v / step) * step)
const sagging: Fix = (x) => x.map((v) => v - 1.5 * Math.abs(rnd()))
const OUTPUTS = ['closedLoopOutput', 'feedforwardOutput']

const DIRTY: Record<string, (l: Log) => Log> = {
  '速度慢一格又有雜訊': (l) => edit(l, { velocity: (x) => noisy(0.01)(late(x)) }),
  '電壓慢一格': (l) => edit(l, { appliedVolts: late, closedLoopOutput: late, feedforwardOutput: late }),
  '只有必要欄位': (l) => edit(l, {}, [...OUTPUTS, 'referenceSlope', 'statorCurrent', 'supplyVoltage']),
  '電池電壓亂跳': (l) => edit(l, { supplyVoltage: sagging, appliedVolts: noisy(0.01) }),
  '掉 3% 的取樣': (l) => keep(l, () => rnd() > -0.94),
  '時間不準': (l) => ({ ...l, t: l.t.map((x) => x + 0.003 * rnd()) }),
  '全部一起來': (l) => keep(edit(l, { velocity: (x) => noisy(0.005)(late(x)), position: rounded(0.001), appliedVolts: noisy(0.01), supplyVoltage: sagging }, [...OUTPUTS, 'referenceSlope']), () => rnd() > -0.97),
}

const ff = computeFeedforward(DEFAULT_MECHANISM)
const theory: ParameterSet = {
  schemaVersion: 1,
  source: 'theory',
  createdAt: '2026-01-01T00:00:00.000Z',
  mechanism: DEFAULT_MECHANISM,
  feedforward: { kS: 0, kG: ff.kG, kV: ff.kV, kA: ff.kA },
  feedback: { kP: kPFromVoltsPerCm(0.5), kI: 0, kD: 0 },
  motionMagic: { cruiseVelocity: ff.cruiseVelocity, acceleration: ff.acceleration },
}
const armFf = computeArmFeedforward(DEFAULT_ARM)
const armTheory = buildArmTheory(DEFAULT_ARM, armFf, 0.3)

type Case = { name: string; expect: string | null; mechanism: 'elevator' | 'arm'; limit: number; gains: Slot0Gains; motionMagic: { cruiseVelocity: number; acceleration: number }; controlPeriod?: number; log: (seed: number) => Log }
const CASES: Case[] = [
  ...SCENARIOS.map((sc): Case => {
    const b = sc.build(theory, ff)
    return { ...b, name: `電梯 ${sc.id}`, expect: sc.expect, mechanism: 'elevator', limit: DEFAULT_MECHANISM.statorCurrentLimit, log: (n) => sampleAlignedLog({ mechanism: DEFAULT_MECHANISM, ff, ...b, seed: n }) as Log }
  }),
  ...ARM_LOG_SCENARIOS.map((sc): Case => {
    const b = sc.build(armTheory, armFf)
    return { ...b, name: `手臂 ${sc.id}`, expect: sc.expect, mechanism: 'arm', limit: DEFAULT_ARM.statorCurrentLimit, log: (n) => armSampleAlignedLog({ arm: DEFAULT_ARM, ff: armFf, ...b, seed: n }) as Log }
  }),
]

/** 跟畫面同一套流程；回傳主要問題，兩個分不出來時（alsoAccept）算對 */
function verdict(c: Case, log: Log): string | null {
  const report = runDataChecks(log, { statorCurrentLimit: c.limit, angle: c.mechanism === 'arm' })
  if (!report.ok) return oscillationBehindRefusal(log, c.gains, c.mechanism)?.key ?? 'refused'
  const gains = estimateRobotGains(log, c.gains, undefined, c.mechanism)?.gains ?? c.gains
  const p = diagnose(log, report, gains, c.motionMagic, { mechanism: c.mechanism, statorCurrentLimit: c.limit, controlPeriod: c.controlPeriod }).primary
  return p?.alsoAccept?.some((k) => k === c.expect) ? c.expect : (p?.key ?? null)
}

describe('2F：弄髒的日誌，診斷要一樣', () => {
  for (const [how, dirty] of Object.entries(DIRTY))
    it(`電梯、手臂・${how}`, () => {
      const wrong: string[] = []
      for (const c of CASES)
        for (const n of [101, 102, 103]) {
          const got = verdict(c, dirty(c.log(n)))
          if (got !== c.expect) wrong.push(`${c.name}：應該是 ${c.expect}，得到 ${got}`)
        }
      expect(wrong).toEqual([])
    })

  for (const [how, dirty] of Object.entries(DIRTY))
    it(`射球飛輪・${how}`, () => {
      const wrong: string[] = []
      for (const mech of [DEFAULT_FLYWHEEL, { ...DEFAULT_FLYWHEEL, wheelMass: 3 }, { ...DEFAULT_FLYWHEEL, motorCount: 1, gearRatio: 1.5 }])
        for (const sc of FLYWHEEL_LOG_SCENARIOS)
          for (let n = 0; n < 2; n++) {
            const s = makeFlywheelSample(sc.id, mech, 0.235)
            const log = dirty(s.log as Log)
            expect(checkFlywheelLog(log, DEFAULT_KNOBS.statorLimit).ok).toBe(true)
            const gains = estimateFlywheelGains(log, s.gains)?.gains ?? s.gains
            const got = diagnoseFlywheel(log, gains, { statorLimit: DEFAULT_KNOBS.statorLimit }).primary?.key ?? null
            if (got !== sc.expect) wrong.push(`${sc.id}：應該是 ${sc.expect}，得到 ${got}`)
          }
      expect(wrong).toEqual([])
    })
})

describe('2F：roboRIO 50 Hz 閉迴路，CAN 訊號又慢一格（總共差兩格）', () => {
  const mech = { ...DEFAULT_MECHANISM, rig: 'continuous' as const, stages: [{ mass: 9, speedRatio: 1 }], payloadMass: 2, gearRatio: 9, travel: 1.0 }
  const f = computeFeedforward(mech)
  const T = 0.02
  const motionMagic = { cruiseVelocity: f.maxVelocity * 0.6, acceleration: Math.min(f.maxAccelUp * 0.4, (f.maxVelocity * 0.6) / 0.15) }
  const truth: Slot0Gains = { kS: 0.15, kG: f.kG, kV: f.kV, kA: f.kA, kP: (0.4 * (f.kA + f.kV * T)) / T ** 2, kI: 0, kD: 0 }
  for (const [name, change, key, near] of [
    ['沒問題', {}, null, 0],
    ['kS 沒填', { kS: 0 }, 'kS', 0.1],
    ['kS 太大', { kS: 0.4 }, 'kS', 0.1],
    ['kV 太小', { kV: f.kV * 0.75 }, 'kV', f.kV * 0.08],
    ['kG 太大', { kG: f.kG * 1.5 }, 'kG', f.kG * 0.15],
  ] as [string, Partial<Slot0Gains>, 'kS' | 'kV' | 'kG' | null, number][])
    it(`${name}：找對問題，建議值接近真的`, () => {
      const gains = { ...truth, ...change }
      const log = edit(sampleAlignedLog({ mechanism: mech, ff: f, gains, motionMagic, controlPeriod: T, seed: 5 }) as Log, { position: late, velocity: late })
      const report = runDataChecks(log, { statorCurrentLimit: mech.statorCurrentLimit })
      const p = diagnose(log, report, estimateRobotGains(log, gains)!.gains, motionMagic, { statorCurrentLimit: mech.statorCurrentLimit, controlPeriod: T }).primary
      expect(p?.key ?? null).toBe(key)
      if (key) {
        if (p?.change?.kind !== 'gain') throw new Error('應該要給建議值')
        expect(Math.abs(p.change.to - truth[key])).toBeLessThan(near)
      }
    })
})

describe('2F：看不出來的日誌要講原因', () => {
  it('40 ms 才記一筆：不分析，叫他改成 20 ms', () => {
    for (const c of CASES) {
      const r = runDataChecks(keep(c.log(1), (i) => i % 2 === 0), { statorCurrentLimit: c.limit, angle: c.mechanism === 'arm' })
      expect(r.items.find((i) => i.key === 'dropout')).toMatchObject({ status: 'fail', detail: expect.stringContaining('20 ms') })
    }
    const slow = keep(makeFlywheelSample('ideal', DEFAULT_FLYWHEEL, 0.235).log as Log, (i) => i % 2 === 0)
    expect(checkFlywheelLog(slow, DEFAULT_KNOBS.statorLimit).items.find((i) => i.key === 'rate')?.status).toBe('fail')
  })

  it('目標位置記成最後的終點：說明要記 ClosedLoopReference，不是叫他檢查單位', () => {
    for (const c of CASES) {
      const goal: Fix = (r) => {
        const o = r.slice()
        for (let i = r.length - 2; i >= 0; i--) o[i] = Math.abs(r[i + 1] - r[i]) < 1e-6 ? r[i] : o[i + 1]
        return o
      }
      const it = runDataChecks(edit(c.log(1), { reference: goal }, [...OUTPUTS, 'referenceSlope']), { statorCurrentLimit: c.limit, angle: c.mechanism === 'arm' }).items.find((i) => i.key === 'following')
      expect(it).toMatchObject({ status: 'fail', detail: expect.stringContaining('ClosedLoopReference'), wrongField: true })
    }
  })

  it('真的跟不上（軌跡對、位置落後）不會被說成記錯目標', () => {
    const c = CASES.find((x) => x.name === '電梯 saturate')!
    expect(runDataChecks(c.log(1), { statorCurrentLimit: c.limit }).items.find((i) => i.key === 'following')?.detail).not.toContain('ClosedLoopReference')
  })
})
