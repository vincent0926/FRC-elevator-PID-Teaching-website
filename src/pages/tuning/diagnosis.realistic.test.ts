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
    expect(isDerivativeNoise({ detected: true, voltageRms: 2, feedbackRms: 0.3, positionRms: 0.004, frequency: 5, spans: [], share: 1 }, good)).toBe(false)
  })

  it('kS 設太大：建議值不會變成 0（決策 205）', () => {
    for (const T of [0.001, 0.02]) {
      const g = { ...good, kS: 0.6 }
      const c = run(logOf(g, T), g, T).primary?.change
      expect(c).toMatchObject({ kind: 'gain', param: 'kS' })
      if (c?.kind === 'gain') expect(c.to).toBeGreaterThanOrEqual(0.18 - 1e-9)
    }
  })

  it('資料乾淨、參數都對 → 沒有問題，也沒有看不出來的參數（決策 209）', () => {
    const d = run(logOf())
    expect(d.primary).toBeNull()
    expect(d.unknown).toEqual([])
  })

  it('50 Hz 迴圈的延遲會蓋掉摩擦 → kS 列在看不出來，不能算達標（決策 209）', () => {
    const g = { ...good, kP: (0.4 * (ff.kA + ff.kV * 0.02)) / 0.02 ** 2 }
    const d = run(logOf(g, 0.02), g, 0.02)
    expect(d.primary).toBeNull()
    expect(d.unknown).toContain('kS')
  })

  it('每個前饋參數設錯：不是點名它，就是列在看不出來，不會當成沒事（決策 209）', () => {
    const missed: string[] = []
    for (const T of [0.001, 0.02])
      for (const [k, bad] of [['kS', 0], ['kG', ff.kG * 0.6], ['kV', ff.kV * 0.8], ['kA', 0]] as const) {
        const g = { ...good, kP: T === 0.02 ? (0.4 * (ff.kA + ff.kV * 0.02)) / 0.02 ** 2 : 50, [k]: bad }
        const log = logOf(g, T)
        for (const cut of [false, true]) {
          if (cut) delete log.cols.closedLoopOutput
          const d = run(log, g, T)
          const said = d.issues.flatMap((i) => [i.key, ...(i.alsoAccept ?? [])]) as string[]
          if (!said.includes(k) && !(d.unknown as string[]).includes(k)) missed.push(`${k} ${T} ${cut ? '沒有回授欄位' : ''}`)
        }
      }
    expect(missed).toEqual([])
  })

  it('資料檢查沒過、電壓只有一部分時間來回 → 先叫人放慢，不叫人降 kP（決策 212）', () => {
    const log = logOf()
    // 只有前兩成的時間在抖（像動作太快頂到上下限），後面正常
    const until = log.t[0] + 0.2 * (log.t[log.t.length - 1] - log.t[0])
    for (let i = 0; i < log.t.length; i++)
      if (log.t[i] < until) {
        const swing = Math.sin(2 * Math.PI * 4 * log.t[i])
        log.cols.appliedVolts![i] += 5 * swing
        log.cols.position![i] -= (5 / good.kP) * swing
      }
    delete log.cols.closedLoopOutput
    const p = oscillationBehindRefusal(log, good)
    expect(p?.change).toBeUndefined()
    expect(p?.summary).toContain('先把 Motion Magic 放慢')
  })

  it('50 Hz 的 kP、kD 建議有上限；到上限還衝過頭就叫人放慢，不會一直加（決策 214）', () => {
    const T = 0.02
    const kDMax = (0.35 * ff.kA) / T
    for (const kD of [0, 0.5 * kDMax, kDMax]) {
      const g = { ...good, kP: 10, kD }
      const log = logOf(g, T)
      const seg = diagnose(log, runDataChecks(log, { statorCurrentLimit: m.statorCurrentLimit }), g, mm, { controlPeriod: T }).seg
      // 每次到位都多衝 5 cm 再回來
      for (const mv of seg.moves) for (let i = mv.profileEndIdx; i < Math.min(log.t.length, mv.profileEndIdx + 8); i++) log.cols.position![i] += 0.05 * Math.sign(log.cols.reference![mv.profileEndIdx] - log.cols.reference![mv.startIdx])
      const kd = run(log, g, T).issues.find((i) => i.key === 'kD')
      expect(kd).toBeDefined()
      if (kD === kDMax) expect(kd!.change?.kind).toBe('motionMagic')
      else expect(kd!.change?.kind === 'gain' && kd!.change.to).toBeLessThanOrEqual(kDMax + 0.01)
    }
  })
})
