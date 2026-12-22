import { describe, expect, it } from 'vitest'
import { FLYWHEEL_LOG_SCENARIOS, makeFlywheelSample } from '../../pages/flywheel/flywheelLogScenarios'
import { checkFlywheelLog, diagnoseFlywheel, estimateFlywheelGains, twoSpeedKsKv } from './diagnose'
import { computeFlywheelFeedforward, DEFAULT_FLYWHEEL, DEFAULT_KNOBS, theoryGains, type FlywheelMechanism } from './flywheel'
import { flywheelLogFromSim, guessSpeedScale, missingFlywheelRoles, parseFlywheelMapping, simulateTuningRun, suggestFlywheelMapping, type FlywheelLog } from './log'

const TAU = 2 * Math.PI
const LIMIT = DEFAULT_KNOBS.statorLimit
const theory = theoryGains(computeFlywheelFeedforward(DEFAULT_FLYWHEEL))

const MECHS: Record<string, FlywheelMechanism> = {
  預設: DEFAULT_FLYWHEEL,
  重飛輪: { ...DEFAULT_FLYWHEEL, wheelMass: 3 },
  單馬達減速: { ...DEFAULT_FLYWHEEL, motorCount: 1, gearRatio: 1.5 },
  對面滾輪: { ...DEFAULT_FLYWHEEL, back: 'rollers' },
}

describe('射球飛輪 2F：範例日誌', () => {
  for (const [name, mech] of Object.entries(MECHS))
    for (const sc of FLYWHEEL_LOG_SCENARIOS)
      it(`${name}・${sc.label} → ${sc.expect ?? '沒問題'}`, () => {
        const s = makeFlywheelSample(sc.id, mech, 0.235)
        if (mech === DEFAULT_FLYWHEEL) expect(s.standIn).toBe(false)
        expect(checkFlywheelLog(s.log, LIMIT).ok).toBe(true)
        // 用從日誌推回的參數診斷，跟畫面上預設的流程一樣
        const est = estimateFlywheelGains(s.log, theory)!
        const d = diagnoseFlywheel(s.log, est.gains, { statorLimit: LIMIT })
        expect(d.primary?.key ?? null, JSON.stringify(d.issues.map((i) => [i.key, i.summary, i.evidence]))).toBe(sc.expect)
        expect(est.gains.kV / s.gains.kV).toBeCloseTo(1, 2)
        expect(est.gains.kS).toBeCloseTo(s.gains.kS, 1)
      })
})

describe('射球飛輪 2F：推回參數與建議', () => {
  it('kP、kI 從回授欄位推得回來', () => {
    const s = makeFlywheelSample('kiWindup', DEFAULT_FLYWHEEL, 0.235)
    const g = estimateFlywheelGains(s.log, theory)!.gains
    expect(g.kP / s.gains.kP).toBeCloseTo(1, 1)
    // 50 Hz 日誌算積分，差 10% 以內就夠判斷
    expect(Math.abs(g.kI / s.gains.kI - 1)).toBeLessThan(0.1)
  })

  it('從理論值開始照建議改，三輪內就沒問題（kS → kP）', () => {
    let gains = { ...theory, kP: 0 }
    const seen: string[] = []
    for (let i = 0; i < 4; i++) {
      const log = flywheelLogFromSim(simulateTuningRun({ mech: DEFAULT_FLYWHEEL, gains, target: 50 * TAU }), 2)
      const p = diagnoseFlywheel(log, gains, { statorLimit: LIMIT }).primary
      if (!p) break
      seen.push(p.key)
      gains = { ...gains, [p.change!.param]: p.change!.to }
    }
    expect(seen).toEqual(['kS', 'kP'])
    expect(gains.kS).toBeCloseTo(DEFAULT_KNOBS.friction, 1)
  })

  it('只有一種轉速：不硬分 kS、kV', () => {
    const s = makeFlywheelSample('lowKv', DEFAULT_FLYWHEEL, 0.235)
    const cut = s.log.cols.reference!.findIndex((v) => v !== s.log.cols.reference![0])
    const one: FlywheelLog = { t: s.log.t.slice(0, cut), cols: Object.fromEntries(Object.entries(s.log.cols).map(([k, v]) => [k, v!.slice(0, cut)])) }
    expect(checkFlywheelLog(one, LIMIT).items.find((i) => i.key === 'speeds')!.status).toBe('warn')
    const d = diagnoseFlywheel(one, s.gains)
    expect(d.primary?.key).toBe('ffUnknown')
    expect(d.primary?.change).toBeUndefined()
  })
})

