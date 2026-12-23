import { describe, expect, it } from 'vitest'
import { trimToEnabled, alignSeries, CYCLE_ENTRY, missingRequired, parseFieldMapping, suggestMapping } from './fieldMap'
import type { Series, WpilogEntryInfo } from './reader'

const e = (name: string, type = 'double'): WpilogEntryInfo => ({ name, type, metadata: '', count: 10, firstTimestamp: 0, lastTimestamp: 1 })

describe('suggestMapping', () => {
  it('robot-example 的欄位名稱全部精準命中', () => {
    const entries = [
      e('/Elevator/PositionMeters'),
      e('/Elevator/VelocityMetersPerSec'),
      e('/Elevator/ClosedLoopReferenceMeters'),
      e('/Elevator/ClosedLoopReferenceSlopeMetersPerSec'),
      e('/Elevator/AppliedVolts'),
      e('/Elevator/StatorCurrentAmps'),
      e('/Elevator/SupplyVoltage'),
      e('/Elevator/ClosedLoopOutputVolts'),
      e('/Elevator/ClosedLoopFeedForwardVolts'),
      e('/SystemStats/BatteryVoltage'),
      e('/DriverStation/Enabled', 'boolean'),
      e('/Drive/Pose', 'struct:Pose2d'),
    ]
    const m = suggestMapping(entries)
    expect(m.position.entry).toBe('/Elevator/PositionMeters')
    expect(m.velocity.entry).toBe('/Elevator/VelocityMetersPerSec')
    expect(m.reference.entry).toBe('/Elevator/ClosedLoopReferenceMeters')
    expect(m.referenceSlope.entry).toBe('/Elevator/ClosedLoopReferenceSlopeMetersPerSec')
    expect(m.appliedVolts.entry).toBe('/Elevator/AppliedVolts')
    expect(m.statorCurrent.entry).toBe('/Elevator/StatorCurrentAmps')
    expect(m.supplyVoltage.entry).toBe('/SystemStats/BatteryVoltage')
    expect(m.closedLoopOutput.entry).toBe('/Elevator/ClosedLoopOutputVolts')
    expect(m.feedforwardOutput.entry).toBe('/Elevator/ClosedLoopFeedForwardVolts')
    expect(m.enabled.entry).toBe('/DriverStation/Enabled')
    expect(missingRequired(m)).toHaveLength(0)
  })

  it('保留之前存的對應', () => {
    const entries = [e('/Lift/Height'), e('/Lift/Pos2')]
    const m = suggestMapping(entries, { position: { entry: '/Lift/Pos2', scale: 0.12 } })
    expect(m.position).toEqual({ entry: '/Lift/Pos2', scale: 0.12 })
  })

  it('缺必要欄位時回報', () => {
    const m = suggestMapping([e('/Foo/Bar')])
    expect(missingRequired(m).map((r) => r.key)).toContain('position')
  })
})

describe('不拿別的機構的欄位來湊（決策 187）', () => {
  const names = ['/Indexer/KickerMotorVoltage', '/Indexer/KickerStatorCurrent', '/RealOutputs/Indexer/SpinnerVelocitySetpoint', '/Drive/Module0/DriveAppliedVolts', '/SystemStats/BatteryVoltage']
  it('日誌裡沒有電梯、手臂：只留共用的電池電壓', () => {
    for (const mech of ['elevator', 'arm'] as const) {
      const m = suggestMapping(names.map((n) => e(n)), undefined, mech)
      expect(Object.values(m).map((v) => v.entry).filter(Boolean)).toEqual(['/SystemStats/BatteryVoltage'])
    }
  })
  it('同一個大資料夾底下的另一個機構也不拿', () => {
    const m = suggestMapping(['/Superstructure/Elevator/PositionMeters', '/Superstructure/Wrist/AppliedVolts', '/Superstructure/Wrist/StatorCurrentAmps', '/Superstructure/Elevator/StatorCurrentAmps'].map((n) => e(n)))
    expect([m.appliedVolts.entry, m.statorCurrent.entry]).toEqual([null, '/Superstructure/Elevator/StatorCurrentAmps'])
  })
  it('機構取別的名字時，電壓、電流跟位置同一個資料夾就會對到', () => {
    const m = suggestMapping([...names, '/Climber/PositionMeters', '/Climber/AppliedVolts', '/RealOutputs/Climber/SetpointMeters'].map((n) => e(n)))
    expect([m.position.entry, m.appliedVolts.entry, m.reference.entry, m.statorCurrent.entry]).toEqual(['/Climber/PositionMeters', '/Climber/AppliedVolts', '/RealOutputs/Climber/SetpointMeters', null])
  })
})

describe('alignSeries', () => {
  it('以位置時間為基準，其他欄位零階保持並乘倍率', () => {
    const s = (name: string, t: number[], v: number[]): Series => ({ name, type: 'double', t: Float64Array.from(t), v: Float64Array.from(v) })
    const series = new Map<string, Series>([
      ['/p', s('/p', [0, 1, 2, 3], [0, 1, 2, 3])],
      ['/v', s('/v', [0.5, 2.5], [10, 20])],
    ])
    const map = suggestMapping([])
    map.position = { entry: '/p', scale: 1 }
    map.appliedVolts = { entry: '/v', scale: 2 }
    const a = alignSeries(series, map)
    expect(Array.from(a.t)).toEqual([0, 1, 2, 3])
    const v = Array.from(a.cols.appliedVolts!)
    expect(Number.isNaN(v[0])).toBe(true) // 第一筆之前沒有值
    expect(v.slice(1)).toEqual([20, 20, 40])
  })
})

