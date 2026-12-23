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

describe('射球飛輪 2F：真的比賽日誌會有的情況（決策 187–189）', () => {
  const s = makeFlywheelSample('ideal', DEFAULT_FLYWHEEL, 0.235)
  const item = (log: FlywheelLog, key: string) => checkFlywheelLog(log, LIMIT).items.find((i) => i.key === key)!
  const noisy = (k: number) => s.log.cols.velocity!.map((v, i) => v * (1 + k * Math.sin(i * 2.39996)))
  /** 前面接一段：目標還在，但機構沒在控制轉速 */
  const prefix = (ref: number, vel: number, volts: number): FlywheelLog => {
    const n = 200
    const fill: Record<string, number> = { reference: ref, velocity: vel, appliedVolts: volts, enabled: 1, supplyVoltage: 12.5 }
    const dt = 0.02
    const t0 = s.log.t[0]
    const join = (head: number[], tail: Float64Array) => Float64Array.from([...head, ...tail])
    return {
      t: join(Array.from({ length: n }, (_, i) => t0 - (n - i) * dt), s.log.t),
      cols: Object.fromEntries(Object.entries(s.log.cols).map(([k, v]) => [k, join(Array(n).fill(fill[k] ?? 0), v!)])),
    }
  }
  it('速度量測有 ±1.2% 雜訊時不說振盪', () => {
    const d = diagnoseFlywheel({ t: s.log.t, cols: { ...s.log.cols, velocity: noisy(0.012) } }, s.gains, { statorLimit: LIMIT })
    expect(d.issues.map((i) => i.key)).not.toContain('oscillation')
  })
  it('目標還在但沒在轉、或目標設 2000 rps 當成全開：跳過，不說單位錯', () => {
    for (const log of [prefix(45 * TAU, 0, 0), prefix(2000 * TAU, 36 * TAU, 9)]) {
      expect(item(log, 'unit').status).toBe('pass')
      expect(diagnoseFlywheel(log, s.gains, { statorLimit: LIMIT }).primary).toBeFalsy()
    }
  })
  it('rps 和 rad/s、rpm 弄混時講出是哪兩個', () => {
    const by = (k: number) => item({ t: s.log.t, cols: { ...s.log.cols, velocity: s.log.cols.velocity!.map((v) => v * k) } }, 'unit').detail
    expect(by(TAU)).toContain('rps 和 rad/s')
    expect(by(1 / TAU)).toContain('rps 和 rad/s')
    expect(by(60)).toContain('rps 和 rpm')
    expect(by(0.3)).not.toContain('正好')
  })
  it('比賽中轉速差不多、電壓又散：不硬拆 kS、kV', () => {
    const [n, dt] = [100, 0.02]
    const speeds = [40, 41, 42, 43, 44, 48]
    const bump = [0.25, -0.3, 0.2, -0.25, 0.3, -0.2]
    const N = n * speeds.length
    const at = (f: (k: number) => number) => Float64Array.from({ length: N }, (_, i) => f(Math.floor(i / n)))
    const w = at((k) => speeds[k] * TAU)
    const log: FlywheelLog = { t: Float64Array.from({ length: N }, (_, i) => i * dt), cols: { velocity: w, reference: w, appliedVolts: at((k) => 0.1 + 0.13 * speeds[k] + bump[k]), enabled: at(() => 1), supplyVoltage: at(() => 12.5) } }
    const d = diagnoseFlywheel(log, { ...theory, kS: 0, kV: 0.1 / TAU }, { statorLimit: LIMIT })
    expect(d.primary?.key).toBe('ffUnknown')
    expect(d.issues.map((i) => i.key)).not.toContain('friction')
  })
  it('2000 rps 全開的比例碰巧像 rad/s 和 rpm，不算數', () => {
    const base = prefix(2000 * TAU, 36 * TAU * TAU, 9)
    const log = { t: base.t, cols: { ...base.cols, velocity: base.cols.velocity!.map((v, i) => (i < 200 ? v : v * TAU)) } }
    expect(item(log, 'unit').detail).toContain('rps 和 rad/s')
  })
  it('電池：一瞬間低於 8 V 只提醒，超過 10% 的時間才不給用', () => {
    const at = (share: number) => item({ t: s.log.t, cols: { ...s.log.cols, supplyVoltage: s.log.t.map((_, i) => (i % 100 < share * 100 ? 7.5 : 12.6)) } }, 'battery').status
    expect(at(0.03)).toBe('warn')
    expect(at(0.3)).toBe('fail')
  })
  it('真的比賽日誌的欄位名稱：選 Leader，不拿別的機構的電壓、電流', () => {
    const e = (name: string, type = 'double') => ({ name, type, count: 100 }) as Parameters<typeof suggestFlywheelMapping>[0][number]
    const other = ['/Indexer/KickerStatorCurrent', '/Intake/Deploy/MotorVoltage', '/RealOutputs/Shooter/Flywheel Setpoint', '/RealOutputs/Shooter/Hood Setpoint', '/RealOutputs/Shooter/Velocity Offset', '/Shooter/HoodMotorVoltage', '/Shooter/HoodStatorCurrent', '/Shooter/HoodVelocity', '/SystemStats/BatteryVoltage'].map((n) => e(n))
    const pair = (n: string) => ['MotorVoltage', 'StatorCurrent', 'Velocity'].map((k) => e(`/Shooter/${n}${k}`))
    const a = suggestFlywheelMapping([...other, ...pair('FlywheelFollower'), ...pair('FlywheelLeader')])
    expect([a.velocity.entry, a.reference.entry, a.appliedVolts.entry, a.statorCurrent.entry]).toEqual(['/Shooter/FlywheelLeaderVelocity', '/RealOutputs/Shooter/Flywheel Setpoint', '/Shooter/FlywheelLeaderMotorVoltage', '/Shooter/FlywheelLeaderStatorCurrent'])
    const b = suggestFlywheelMapping([...other, e('/Shooter/DrumVelocity'), e('/Shooter/DrumMotorVoltages', 'double[]'), e('/Shooter/DrumStatorCurrents', 'double[]')])
    expect([b.velocity.entry, b.appliedVolts.entry, b.statorCurrent.entry]).toEqual(['/Shooter/DrumVelocity', '/Shooter/DrumMotorVoltages', '/Shooter/DrumStatorCurrents'])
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

describe('射球飛輪 2F：嚴重程度不固定（合成資料，不是實機）', () => {
  const run = (mech: FlywheelMechanism, gains: typeof theory, friction = 0.2, speed = 0.5) => {
    const ff = computeFlywheelFeedforward(mech)
    const sim = simulateTuningRun({ mech, gains, knobs: { ...DEFAULT_KNOBS, friction }, target: ff.freeSpeed * speed, ballMass: 0.235 })
    const log = flywheelLogFromSim(sim, mech.motorCount)
    const est = estimateFlywheelGains(log, theoryGains(ff))!.gains
    return { sim, d: diagnoseFlywheel(log, est, { statorLimit: LIMIT }) }
  }
  const good = (mech: FlywheelMechanism) => {
    const th = theoryGains(computeFlywheelFeedforward(mech))
    return { ...th, kS: 0.2, kP: Math.max(th.kP, th.kA / 0.015 - th.kV) }
  }
  for (const [name, mech] of Object.entries(MECHS)) {
    const g = good(mech)
    it(`${name}・kV 差 10～40%：找得到，建議值跟真的差 3% 以內`, () => {
      for (const k of [0.6, 0.7, 0.8, 0.9, 1.1, 1.2, 1.3]) {
        const p = run(mech, { ...g, kV: g.kV * k }).d.primary
        expect(p?.key, `kV × ${k}`).toBe('kV')
        expect(p!.change!.to / g.kV, `kV × ${k}`).toBeCloseTo(1, 1)
        expect(Math.abs(p!.change!.to / g.kV - 1)).toBeLessThan(0.03)
      }
    })
    it(`${name}・kS 差 0.15 V 以上：找得到，建議值跟真的差 0.05 V 以內`, () => {
      for (const [kS, fr] of [[0, 0.2], [0, 0.4], [0.1, 0.5], [0, 0.65], [0.5, 0.2]]) {
        const p = run(mech, { ...g, kS }, fr).d.primary
        expect(p?.key, `kS ${kS}／摩擦 ${fr}`).toBe('kS')
        expect(Math.abs(p!.change!.to - fr)).toBeLessThan(0.05)
      }
    })
    it(`${name}・kI 越大衝過頭越多：都找得到，量到的跟模擬真的衝過量一樣`, () => {
      for (const kI of [1, 1.5, 2, 3, 4, 6, 10]) {
        const { sim, d } = run(mech, { ...g, kI: kI / TAU })
        const real = Math.max(...sim.vel.slice(0, Math.round(sim.shotTimes[0] * 1000))) - sim.ref[0]
        expect(d.primary?.key, `kI ${kI}`).toBe('kI')
        expect(Math.abs(d.plateaus[0].overshoot / real - 1), `kI ${kI}`).toBeLessThan(0.1)
      }
    })
    it(`${name}・目標超過做得到的轉速都說是飽和`, () => {
      for (const sp of [1, 1.05, 1.2]) expect(run(mech, g, 0.2, sp).d.primary?.key, `${sp}`).toBe('limit')
    })
  }
})
