import { describe, expect, it } from 'vitest'
import { runDataChecks } from '../../core/analysis/checks'
import { diagnose, isDerivativeNoise, oscillationBehindRefusal } from '../../core/analysis/diagnose'
import { computeFeedforward } from '../../core/feedforward'
import { sampleAlignedLog } from '../../core/log/sampleLog'
import { DEFAULT_MECHANISM } from '../../schema/parameterSet'

/** 決策 200–205：從更像真機的假機器人（彈性、背隙、雜訊、限流）找到的問題。合成資料，不是實機 */
const m = DEFAULT_MECHANISM
const ff = computeFeedforward(m)
const mm = { cruiseVelocity: ff.maxVelocity * 0.6, acceleration: Math.min(ff.maxAccelUp * 0.4, (ff.maxVelocity * 0.6) / 0.15) }
const good = { kS: 0.15, kG: ff.kG, kV: ff.kV, kA: ff.kA, kP: 50, kI: 0, kD: 0 }
const logOf = (g = good, T = 0.001) => sampleAlignedLog({ mechanism: m, ff, gains: g, controlPeriod: T, motionMagic: mm })
const run = (log: ReturnType<typeof logOf>, g = good, T = 0.001) => diagnose(log, runDataChecks(log, { statorCurrentLimit: m.statorCurrentLimit }), g, mm, { statorCurrentLimit: m.statorCurrentLimit, controlPeriod: T })

/** 移動時才有、一段一段偏同一邊的晃動（皮帶、鏈條） */
function wobble(log: ReturnType<typeof logOf>, volts: number) {
  let x = 0
  let seed = 7
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1
  for (let i = 0; i < log.t.length; i++) {
    x = 0.8 * x + 0.6 * rand() * 1.73
    if (Math.abs(log.cols.velocity![i]) > 0.02) {
      log.cols.closedLoopOutput![i] += volts * x
      log.cols.appliedVolts![i] += volts * x
    }
  }
  return log
}

describe('更像真機的日誌', () => {
  it('移動時一直晃、參數都對 → 說機構在晃，不怪 kS、kV、kA（決策 202）', () => {
    const d = run(wobble(logOf(), 0.4))
    expect(d.primary?.key).toBe('mechanism')
    expect(d.issues.some((i) => ['kG', 'kS', 'kV', 'kA'].includes(i.key))).toBe(false)
  })

  it('在晃的時候 kG 真的錯很多，還是找得到 kG', () => {
    const g = { ...good, kG: ff.kG * 0.5 }
    expect(run(wobble(logOf(g), 0.4), g).primary?.key).toBe('kG')
  })

  it('電流靠近上限但電壓沒被砍 → 只提醒；真的被砍才算物理限制（決策 204）', () => {
    const near = logOf()
    const hot = near.t.map((_, i) => (i % 8 === 0 ? 1 : 0))
    for (let i = 0; i < near.t.length; i++) if (hot[i]) near.cols.statorCurrent![i] = m.statorCurrentLimit
    const d = run(near)
    expect(d.issues.some((i) => i.key === 'physical')).toBe(false)
    expect(d.notes.some((x) => x.includes('靠近上限'))).toBe(true)

    const cut = logOf()
    for (let i = 0; i < cut.t.length; i++)
      if (hot[i]) {
        cut.cols.statorCurrent![i] = m.statorCurrentLimit
        cut.cols.feedforwardOutput![i] += 1 * Math.sign(cut.cols.appliedVolts![i])
      }
    expect(run(cut).notes.some((x) => x.includes('靠近上限'))).toBe(false)
  })

  it('頂到限制又找不到別的問題 → 一定報物理限制，不會只說「先處理下面的問題」（決策 204）', () => {
    for (const scale of [1.2, 1.5, 1.8]) {
      const fast = { cruiseVelocity: ff.maxVelocity * 0.98, acceleration: ff.maxAccelUp * scale }
      const log = sampleAlignedLog({ mechanism: m, ff, gains: good, controlPeriod: 0.001, motionMagic: fast })
      delete log.cols.closedLoopOutput
      const d = diagnose(log, runDataChecks(log, { statorCurrentLimit: m.statorCurrentLimit }), good, fast, { statorCurrentLimit: m.statorCurrentLimit, controlPeriod: 0.001 })
      if (d.notes.some((x) => x.includes('先處理下面的問題'))) expect(d.issues.length).toBeGreaterThan(0)
      expect(d.primary).not.toBeNull()
    }
  })

  it('電壓在抖、位置沒動、kD 已經是 0 → 不會只叫人降 kD（決策 203）', () => {
    const log = logOf()
    for (let i = 0; i < log.t.length; i++) {
      const j = i % 2 ? 1.2 : -1.2
      log.cols.closedLoopOutput![i] += j
      log.cols.appliedVolts![i] += j
    }
    for (const [kD, text] of [[0, 'kD 已經是 0'], [2, '降 kD']] as const) {
      const issue = oscillationBehindRefusal(log, { ...good, kD })!
      expect(issue.key).toBe('oscillation')
      expect(run(log, { ...good, kD }).primary?.summary).toContain(text)
      if (kD === 0) expect(issue.change).toBeUndefined()
    }
    expect(isDerivativeNoise({ detected: true, voltageRms: 2, feedbackRms: 0.3, positionRms: 0.004, frequency: 5, spans: [] }, good)).toBe(false)
  })

  it('kS 設太大：建議值不會變成 0（決策 205）', () => {
    for (const T of [0.001, 0.02]) {
      const g = { ...good, kS: 0.6 }
      const c = run(logOf(g, T), g, T).primary?.change
      expect(c).toMatchObject({ kind: 'gain', param: 'kS' })
      if (c?.kind === 'gain') expect(c.to).toBeGreaterThanOrEqual(0.18 - 1e-9)
    }
  })
})
