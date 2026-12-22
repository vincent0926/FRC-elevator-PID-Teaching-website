import { expect, it } from 'vitest'
import { runDataChecks } from '../../core/analysis/checks'
import { diagnose, estimateRobotGains } from '../../core/analysis/diagnose'
import { computeArmFeedforward } from '../../core/arm/feedforward'
import { armSampleAlignedLog } from '../../core/arm/sampleLog'
import { DEFAULT_ARM, type ArmMechanism } from '../../schema/armParameterSet'
import { ARM_SAMPLE_FRICTION } from './armLogScenarios'
import { buildArmTheory } from './armStore'

/** 跟電梯的 diagnosis.validation.test.ts 一樣：嚴重程度和手臂都不固定（合成資料，不是實機） */
const MECHS: ArmMechanism[] = [
  DEFAULT_ARM,
  { ...DEFAULT_ARM, motorCount: 2, gearRatio: 80, armMass: 6, armLength: 0.8, cgDistance: 0.4, payloadMass: 2, payloadDistance: 0.8 },
  { ...DEFAULT_ARM, gearRatio: 100, armMass: 3, armLength: 0.5, cgDistance: 0.22, payloadMass: 0.5, payloadDistance: 0.5 },
]

function rng(seed: number) {
  let s = seed
  return () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return (s >>> 0) / 4294967296
  }
}

it('手臂：隨機單一參數錯誤，第一優先問題正確率 ≥ 90%，建議值往真實值靠近', () => {
  const r = rng(9427)
  const pm = (lo: [number, number], hi: [number, number]) => { const [a, b] = r() < 0.5 ? lo : hi; return a + (b - a) * r() }
  let n = 0
  const wrong: unknown[] = []
  for (let rep = 0; rep < 20; rep++)
    for (const key of [null, 'kG', 'kS', 'kV'] as const) {
      const arm = MECHS[Math.floor(r() * MECHS.length)]
      const ff = computeArmFeedforward(arm)
      const th = buildArmTheory(arm, ff, 0.3)
      const truth = { ...th.feedforward, ...th.feedback, kS: ARM_SAMPLE_FRICTION }
      const motionMagic = { cruiseVelocity: th.motionMagic.cruiseVelocity * 0.4, acceleration: th.motionMagic.acceleration * 0.4 }
      const gains = { ...truth }
      if (key === 'kG') gains.kG *= pm([0.4, 0.75], [1.25, 1.6])
      if (key === 'kS') gains.kS = r() < 0.5 ? 0 : 0.35 + 0.2 * r()
      if (key === 'kV') gains.kV *= pm([0.6, 0.85], [1.15, 1.4])
      // 差的電壓太小（低於規則門檻）沒報也合理，不算
      const effect = key === 'kG' ? Math.abs(gains.kG - truth.kG) : key === 'kV' ? Math.abs(gains.kV - truth.kV) * motionMagic.cruiseVelocity : 1
      if (effect < 0.15) continue
      n++
      const log = armSampleAlignedLog({ arm, ff, gains, motionMagic, seed: 1 + Math.floor(r() * 1e9) })
      const report = runDataChecks(log, { statorCurrentLimit: arm.statorCurrentLimit, angle: true })
      const used = estimateRobotGains(log, gains, undefined, 'arm')?.gains ?? gains
      const p = report.ok ? diagnose(log, report, used, motionMagic, { mechanism: 'arm', statorCurrentLimit: arm.statorCurrentLimit }).primary : undefined
      const c = p?.change
      // 速度都一樣、分不開 kS 和 kV 時：說得出「其中一個不對」也算對（另一個測試檢查照建議重錄就分得開）
      const either = !!p?.alsoAccept && (key === 'kS' || key === 'kV')
      const near = !key || either || (c?.kind === 'gain' && c.param === key && Math.abs(c.to - truth[key]) < 0.35 * Math.abs(gains[key] - truth[key]))
      if ((p === undefined ? 'refused' : either ? key : (p?.key ?? null)) !== key || !near) wrong.push([key, MECHS.indexOf(arm), p === undefined ? 'refused' : p?.key, key && [truth[key], gains[key], c]])
    }
  expect(n).toBeGreaterThan(50)
  expect(wrong.length / n, JSON.stringify(wrong, null, 1)).toBeLessThanOrEqual(0.1)
}, 60000)

it('輕手臂、加速很快：kS 不對時不會說沒問題；照建議調低加速度重錄，就分得出 kS 和 kV', () => {
  const arm = MECHS[2]
  const ff = computeArmFeedforward(arm)
  const th = buildArmTheory(arm, ff, 0.3)
  const cruiseVelocity = th.motionMagic.cruiseVelocity * 0.4
  const truth = { ...th.feedforward, ...th.feedback, kS: ARM_SAMPLE_FRICTION }
  const run = (gains: typeof truth, acceleration: number) => {
    const motionMagic = { cruiseVelocity, acceleration }
    const log = armSampleAlignedLog({ arm, ff, gains, motionMagic })
    const report = runDataChecks(log, { statorCurrentLimit: arm.statorCurrentLimit, angle: true })
    return diagnose(log, report, gains, motionMagic, { mechanism: 'arm', statorCurrentLimit: arm.statorCurrentLimit })
  }
  const fast = th.motionMagic.acceleration * 0.4
  const p = run({ ...truth, kS: 0 }, fast).primary
  expect(p?.alsoAccept).toEqual(['kV'])
  expect(p?.change).toBeUndefined()
  expect(run(truth, fast).primary).toBeNull()
  const slow = cruiseVelocity / 0.2
  expect(run(truth, slow).primary).toBeNull()
  const s = run({ ...truth, kS: 0 }, slow).primary!.change!
  expect(s.kind === 'gain' && s.param === 'kS' && Math.abs(s.to - truth.kS) < 0.02).toBe(true)
  for (const k of [0.75, 1.2]) {
    const v = run({ ...truth, kV: truth.kV * k }, slow).primary!.change!
    expect(v.kind === 'gain' && v.param === 'kV' && Math.abs(v.to / truth.kV - 1) < 0.02).toBe(true)
  }
})
