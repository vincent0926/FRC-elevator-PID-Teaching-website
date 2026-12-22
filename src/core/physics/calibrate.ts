import { ols, savitzkyGolayDerivative, savitzkyGolayMatch } from '../analysis/regression'
import { PHASES, segment } from '../analysis/segment'
import type { FeedforwardResult } from '../feedforward'
import type { AlignedLog } from '../log/fieldMap'
import type { ElevatorMechanism } from '../../schema/parameterSet'
import { plantFromMechanism, stepRK4, type PlantParams } from './elevator'
import { t } from '../lang'

/**
 * 模型校正（3F 步驟 9）：讓模擬的電梯跟實機對得上。
 *
 * 1. 參數擬合：實機的輸出電壓 ~ kS·sgn(v) + kG + kV·v + kA·a（a 用 Savitzky-Golay 對速度微分）。
 *    這四個數就是受控體（控制輸入以電壓 [V] 表示，決策 11），分別對應重力＋配重、反電動勢＋齒輪箱效率、等效質量、摩擦。
 * 2. 開迴路重播：把日誌記錄的輸出電壓直接餵給受控體，每一次移動從實測位置、速度出發，
 *    比較模擬和實測的位置。理論模型跟校正後模型都重播一次，吻合度用位置 RMS 誤差表示。
 *
 * 日誌的輸出電壓已經是限流後真正加在馬達上的電壓，重播時不再套電流限制與電池壓降。
 */

export interface PlantFitResult {
  kS: number
  kG: number
  kV: number
  kA: number
  r2: number
  n: number
}

export interface ReplayResult {
  t: Float64Array
  measured: Float64Array
  /** 重播的位置，不在重播視窗內的是 NaN */
  replayed: Float64Array
  /** 位置 RMS 誤差（m） */
  rms: number
  windows: number
}

export interface CalibrationResult {
  fit: PlantFitResult
  kGScale: number
  kVScale: number
  kAScale: number
  friction: number
  theory: ReplayResult
  calibrated: ReplayResult
  /** 吻合度夠高（RMS < 門檻）才標成「已校正模型」 */
  ok: boolean
  problems: string[]
}

/** 位置 RMS 誤差低於這個值才算校正成功 */
export const CALIBRATION_RMS_LIMIT = 0.01

const OFF = PHASES.indexOf('off')

/**
 * prior：理論值。日誌分不出來的部分（速度都一樣時 kS 和 kV、加速段太短時 kA）會往理論值靠；
 * 分得出來時資料的份量大得多，幾乎不影響。
 */
export function fitPlantFromLog(log: AlignedLog, prior?: { kV: number; kA: number }): PlantFitResult | null {
  const { t, cols } = log
  const u = cols.appliedVolts
  const v = cols.velocity
  if (!u || !v || t.length < 20) return null
  const n = t.length
  const acc = savitzkyGolayDerivative(t, v, 0.12)
  const seg = segment(log)
  const supply = cols.supplyVoltage
  const vTh = Math.max(0.02, 0.05 * seg.vScale)
  const use = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    const vmax = supply && Number.isFinite(supply[i]) ? supply[i] : 12
    // 移動中、沒飽和（加減速交界也能用：每一欄都過同一個平滑視窗）
    if (seg.phase[i] === OFF) continue
    if (Math.abs(v[i]) < vTh || !Number.isFinite(u[i]) || Math.abs(u[i]) > vmax - 0.3) continue
    use[i] = 1
  }
  const m = (x: ArrayLike<number>) => savitzkyGolayMatch(t, x, 0.12, use)
  const cols4 = [m(Float64Array.from(v, Math.sign)), m(new Float64Array(n).fill(1)), m(v), acc]
  const y = m(u)
  const all = (k: number) => new Uint8Array(k).fill(1)
  let fit = ols(cols4, y, all(n))
  if (fit && prior) {
    // 用「多一筆觀測」的方式加進去：kS 0.2 ± 0.2 V、kV 理論 ± 15%、kA 理論 ± 50%。
    // 相鄰的樣本誤差是相關的，實際資訊比筆數少，所以雜訊放大 5 倍再算份量
    const sd = 5 * Math.max(fit.sigma, 0.005)
    const p: [number, number, number][] = [[0, 0.2, 0.2], [2, prior.kV, 0.15 * prior.kV], [3, prior.kA, 0.5 * prior.kA]]
    const ext = (c: Float64Array, j: number) => Float64Array.from([...c, ...p.map(([k, , w]) => (k === j ? sd / w : 0))])
    const r = ols(cols4.map(ext), Float64Array.from([...y, ...p.map(([, x, w]) => (x * sd) / w)]), all(n + p.length))
    if (r) fit = { ...r, r2: fit.r2, n: fit.n }
  }
  if (!fit) return null
  return { kS: fit.coef[0], kG: fit.coef[1], kV: fit.coef[2], kA: fit.coef[3], r2: fit.r2, n: fit.n }
}

