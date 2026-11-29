import { describe, expect, it } from 'vitest'
import { FRC_MOTORS, MOTOR_SPECS, motorModel } from './motors'
import { MotorIdSchema } from '../schema/parameterSet'

describe('馬達常數', () => {
  it('電梯、手臂的選單只有 FRC 馬達，跟參數格式收的一樣', () => {
    expect(FRC_MOTORS.map((m) => m.id)).toEqual(MotorIdSchema.options)
  })

  it('FTC 馬達照原廠規格：goBILDA 5203 1:1、REV HD Hex 都是 6000 RPM', () => {
    const go = motorModel('gobilda5203')
    expect(go.stallTorque).toBeCloseTo(0.1442, 4)
    expect(go.kT).toBeCloseTo(0.1442 / 9.2, 4)
    expect(go.R).toBeCloseTo(12 / 9.2, 6)
    const hd = motorModel('revHdHex')
    expect(hd.kT).toBeCloseTo(0.105 / 8.5, 6)
    // 空載轉速 ÷ (12 V − 空載電流造成的壓降)
    expect(hd.Kv).toBeCloseTo((6000 * 2 * Math.PI) / 60 / (12 - (12 / 8.5) * 0.4), 6)
  })

  it('原廠沒寫的數字要在畫面上說明（Core Hex 空載電流當 0）', () => {
    const core = MOTOR_SPECS.revCoreHex
    expect(core.freeCurrent).toBe(0)
    expect(core.note).toBeTruthy()
    for (const m of Object.values(MOTOR_SPECS)) if (m.freeCurrent === 0) expect(m.note).toBeTruthy()
  })
})