describe('時間軸（決策 191）', () => {
  const s = (name: string, t: number[]): Series => ({ name, type: 'double', t: Float64Array.from(t), v: Float64Array.from(t.map(() => 1)) })
  const grid = (a: number, b: number) => Array.from({ length: Math.round((b - a) / 0.02) }, (_, i) => a + i * 0.02)
  const run = (volts: number[]) => {
    const map = suggestMapping([])
    map.position = { entry: '/p', scale: 1 }
    map.appliedVolts = { entry: '/v', scale: 1 }
    const { t } = alignSeries(new Map([['/p', s('/p', [...grid(0, 1), ...grid(3, 4)])], ['/v', s('/v', volts)]]), map)
    return Math.max(...Array.from(t.slice(1), (x, i) => x - t[i]))
  }
  it('停住時位置沒有新紀錄：用其他欄位的時間補，不算掉資料', () => {
    expect(run(grid(0.003, 4))).toBeLessThan(0.05)
  })
  it('全部欄位都沒資料才是真的掉資料', () => {
    expect(run([...grid(0.003, 1), ...grid(3.003, 4)])).toBeGreaterThan(1.9)
  })
})

describe('只留 Enable 的時段（決策 192）', () => {
  const log = (en: (x: number) => number) => {
    const time = Float64Array.from({ length: 1000 }, (_, i) => i / 10)
    return { t: time, cols: { position: time.slice(), enabled: time.map(en) } }
  }
  it('前後各留 2 秒，中間 Disable 不動', () => {
    const r = trimToEnabled(log((x) => ((x >= 40 && x < 45) || (x >= 48 && x <= 60) ? 1 : 0)))
    expect([r.t[0], r.t[r.t.length - 1]]).toEqual([38, 62])
    expect(r.cols.position).toEqual(r.t)
  })
  it('從沒 Enable 過就不動', () => {
    expect(trimToEnabled(log(() => 0)).t).toHaveLength(1000)
  })
})

describe('手臂的欄位對應', () => {
  it('ArmIO 的欄位名稱會被認出來，不會被電梯的搶走', () => {
    const entries = ['/Arm/PositionRad', '/Arm/VelocityRadPerSec', '/Arm/ClosedLoopReferenceRad', '/Arm/ClosedLoopReferenceSlopeRadPerSec', '/Elevator/PositionMeters', '/Elevator/VelocityMetersPerSec'].map((n) => e(n))
    const m = suggestMapping(entries, undefined, 'arm')
    expect(m.position.entry).toBe('/Arm/PositionRad')
    expect(m.velocity.entry).toBe('/Arm/VelocityRadPerSec')
    expect(m.reference.entry).toBe('/Arm/ClosedLoopReferenceRad')
    expect(suggestMapping(entries).position.entry).toBe('/Elevator/PositionMeters')
  })
})

describe('parseFieldMapping：瀏覽器存的欄位對應', () => {
  it('只留認得的角色和格式對的欄位', () => {
    expect(
      parseFieldMapping({
        position: { entry: '/Elevator/PositionMeters', scale: 1 },
        velocity: { entry: null, scale: 2 },
        reference: { entry: 5, scale: 1 },
        appliedVolts: { entry: 'x', scale: '1' },
        bogus: { entry: 'y', scale: 1 },
      }),
    ).toEqual({ position: { entry: '/Elevator/PositionMeters', scale: 1 }, velocity: { entry: null, scale: 2 } })
  })
  it('不是物件就不用', () => {
    expect(parseFieldMapping('abc')).toBeUndefined()
    expect(parseFieldMapping(null)).toBeUndefined()
    expect(parseFieldMapping([])).toBeUndefined()
  })
})

describe('AdvantageKit 只在數值改變時寫入（決策 182、185）', () => {
  const s = (name: string, t: number[], v: number[]): [string, Series] => [name, { name, type: 'double', t: Float64Array.from(t), v: Float64Array.from(v) }]
  const cycle = Array.from({ length: 11 }, (_, i) => i * 0.02)
  const map = suggestMapping(['/Elevator/PositionMeters', '/Elevator/AppliedVolts', '/Elevator/ClosedLoopOutputVolts', '/Elevator/ClosedLoopFeedForwardVolts'].map((name) => ({ name, type: 'double', metadata: '', count: 2, firstTimestamp: 0, lastTimestamp: 1 })))
  const pos = s('/Elevator/PositionMeters', [0.02, 0.18], [0.5, 0.6])
  it('有每個週期的時間就用它當時間軸，停住的那段才不會變成空檔', () => {
    const log = alignSeries(new Map([s(CYCLE_ENTRY, cycle, cycle), pos]), map)
    expect(Array.from(log.t)).toEqual(cycle.slice(1))
    expect(log.cols.position![7]).toBe(0.5)
    expect(log.cols.position![8]).toBe(0.6)
  })
  it('沒有就用位置欄位的時間', () => {
    expect(Array.from(alignSeries(new Map([pos]), map).t)).toEqual([0.02, 0.18])
  })
  it('SPARK 的回授、前饋都是 0：當成沒有這兩欄；有一欄不是 0 就保留', () => {
    const u = s('/Elevator/AppliedVolts', [0], [3])
    const z = [s('/Elevator/ClosedLoopOutputVolts', [0], [0]), s('/Elevator/ClosedLoopFeedForwardVolts', [0], [0])]
    expect(alignSeries(new Map([pos, u, ...z]), map).cols.closedLoopOutput).toBeUndefined()
    expect(alignSeries(new Map([pos, u, z[0], s('/Elevator/ClosedLoopFeedForwardVolts', [0], [3])]), map).cols.closedLoopOutput).toBeDefined()
  })
})