describe('射球飛輪 2F：資料檢查', () => {
  const s = makeFlywheelSample('ideal', DEFAULT_FLYWHEEL, 0.235)
  const status = (log: FlywheelLog, key: string) => checkFlywheelLog(log, LIMIT).items.find((i) => i.key === key)?.status
  it('單位選錯、方向相反不過', () => {
    expect(status({ t: s.log.t, cols: { ...s.log.cols, velocity: s.log.cols.velocity!.map((v) => v / TAU) } }, 'unit')).toBe('fail')
    expect(status({ t: s.log.t, cols: { ...s.log.cols, velocity: s.log.cols.velocity!.map((v) => -v) } }, 'unit')).toBe('fail')
  })
  it('振盪不算成射球', () => {
    expect(status(makeFlywheelSample('oscillation', DEFAULT_FLYWHEEL, 0.235).log, 'shots')).toBe('skip')
    expect(status(s.log, 'shots')).toBe('pass')
  })
  it('目標轉速一直變、資料太少、沒 Enable 都不過', () => {
    expect(status({ t: s.log.t, cols: { ...s.log.cols, reference: s.log.cols.reference!.map((_, i) => 200 + i * 3) } }, 'steady')).toBe('fail')
    expect(checkFlywheelLog({ t: s.log.t.slice(0, 20), cols: s.log.cols }, LIMIT).ok).toBe(false)
    expect(checkFlywheelLog({ t: s.log.t, cols: { ...s.log.cols, enabled: s.log.cols.enabled!.map(() => 0) } }, LIMIT).ok).toBe(false)
  })
})

describe('射球飛輪欄位對應', () => {
  const e = (name: string, type = 'double') => ({ name, type, count: 100 }) as Parameters<typeof suggestFlywheelMapping>[0][number]
  it('認得範例欄位，也猜得出 RPM', () => {
    const m = suggestFlywheelMapping([e('/Elevator/VelocityMetersPerSec'), e('/Shooter/VelocityRPM'), e('/Shooter/SetpointRPM'), e('/Shooter/AppliedVolts'), e('/DriverStation/Enabled', 'boolean')])
    expect(m.velocity).toEqual({ entry: '/Shooter/VelocityRPM', scale: TAU / 60 })
    expect(m.reference.entry).toBe('/Shooter/SetpointRPM')
    expect(m.enabled.entry).toBe('/DriverStation/Enabled')
    expect(missingFlywheelRoles(m)).toEqual([])
    expect(guessSpeedScale('/Flywheel/VelocityRadPerSec')).toBe(1)
  })
  it('壞掉的存檔不會用', () => {
    expect(parseFlywheelMapping('x')).toBeUndefined()
    expect(parseFlywheelMapping({ velocity: { entry: 3, scale: 1 }, reference: { entry: 'a', scale: 0 } })).toEqual({})
  })
})

describe('兩種轉速法', () => {
  it('算出 kS、kV；填反、太近、負的 kS 都擋下來', () => {
    const r = twoSpeedKsKv(30 * TAU, 0.2 + 0.12 * 30, 50 * TAU, 0.2 + 0.12 * 50)
    expect('error' in r).toBe(false)
    if (!('error' in r)) {
      expect(r.kS).toBeCloseTo(0.2, 6)
      expect(r.kV * TAU).toBeCloseTo(0.12, 6)
    }
    expect('error' in twoSpeedKsKv(30, 6, 50, 4)).toBe(true)
    expect('error' in twoSpeedKsKv(49, 4, 50, 5)).toBe(true)
    expect('error' in twoSpeedKsKv(30, 1, 50, 6)).toBe(true)
  })
})
