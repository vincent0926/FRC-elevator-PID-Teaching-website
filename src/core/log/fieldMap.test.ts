import { describe, expect, it } from 'vitest'
import { alignSeries, CYCLE_ENTRY, missingRequired, parseFieldMapping, suggestMapping } from './fieldMap'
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