/** 每一次移動：從軌跡開始前 0.1 s 到到位穩定段結束，用實測的輸出電壓開迴路重播 */
export function replayLog(log: AlignedLog, plant: PlantParams): ReplayResult {
  const { t, cols } = log
  const pos = cols.position!
  const vel = cols.velocity!
  const u = cols.appliedVolts!
  const n = t.length
  const replayed = new Float64Array(n).fill(NaN)
  const seg = segment(log)
  const p: PlantParams = { ...plant, statorCurrentLimit: null, batteryResistance: 0 }
  let se = 0
  let cnt = 0
  let windows = 0
  for (const m of seg.moves) {
    let a = m.startIdx
    while (a > 0 && t[m.startIdx] - t[a - 1] <= 0.1) a--
    const b = m.endIdx
    if (b - a < 5) continue
    windows++
    let s = { pos: pos[a], vel: vel[a] }
    replayed[a] = s.pos
    for (let i = a; i < b; i++) {
      // 日誌 50 Hz：兩筆之間電壓零階保持，物理用 1 ms 步長積分
      const span = t[i + 1] - t[i]
      const steps = Math.max(1, Math.round(span / 0.001))
      const dt = span / steps
      for (let k = 0; k < steps; k++) s = stepRK4(p, s, u[i], dt)
      replayed[i + 1] = s.pos
      const e = s.pos - pos[i + 1]
      se += e * e
      cnt++
    }
  }
  return { t, measured: pos, replayed, rms: cnt ? Math.sqrt(se / cnt) : NaN, windows }
}

export function calibrate(log: AlignedLog, mechanism: ElevatorMechanism, ff: FeedforwardResult): CalibrationResult | null {
  const fit = fitPlantFromLog(log, ff)
  if (!fit) return null
  const problems: string[] = []
  if (fit.r2 < 0.9) problems.push(t(`擬合 R² 只有 ${fit.r2.toFixed(2)}：電壓和速度、加速度的關係不穩定，可能是機構卡住或資料有雜訊。`, `Fit R² is only ${fit.r2.toFixed(2)}: the relationship between voltage, velocity and acceleration is unstable; the mechanism may be binding or the data noisy.`))
  if (!(fit.kV > 0) || !(fit.kA > 0)) problems.push(t('擬合出來的 kV 或 kA 不是正的，這份資料不能拿來校正（加速段太短或都沒在動）。', 'The fitted kV or kA isn’t positive, so this data can’t be used for calibration (acceleration sections too short, or it barely moved).'))
  const kS = Math.max(0, fit.kS)
  const kVScale = fit.kV > 0 ? fit.kV / ff.kV : 1
  const kAScale = fit.kA > 0 ? fit.kA / ff.kA : 1
  const kGScale = ff.kG !== 0 ? fit.kG / ff.kG : 1
  const theory = replayLog(log, plantFromMechanism(mechanism, ff, { realistic: false }))
  const calibrated = replayLog(
    log,
    plantFromMechanism(mechanism, ff, { realistic: true, frictionKs: kS, frictionKsDown: kS, kGScale, kVScale, kAScale, currentLimit: false, batterySag: false }),
  )
  if (!theory.windows) problems.push(t('日誌裡沒有完整的移動，沒辦法重播。', 'The log has no complete moves, so it can’t be replayed.'))
  const ok = problems.length === 0 && calibrated.rms < CALIBRATION_RMS_LIMIT
  if (problems.length === 0 && !ok) problems.push(t(`重播的位置誤差 ${(calibrated.rms * 100).toFixed(1)} cm，超過 ${CALIBRATION_RMS_LIMIT * 100} cm：模型還解釋不了這台電梯（可能有換級、拖鏈等隨高度變化的力）。`, `Replay position error is ${(calibrated.rms * 100).toFixed(1)} cm, over ${CALIBRATION_RMS_LIMIT * 100} cm: the model still can’t explain this elevator (there may be height-dependent forces like stage changes or a drag chain).`))
  return { fit, kGScale, kVScale, kAScale, friction: kS, theory, calibrated, ok, problems }
}
