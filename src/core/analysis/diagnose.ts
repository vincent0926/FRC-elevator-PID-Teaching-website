import type { Slot0Gains } from '../controller/slot0'
import type { AlignedLog } from '../log/fieldMap'
import type { CheckReport } from './checks'
import { ols, savitzkyGolayDerivative, savitzkyGolayMatch, type OlsResult } from './regression'
import { PHASES, segment, spansWhere, type Phase, type Segments } from './segment'
import { t } from '../lang'

/**
 * 步驟 1–2：找問題、給建議。
 *
 * 問題排序（一次只處理最前面那一個）：
 *   物理限制 → 振盪 → 機構問題 → kG → kS → kV → kA → kP → kD
 *
 * 兩種迴歸分開做：
 *   前饋誤差分析  回授輸出 ~ sgn(v_ref) + 1 + v_ref + a_ref   係數就是「前饋還差多少」
 *   機構特性量測  輸出電壓 ~ sgn(v) + 1 + v + a（實際加速度，Savitzky-Golay 微分）  用來判斷機構是否正常
 */

export const ISSUE_ORDER = ['physical', 'oscillation', 'mechanism', 'kG', 'kS', 'kV', 'kA', 'kP', 'kD'] as const
export type IssueKey = (typeof ISSUE_ORDER)[number]

export const ISSUE_LABEL: Record<IssueKey, string> = {
  physical: t('物理限制', 'Physical limit'),
  oscillation: t('振盪', 'Oscillation'),
  mechanism: t('機構問題', 'Mechanism problem'),
  kG: t('kG 不對', 'kG wrong'),
  kS: t('kS 不對（摩擦）', 'kS wrong (friction)'),
  kV: t('kV 不對', 'kV wrong'),
  kA: t('kA 不對', 'kA wrong'),
  kP: t('kP 不夠（到位慢）', 'kP too small (slow to arrive)'),
  kD: t('kD 不夠（到位後超過、晃）', 'kD too small (overshoots and wobbles after arriving)'),
}

export type GainKey = keyof Slot0Gains

export type ParamChange =
  | { kind: 'gain'; param: GainKey; from: number; to: number }
  | { kind: 'motionMagic'; cruiseVelocity: { from: number; to: number }; acceleration: { from: number; to: number } }

export interface Issue {
  key: IssueKey
  /** 一句話結論 */
  summary: string
  /** 支持這個判斷的數字 */
  evidence: string[]
  /** 要看的相位與圖（給引導模式的第二層提示） */
  lookAt: string
  spans: [number, number][]
  change?: ParamChange
  /** 引導模式也算答對的答案（資料分不開是哪一個時） */
  alsoAccept?: IssueKey[]
  /** 沒有參數可改時（機構問題）給檢查清單 */
  checklist?: string[]
}

export interface FfErrorFit {
  /** 前饋還差多少（加到目前的值上） */
  dKs: number
  dKg: number
  dKv: number
  dKa: number
  fit: OlsResult
  /** 各係數標準誤（沒估的是 0） */
  se: Record<FfKey, number>
  /** kS、kG 分得開嗎（有上有下） */
  separable: boolean
  /** 速度幾乎都一樣時 kS 和 kV 分不開：dKs 放「巡航速度下往上往下的合併差值」，dKv = 0 */
  ksKvCombined: boolean
  /** kS、kV 是靠機構特性量測拆開的（準度較差，kS 門檻放寬） */
  splitByPlant: boolean
  /** 加速段太短，沒有估 kA（dKa = 0） */
  noKa: boolean
}

export interface PlantFit {
  kS: number
  kG: number
  kV: number
  kA: number
  fit: OlsResult
}

export interface LogMoveMetrics {
  dir: 1 | -1
  goal: number
  profileEnd: number
  /** 軌跡結束後多久進入容許誤差並不再出去；null = 觀察時間內沒穩定 */
  settlingTime: number | null
  overshoot: number
  finalError: number
}

export interface Oscillation {
  detected: boolean
  /** 高通後輸出電壓的 RMS（V），取最嚴重的視窗 */
  voltageRms: number
  /** 回授輸出高通後的 RMS（V）；日誌沒有回授欄位是 0 */
  feedbackRms: number
  /** 高通後位置的 RMS（m） */
  positionRms: number
  frequency: number
  spans: [number, number][]
  /** 抖動的時間占 Enable 時間的多少（0–1）；真的振盪會一直出現 */
  share: number
}

export interface DiagnoseOptions {
  /** 閉迴路週期（s）：TalonFX 0.001、roboRIO 0.02 */
  controlPeriod?: number
  /** 到位容許誤差（m） */
  tolerance?: number
  statorCurrentLimit?: number
  /** 機構：手臂的重力項是 kG·cos θ，位置單位是 rad（畫面顯示度） */
  mechanism?: Mechanism
}

export type Mechanism = 'elevator' | 'arm'

/** 位置、速度、加速度的顯示格式（電梯 cm、m/s；手臂 °、°/s） */
export interface UnitFmt {
  pos: (x: number) => string
  vel: (x: number) => string
  acc: (x: number) => string
  velUnit: string
  accUnit: string
}

const R2D = 180 / Math.PI
export function unitFmt(mech: Mechanism = 'elevator'): UnitFmt {
  return mech === 'arm'
    ? { pos: (x) => `${(x * R2D).toFixed(1)}°`, vel: (x) => `${(x * R2D).toFixed(0)} °/s`, acc: (x) => `${(x * R2D).toFixed(0)} °/s²`, velUnit: 'rad/s', accUnit: 'rad/s²' }
    : { pos: (x) => `${(x * 100).toFixed(1)} cm`, vel: (x) => `${x.toFixed(2)} m/s`, acc: (x) => `${x.toFixed(1)} m/s²`, velUnit: 'm/s', accUnit: 'm/s²' }
}

/**
 * 重力項的欄位：電梯是 1（kG 是常數）；手臂是 cos θ。
 * 前饋誤差分析用參考角度（跟控制器算前饋一樣），機構特性量測用實際角度。
 */
export function gravityColumn(log: AlignedLog, mech: Mechanism = 'elevator', which: 'reference' | 'position' = 'reference'): Float64Array {
  const n = log.t.length
  const th = which === 'reference' ? (log.cols.reference ?? log.cols.position) : log.cols.position
  if (mech !== 'arm' || !th) return new Float64Array(n).fill(1)
  return Float64Array.from(th, (x) => (Number.isFinite(x) ? Math.cos(x) : NaN))
}

export interface Diagnosis {
  /** 這份日誌的證據不夠，看不出對不對的參數（決策 208） */
  unknown: ('kS' | 'kG' | 'kV' | 'kA' | 'kP')[]
  issues: Issue[]
  primary: Issue | null
  seg: Segments
  ffError: FfErrorFit | null
  plant: PlantFit | null
  oscillation: Oscillation
  moves: LogMoveMetrics[]
  notes: string[]
}

const PI = Object.fromEntries(PHASES.map((p, i) => [p, i])) as Record<Phase, number>
const isMoving = (ph: number) => ph === PI.accel || ph === PI.cruise || ph === PI.decel

/** 3 位有效數字，畫面與輸出都用這個精度 */
export function round3(x: number): number {
  if (!Number.isFinite(x) || x === 0) return 0
  const d = Math.pow(10, 2 - Math.floor(Math.log10(Math.abs(x))))
  return Math.round(x * d) / d
}

const V = (x: number) => `${x >= 0 ? '+' : ''}${x.toFixed(2)} V`

/** 把整條訊號往後移 k 格（可以是半格，用線性內插） */
function delayed(x: Float64Array, k: number): Float64Array {
  if (k === 0) return x
  const n = x.length
  return Float64Array.from(x, (_, i) => {
    const p = Math.min(n - 1, Math.max(0, i - k))
    const a = Math.floor(p)
    const f = p - a
    return f === 0 ? x[a] : x[a] * (1 - f) + x[a + 1] * f
  })
}

/**
 * 日誌沒有回授欄位時，輸出電壓裡「不是跟著參考軌跡走」的部分，用來看有沒有振盪（決策 206）。
 * 輸出電壓會比軌跡晚半格到兩格（CAN 各自更新、roboRIO 迴圈的延遲），各試一次取殘差最小的。
 * 不拿來當回授：kP 太小造成的真的落後也會被當成延遲扣掉。
 */
function notFollowing(log: AlignedLog, seg: Segments, g: Float64Array): Float64Array | null {
  const u = log.cols.appliedVolts!
  const use = Uint8Array.from(seg.phase, (p) => (p === PI.off ? 0 : 1))
  const sgn = Float64Array.from(seg.vref, Math.sign)
  let left: Float64Array | null = null
  let least = Infinity
  for (const k of [0, 0.5, 1, 1.5, 2, -0.5, -1]) {
    const cols = [sgn, g, seg.vref, seg.aref].map((x) => delayed(x, k))
    const fit = ols(cols, u, use)
    if (!fit) continue
    // 要明顯比較好才改，不然維持不移
    if (fit.sigma < least * (k === 0 ? 1 : 0.95)) {
      least = fit.sigma
      left = Float64Array.from(u, (v, i) => v - cols.reduce((sum, c, j) => sum + c[i] * fit.coef[j], 0))
    }
  }
  return left
}

/**
 * 回授輸出（P+I+D）。有記錄就直接用；否則用輸出電壓減前饋欄位；
 * 兩個都沒有時用目前參數算前饋再相減（不準，會提醒）。
 */
export function feedbackSignal(log: AlignedLog, seg: Segments, gains: Slot0Gains, mech: Mechanism = 'elevator'): { fb: Float64Array; source: 'logged' | 'ffColumn' | 'computed' } {
  const c = log.cols
  const g = gravityColumn(log, mech)
  if (c.closedLoopOutput) return { fb: c.closedLoopOutput, source: 'logged' }
  const u = c.appliedVolts!
  const ff = c.feedforwardOutput ?? Float64Array.from(u, (_, i) => gains.kS * Math.sign(seg.vref[i]) + gains.kG * g[i] + gains.kV * seg.vref[i] + gains.kA * seg.aref[i])
  const fb = Float64Array.from(u, (v, i) => v - ff[i])
  if (c.feedforwardOutput) return { fb, source: 'ffColumn' }
  return { fb, source: 'computed' }
}

/** 條件數超過這個值就當作欄位分不開 */
export const COND_LIMIT = 1e3

export type FfKey = 'kS' | 'kG' | 'kV' | 'kA'

/** 解釋不了的回授超過這麼多伏，而且連續幾格偏同一邊，就是機構在晃（決策 202）。模擬：不晃的 0.10 V 以下，會晃的 0.22 V 以上 */
const WOBBLE_VOLTS = 0.15

/**
 * 迴歸解釋不了的回授有多大、是不是連續幾格都偏同一邊。
 * 皮帶、鏈條有彈性時每次起步都會晃，回授跟著晃，會被迴歸當成 kS、kV 錯。
 * 感測雜訊每一格都不一樣（rho 接近 0），不算晃。
 */
export function residualWobble(r: Float64Array, use: Uint8Array): { sigma: number; rho: number } {
  let s2 = 0
  let n = 0
  let c = 0
  let m = 0
  for (let i = 0; i < r.length; i++) {
    if (!use[i] || !Number.isFinite(r[i])) continue
    s2 += r[i] * r[i]
    n++
    if (i > 0 && use[i - 1] && Number.isFinite(r[i - 1])) {
      c += r[i] * r[i - 1]
      m++
    }
  }
  if (n < 30 || m < 20 || s2 === 0) return { sigma: 0, rho: 0 }
  s2 /= n
  return { sigma: Math.sqrt(s2), rho: c / m / s2 }
}

/**
 * 前饋形式的迴歸 y ~ kS·sgn + kG + kV·v + kA·a，欄位依資料能分辨多少自動減少：
 *   只有一個方向 → 拿掉 sgn（kS 併入 kG）
 *   加速樣本太少 → 拿掉 a
 *   速度幾乎都一樣（sgn 和 v 共線）→ 拿掉 v，sgn 的係數是巡航速度下的合併值
 * transform 讓前饋誤差分析可以先把欄位過閉迴路濾波。
 */
export function adaptiveFfFit(
  y: ArrayLike<number>,
  use: Uint8Array,
  x: { sgn: Float64Array; v: Float64Array; a: Float64Array; ones: Float64Array },
  opt: { separable: boolean; enoughAccel: boolean; transform?: (c: Float64Array) => Float64Array },
): { coef: Record<FfKey, number>; se: Record<FfKey, number>; fit: OlsResult; ksKvCombined: boolean; noKa: boolean } | null {
  const tf = opt.transform ?? ((c: Float64Array) => c)
  const cache = new Map<FfKey, Float64Array>()
  const col = (k: FfKey) => {
    if (!cache.has(k)) cache.set(k, tf(k === 'kS' ? x.sgn : k === 'kG' ? x.ones : k === 'kV' ? x.v : x.a))
    return cache.get(k)!
  }
  const tryFit = (keys: FfKey[]) => {
    const f = ols(keys.map(col), y, use)
    return f ? { keys, f } : null
  }
  const keys: FfKey[] = ['kG']
  if (opt.separable) keys.push('kS')
  keys.push('kV')
  if (opt.enoughAccel) keys.push('kA')
  let r = tryFit(keys)
  let noKa = !opt.enoughAccel
  if ((!r || r.f.cond > COND_LIMIT) && keys.includes('kA')) {
    const r2 = tryFit(keys.filter((k) => k !== 'kA'))
    if (r2 && (!r || r2.f.cond < r.f.cond / 10)) {
      r = r2
      noKa = true
    }
  }
  let combined = false
  if ((!r || r.f.cond > COND_LIMIT) && opt.separable) {
    const r3 = tryFit((r ? r.keys : keys).filter((k) => k !== 'kV'))
    if (r3) {
      r = r3
      combined = true
    }
  }
  if (!r) return null
  const coef = { kS: 0, kG: 0, kV: 0, kA: 0 }
  const se = { kS: 0, kG: 0, kV: 0, kA: 0 }
  const res = r
  res.keys.forEach((k, j) => {
    coef[k] = res.f.coef[j]
    se[k] = res.f.se[j]
  })
  return { coef, se, fit: res.f, ksKvCombined: combined, noKa: noKa || !res.keys.includes('kA') }
}

/**
 * 從日誌推回機器人上當時的參數：前饋欄位對參考速度、加速度迴歸（應該幾乎完全吻合），
 * 回授欄位對誤差與誤差變化率迴歸得到 kP、kD。
 * 推不準的改用 fallback（使用者選的參數組），並列在 fromFallback：
 *   前饋很準時誤差只剩雜訊 → kP、kD；速度都一樣 → kS；加速段太短 → kA。
 * 欄位不夠時回傳 null，改讓使用者選。
 */
export function estimateRobotGains(
  log: AlignedLog,
  fallback: Pick<Slot0Gains, 'kS' | 'kA' | 'kP' | 'kD'>,
  seg?: Segments,
  mech: Mechanism = 'elevator',
): { gains: Slot0Gains; r2: number; feedbackReliable: boolean; fromFallback: GainKey[] } | null {
  const c = log.cols
  if (!c.feedforwardOutput || !c.closedLoopOutput || !c.reference || !c.position || !c.velocity) return null
  const s = seg ?? segment(log)
  const n = log.t.length
  const use = new Uint8Array(n)
  let up = 0
  let down = 0
  for (let i = 0; i < n; i++) {
    const ph = s.phase[i]
    if (ph === PI.off || ph === PI.transition) continue
    use[i] = 1
    if (s.vref[i] > 0) up++
    else if (s.vref[i] < 0) down++
  }
  const sgn = Float64Array.from(s.vref, Math.sign)
  const ones = gravityColumn(log, mech)
  let nAcc = 0
  for (let i = 0; i < n; i++) if (use[i] && (s.phase[i] === PI.accel || s.phase[i] === PI.decel)) nAcc++
  const ff = adaptiveFfFit(c.feedforwardOutput, use, { sgn, v: s.vref, a: s.aref, ones }, { separable: up > 10 && down > 10, enoughAccel: nAcc >= 6 })
  if (!ff) return null
  let { kS, kV, kA } = ff.coef
  const kG = ff.coef.kG
  // 速度都一樣時分不出 kS 和 kV：kS 用使用者選的參數組，kV 由合併值反推
  if (ff.ksKvCombined) {
    kS = fallback.kS
    kV = (ff.coef.kS - kS) / Math.max(s.vScale, 1e-3)
  }
  if (ff.noKa) kA = fallback.kA

  const e = Float64Array.from(c.reference, (r, i) => r - c.position![i])
  const eDot = Float64Array.from(s.vref, (v, i) => v - c.velocity![i])
  const fbFit = ols([e, eDot], c.closedLoopOutput, use)
  // 回授要大到蓋過雜訊（> 0.1 V）才推得準
  let yy = 0
  let ee = 0
  let ey = 0
  let cnt = 0
  for (let i = 0; i < n; i++) {
    const y = c.closedLoopOutput[i]
    if (!use[i] || !Number.isFinite(y) || !Number.isFinite(e[i])) continue
    yy += y * y
    ee += e[i] * e[i]
    ey += e[i] * y
    cnt++
  }
  const fbRms = Math.sqrt(yy / Math.max(1, cnt))
  const feedbackReliable = !!fbFit && fbFit.r2 > 0.8 && fbRms > 0.1 && fbFit.coef[0] > 0
  let kP = fbFit?.coef[0] ?? 0
  let kD = fbFit?.coef[1] ?? 0
  // kP 很大時誤差只有一兩公釐，跟位置雜訊差不多：正常迴歸會把 kP 估小、把差的算成 kD。
  // 參數組裡沒有 kD、光用誤差就解釋得了回授時，反過來用誤差對回授迴歸（雜訊在誤差那一邊，這樣才不會偏）
  if (fallback.kD === 0 && ey > 0 && (ey * ey) / (ee * yy) > 0.7) {
    kP = yy / ey
    kD = 0
  }
  const clean = (x: number) => (Number.isFinite(x) ? round3(x) : 0)
  return {
    gains: {
      kS: Math.max(0, clean(kS)),
      kG: clean(kG),
      kV: clean(kV),
      kA: Math.max(0, clean(kA)),
      kP: feedbackReliable ? clean(kP) : fallback.kP,
      kI: 0,
      kD: feedbackReliable ? Math.max(0, clean(kD)) : fallback.kD,
    },
    r2: ff.fit.r2,
    feedbackReliable,
    fromFallback: [
      ...(ff.ksKvCombined ? (['kS'] as const) : []),
      ...(ff.noKa ? (['kA'] as const) : []),
      ...(feedbackReliable ? [] : (['kP', 'kD'] as const)),
    ],
  }
}

/**
 * 閉迴路對前饋誤差的反應。前饋差 Δff 時，誤差 e 滿足
 *   kA·ë + (kV + kD)·ė + kP·e = Δff
 * 回授輸出 = kP·e + kD·ė = H(s)·Δff，穩態 H = 1，但加減速時會落後。
 * 迴歸前先把每個自變數都過一次 H(s)，加減速段的資料才能拿來用（kA、以及分開 kS 和 kV）。
 * 1 ms 子步；回授依控制週期零階保持（roboRIO 20 ms 的延遲會讓加減速段落後更多）；未 Enable 時狀態歸零。
 */
export function closedLoopFilter(
  t: Float64Array,
  x: Float64Array,
  g: Pick<Slot0Gains, 'kA' | 'kV' | 'kP' | 'kD'>,
  enabled?: (i: number) => boolean,
  controlPeriod = 0.001,
): Float64Array {
  const n = x.length
  const out = new Float64Array(n)
  const kA = Math.max(g.kA, 1e-4)
  const kV = Math.max(g.kV, 0)
  const kP = Math.max(g.kP, 0)
  const h = 0.001
  const every = Math.max(1, Math.round(controlPeriod / h))
  let e = 0
  let ed = 0
  let held = 0
  let tick = 0
  for (let i = 0; i < n; i++) {
    if (enabled && !enabled(i)) {
      e = 0
      ed = 0
      held = 0
      out[i] = 0
      continue
    }
    out[i] = held
    if (i + 1 < n) {
      const steps = Math.max(1, Math.min(200, Math.round((t[i + 1] - t[i]) / h)))
      const u = Number.isFinite(x[i]) ? x[i] : 0
      for (let k = 0; k < steps; k++) {
        // 控制器每 controlPeriod 算一次回授，中間維持（零階保持），跟模擬器與實機一樣
        if (tick++ % every === 0) held = kP * e + g.kD * ed
        // 先更新速度再更新位置；kV 項用隱式，kA 很小（kV·h/kA > 2）時才不會發散
        ed = (ed + (h * (u - held)) / kA) / (1 + (h * kV) / kA)
        e += h * ed
      }
    }
  }
  return out
}

function movingMean(x: Float64Array, half: number): Float64Array {
  const n = x.length
  const out = new Float64Array(n)
  let s = 0
  let c = 0
  let lo = 0
  let hi = -1
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - half)
    const b = Math.min(n - 1, i + half)
    while (hi < b) {
      hi++
      if (Number.isFinite(x[hi])) {
        s += x[hi]
        c++
      }
    }
    while (lo < a) {
      if (Number.isFinite(x[lo])) {
        s -= x[lo]
        c--
      }
      lo++
    }
    out[i] = c ? s / c : 0
  }
  return out
}

/**
 * 振盪：輸出電壓減掉 0.4 s 移動平均（高通），在 1 s 視窗內看 RMS 與過零次數（有遲滯）。
 * 軌跡的加減速切換只會造成一兩次過零，來回抖才會有很多次。
 */
export function detectOscillation(log: AlignedLog, seg: Segments, mech: Mechanism = 'elevator'): Oscillation {
  const { t, cols } = log
  const u = cols.appliedVolts
  const n = t.length
  const none: Oscillation = { detected: false, voltageRms: 0, feedbackRms: 0, positionRms: 0, frequency: 0, spans: [], share: 0 }
  if (!u || n < 20) return none
  const dt = (t[n - 1] - t[0]) / (n - 1)
  const hp = (x: Float64Array) => {
    const m = movingMean(x, Math.max(2, Math.round(0.2 / dt)))
    return Float64Array.from(x, (v, i) => v - m[i])
  }
  const hu = hp(u)
  // 有回授欄位時，回授自己也要來回抖才算：短距離來回移動時，前饋的加減速電壓就會過零很多次（決策 184、203）
  // 沒有回授欄位就扣掉「跟著軌跡走」的電壓，剩下的才是回授在動
  const own = cols.closedLoopOutput ?? notFollowing(log, seg, gravityColumn(log, mech))
  const hf = own ? hp(own) : null
  const share = cols.closedLoopOutput ? 0.4 : 0.45
  const err = cols.reference && cols.position ? hp(Float64Array.from(cols.reference, (r, i) => r - cols.position![i])) : null
  const w = Math.max(10, Math.round(1 / dt))
  const flag = new Uint8Array(n)
  let worstRms = 0
  let worstPos = 0
  let worstFb = 0
  let worstFreq = 0
  for (let s = 0; s + w <= n; s += Math.max(1, Math.floor(w / 4))) {
    let sq = 0
    let psq = 0
    let fsq = 0
    let valid = 0
    for (let i = s; i < s + w; i++) {
      if (seg.phase[i] === PI.off || !Number.isFinite(hu[i])) continue
      valid++
      sq += hu[i] * hu[i]
      if (err) psq += err[i] * err[i]
      if (hf && Number.isFinite(hf[i])) fsq += hf[i] * hf[i]
    }
    if (valid < w * 0.8) continue
    const rms = Math.sqrt(sq / valid)
    // 門檻跟著 RMS 走：加減速或飽和讓 RMS 很大時，零點附近的小雜訊不能算來回（決策 194）
    const crossings = (x: Float64Array, hyst: number) => {
      let c = 0
      let state = 0
      for (let i = s; i < s + w; i++) {
        if (seg.phase[i] === PI.off || !Number.isFinite(x[i])) continue
        const st = x[i] > hyst ? 1 : x[i] < -hyst ? -1 : state
        if (state !== 0 && st !== state) c++
        state = st
      }
      return c
    }
    const cross = crossings(hu, Math.max(0.1, 0.4 * rms))
    const frms = Math.sqrt(fsq / valid)
    const freq = cross / 2 / (w * dt)
    // 至少 3 個完整週期、RMS 夠大
    if (cross >= 6 && rms > 0.15 && (!hf || (frms > Math.max(0.1, share * rms) && crossings(hf, 0.4 * frms) >= 6))) {
      for (let i = s; i < s + w; i++) flag[i] = 1
      if (rms > worstRms) {
        worstRms = rms
        worstFb = hf ? frms : 0
        worstPos = err ? Math.sqrt(psq / valid) : 0
        worstFreq = freq
      }
    }
  }
  const spans = spansWhere(t, (i) => flag[i] === 1)
  let live = 0
  let flagged = 0
  for (let i = 0; i < n; i++) {
    if (seg.phase[i] === PI.off) continue
    live++
    if (flag[i]) flagged++
  }
  return { detected: spans.length > 0, voltageRms: worstRms, feedbackRms: worstFb, positionRms: worstPos, frequency: worstFreq, spans, share: live ? flagged / live : 0 }
}

/** 每次移動的到位指標（用日誌的目標與實際位置算）。 */
export function moveMetrics(log: AlignedLog, seg: Segments, tolerance: number): LogMoveMetrics[] {
  const { t, cols } = log
  const pos = cols.position!
  const out: LogMoveMetrics[] = []
  for (let k = 0; k < seg.moves.length; k++) {
    const m = seg.moves[k]
    const nextStart = k + 1 < seg.moves.length ? seg.moves[k + 1].startIdx : t.length
    // 最多看軌跡結束後 1.5 s
    let endIdx = m.profileEndIdx
    while (endIdx + 1 < nextStart && seg.phase[endIdx + 1] !== PI.off && t[endIdx + 1] - m.profileEnd <= 1.5) endIdx++
    if (t[endIdx] - m.profileEnd < 0.3) continue // 觀察時間太短，不算
    let overshoot = 0
    let lastOutside = -1
    for (let i = m.profileEndIdx; i <= endIdx; i++) {
      overshoot = Math.max(overshoot, (pos[i] - m.goal) * m.dir)
      if (Math.abs(pos[i] - m.goal) > tolerance) lastOutside = i
    }
    const finalError = Math.abs(pos[endIdx] - m.goal)
    out.push({
      dir: m.dir,
      goal: m.goal,
      profileEnd: m.profileEnd,
      settlingTime: finalError > tolerance ? null : lastOutside < 0 ? 0 : t[Math.min(endIdx, lastOutside + 1)] - m.profileEnd,
      overshoot: Math.max(0, overshoot),
      finalError,
    })
  }
  return out
}

function median(xs: number[]): number {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)]
}

/** 臨界阻尼附近的 kD：電梯近似 kA·s² + (kV + kD)·s + kP，取阻尼比 0.7 */
export function suggestedKd(g: Slot0Gains, zeta = 0.7): number {
  return Math.max(0, 2 * zeta * Math.sqrt(Math.max(0, g.kA * g.kP)) - g.kV)
}

/**
 * 電壓抖得很兇、位置卻幾乎沒動：抖動不是來自位置誤差（kP），也不會是 kI（積分不會抖這麼快），
 * 只剩 kD 乘上速度雜訊。真的振盪時 kP × 位置振幅 跟電壓振幅差不多；kD 放大雜訊時前者小很多。
 * 有回授欄位時跟回授比，不跟輸出電壓比：短距離來回移動時，輸出電壓裡有前饋的加減速（決策 203）。
 * 不看 kD 本身：TalonFX 用 1 kHz 的速度算 D，日誌 50 Hz 的速度看不到那些雜訊，kD 常常推不回來。
 */
export function isDerivativeNoise(osc: Oscillation, gains: Slot0Gains): boolean {
  // kP = 0 時乘積一定是 0，只有真的有 kD 才算 kD 放大雜訊
  return osc.voltageRms > 0 && (gains.kP > 0 || gains.kD > 0) && gains.kP * osc.positionRms < 0.3 * (osc.feedbackRms || osc.voltageRms)
}

/** 抖動的時間少於這個比例，多半是短距離移動或頂到限制，不是振盪（決策 211） */
const SPARSE_OSC = 0.06

/** 抖得不夠久，分不出是 kP 太大還是動作太快：兩種情況都先放慢重錄，不叫人降 kP（決策 211） */
const UNSURE_OSC = () => ({
  summary: t('電壓有一部分時間來回打到上下限：可能是動作太快，也可能是 kP 太大在振盪，這份日誌分不出來。先把 Motion Magic 放慢再錄一次；放慢之後還是一直抖，才降 kP。', 'Part of the time the voltage swings between the limits: the move may be too fast, or kP may be too big and causing oscillation; this log can’t tell which. Slow down Motion Magic and record again first. Only lower kP if it still keeps jittering afterwards.'),
  lookAt: t('電壓圖與位置圖：停住的時候還在抖，比較像 kP 太大；只有移動時才來回，比較像動作太快。', 'Voltage and position charts: jitter while stopped points to too much kP; swinging only while moving points to moves that are too fast.'),
  checklist: [
    t('Motion Magic 的速度、加速度先放慢到七成，再錄一次', 'Slow Motion Magic velocity and acceleration to about 70%, then record again'),
    t('讓機構停在定點：停住還一直抖，就是 kP 太大，把 kP 減半', 'Hold the mechanism still: if it keeps jittering while stopped, kP is too big; halve kP'),
    t('照範例程式記錄 ClosedLoopOutput，下次就分得出來', 'Log ClosedLoopOutput like the example code, so the next log can tell'),
  ],
  change: undefined,
})

function oscillationIssue(osc: Oscillation, gains: Slot0Gains, kPFactor: number, u: UnitFmt): Issue {
  const evidence = [t(`高通後輸出電壓 RMS ${osc.voltageRms.toFixed(2)} V，約 ${osc.frequency.toFixed(1)} Hz`, `High-passed output voltage RMS ${osc.voltageRms.toFixed(2)} V, about ${osc.frequency.toFixed(1)} Hz`), t(`位置來回約 ±${u.pos(osc.positionRms * Math.SQRT2)}`, `Position swings about ±${u.pos(osc.positionRms * Math.SQRT2)}`)]
  if (isDerivativeNoise(osc, gains)) {
    return {
      key: 'oscillation',
      summary: gains.kD > 0
        ? t('輸出電壓一直抖，但位置幾乎沒動：不是 kP 造成的振盪，是 kD 把速度量測的雜訊放大了。降 kD，不要降 kP。', 'Output voltage keeps jittering but the position barely moves: this isn’t oscillation from kP, it’s kD amplifying velocity measurement noise. Lower kD, not kP.')
        : t('輸出電壓一直抖，但位置幾乎沒動：不像 kP 造成的振盪。先看機器人上的 kD：不是 0 的話，是 kD 放大了速度雜訊，把它降下來。kD 已經是 0，就檢查鍊條、皮帶有沒有鬆，再把 Motion Magic 放慢重錄。', 'Output voltage keeps jittering but the position barely moves: this doesn’t look like oscillation from kP. Check kD on the robot first: if it isn’t 0, it’s amplifying velocity noise, so lower it. If kD is already 0, check for loose chain or belt, then slow Motion Magic down and re-record.'),
      evidence: [
        ...evidence,
        t(`kP × 位置振幅只有 ${(gains.kP * osc.positionRms).toFixed(2)} V，解釋不了電壓的抖動`, `kP × position amplitude is only ${(gains.kP * osc.positionRms).toFixed(2)} V, which can’t explain the voltage jitter`),
        gains.kD > 0 ? t(`目前 kD = ${gains.kD.toFixed(2)}`, `Current kD = ${gains.kD.toFixed(2)}`) : t('日誌看不出目前的 kD（TalonFX 用 1 kHz 的速度算 D）：機器人上的 kD 不是 0 的話，改成 0 或原本的三分之一以下', 'The log doesn’t show the current kD (the TalonFX computes D from 1 kHz velocity): if the robot’s kD isn’t 0, set it to 0 or below a third of what it was'),
      ],
      lookAt: t('電壓圖：到位後回授輸出（紅線）是不是一條很粗的毛線？位置圖卻幾乎是平的？', 'Voltage chart: after arrival, is the feedback output (red line) a thick fuzzy band while the position chart is almost flat?'),
      spans: osc.spans,
      change: gains.kD > 0 ? { kind: 'gain', param: 'kD', from: gains.kD, to: round3(Math.min(gains.kD * 0.3, Math.max(0, suggestedKd(gains)) || gains.kD * 0.1)) } : undefined,
    }
  }
  return {
    key: 'oscillation',
    summary: t('輸出電壓來回抖。振盪會污染後面所有的分析，先把它壓下來。', 'Output voltage swings back and forth. Oscillation contaminates every later analysis, so get it under control first.'),
    evidence,
    lookAt: t('電壓圖與位置圖：放大看有沒有一直來回的鋸齒，特別是靜止保持和到位穩定的時候。', 'Voltage and position charts: zoom in for a sawtooth that keeps going back and forth, especially while holding still and settling.'),
    spans: osc.spans,
    change: { kind: 'gain', param: 'kP', from: gains.kP, to: round3(gains.kP * kPFactor) },
  }
}

const GAIN_KEYS = ['kS', 'kG', 'kV', 'kA'] as const

/** 建議往上改還是往下改；沒有數字的（分不出 kS、kV）回傳 0 */
const direction = (i: Issue) => (i.change?.kind === 'gain' ? Math.sign(i.change.to - i.change.from) : 0)

/**
 * 診斷。前饋參數的結論要禁得起檢查：把 Enable 的時間切成三段，輪流拿掉一段重算，
 * 三次都是同一個結論才說，不然改列「看不出來」（決策 209）。
 */
export function diagnose(log: AlignedLog, checks: CheckReport, gains: Slot0Gains, motionMagic: { cruiseVelocity: number; acceleration: number }, opt: DiagnoseOptions = {}): Diagnosis {
  const d = diagnoseOnce(log, checks, gains, motionMagic, opt)
  const claims = d.issues.filter((i) => (GAIN_KEYS as readonly string[]).includes(i.key))
  // 移動次數太少時，拿掉一段就不夠算了
  if (!claims.length || d.moves.length < 9) return d
  const n = log.t.length
  const en = log.cols.enabled ?? new Float64Array(n).fill(1)
  const live: number[] = []
  for (let i = 0; i < n; i++) if (en[i] === 1) live.push(i)
  const again = [0, 1, 2].map((k) => {
    const part = Float64Array.from(en)
    for (let j = Math.floor((k * live.length) / 3); j < Math.floor(((k + 1) * live.length) / 3); j++) part[live[j]] = 0
    return diagnoseOnce({ ...log, cols: { ...log.cols, enabled: part } }, checks, gains, motionMagic, opt)
  })
  const shaky = claims.filter((c) => {
    const names = [c.key, ...(c.alsoAccept ?? [])]
    return again.filter((a) => a.issues.some((i) => [i.key, ...(i.alsoAccept ?? [])].some((x) => names.includes(x)) && (direction(i) === direction(c) || !direction(i) || !direction(c)))).length < again.length
  })
  if (!shaky.length) return d
  const issues = d.issues.filter((i) => !shaky.includes(i))
  const unknown = [...new Set([...d.unknown, ...shaky.flatMap((i) => [i.key, ...(i.alsoAccept ?? [])] as Diagnosis['unknown'])])]
  return { ...d, issues, primary: issues[0] ?? null, unknown }
}

function diagnoseOnce(log: AlignedLog, checks: CheckReport, gains: Slot0Gains, motionMagic: { cruiseVelocity: number; acceleration: number }, opt: DiagnoseOptions = {}): Diagnosis {
  const mech = opt.mechanism ?? 'elevator'
  const arm = mech === 'arm'
  const uf = unitFmt(mech)
  const tol = opt.tolerance ?? (arm ? Math.PI / 180 : 0.01)
  const { t: time, cols } = log
  const n = time.length
  const seg = segment(log)
  const notes: string[] = []
  const issues: Issue[] = []
  const osc = detectOscillation(log, seg, mech)
  const moves = moveMetrics(log, seg, tol)
  const { fb, source } = feedbackSignal(log, seg, gains, mech)
  if (source === 'computed') notes.push(t('日誌裡沒有回授輸出或前饋欄位，回授是用「輸出電壓 − 目前參數算的前饋」估的，參數選錯結果就會錯。建議照範例程式記錄 ClosedLoopOutput。', 'The log has no feedback output or feedforward field, so feedback is estimated as “output voltage − feedforward from the current gains”; pick the wrong gains and the result is wrong. Log ClosedLoopOutput like the example code.'))
  if (source === 'ffColumn') notes.push(t('日誌裡沒有回授輸出欄位，改用「輸出電壓 − 前饋欄位」。飽和時會不準。', 'The log has no feedback output field, so it uses “output voltage − feedforward field” instead. Inaccurate when saturated.'))

  // 飽和或限流的樣本不拿來迴歸：那時候輸出不是控制器想要的值
  const sat = new Uint8Array(n)
  const u = cols.appliedVolts
  const supply = cols.supplyVoltage
  const cur = cols.statorCurrent
  for (let i = 0; i < n; i++) {
    if (u && Math.abs(u[i]) >= (supply && Number.isFinite(supply[i]) ? supply[i] : 12) - 0.3) sat[i] = 1
    if (cur && opt.statorCurrentLimit && Math.abs(cur[i]) >= opt.statorCurrentLimit * 0.95) sat[i] = 1
  }

  // 重力欄位：電梯是 1；手臂是 cos θ（前饋誤差用參考角度，機構特性用實際角度）
  const ones = gravityColumn(log, mech, 'reference')
  const onesActual = gravityColumn(log, mech, 'position')
  const on = (i: number) => seg.phase[i] !== PI.off
  const inOsc = (i: number) => osc.spans.some(([a, b]) => time[i] >= a && time[i] <= b)

  const period = opt.controlPeriod ?? 0.001
  const slow = period >= 0.01
  const step = median(Array.from({ length: Math.max(1, n - 1) }, (_, i) => (time[i + 1] ?? time[i]) - time[i]))

  // ---------- 機構特性量測 ----------
  // 用實際速度與加速度（Savitzky-Golay 微分）
  let plant: PlantFit | null = null
  const vel = cols.velocity
  if (u && vel) {
    const acc = savitzkyGolayDerivative(time, vel, 0.12)
    // kS、kG、kV：避開相位交界，參考加速度在那裡跳，平滑後的實際加速度會糊
    const useB = new Uint8Array(n)
    const moving = new Uint8Array(n)
    const vTh = Math.max(0.02, 0.05 * seg.vScale)
    for (let i = 0; i < n; i++) {
      if (!on(i) || sat[i] || inOsc(i) || !(Math.abs(vel[i]) > vTh) || !Number.isFinite(onesActual[i])) continue
      moving[i] = 1
      if (seg.phase[i] !== PI.transition && Number.isFinite(acc[i])) useB[i] = 1
    }
    const sv = Float64Array.from(vel, Math.sign)
    let fitB = ols([sv, onesActual, vel, acc], u, useB)
    // 電壓和速度常差一格：50 Hz 閉迴路記到的電壓是「這一格才開始送」的；CAN 訊號各自更新，也會有一個比較舊。
    // 差一格會把 kS、kV、kA 拆錯，前後各試一格（50 Hz 時兩種延遲會加在一起，往前多試一格），取殘差小的（決策 193）
    // 日誌常常看不出到底差多少（半格的 kS 就差 0.05 V、kA 差兩成），所以把「差不多一樣好」的幾種都算過，
    // 它們的差距算進 kS、kV、kA 的誤差（決策 201）
    let uFit = u
    const tries: { fit: OlsResult; u: Float64Array }[] = fitB ? [{ fit: fitB, u: u }] : []
    for (const k of slow ? [-1, -0.5, -1.5, -2, 0.5, 1] : [-1, -0.5, 0.5, 1]) {
      const [lo, hi] = [Math.floor(k), Math.ceil(k)]
      const near = (i: number, d: number) => i + d >= 0 && i + d < n && Math.abs(time[i + d] - time[i]) < (Math.abs(d) + 0.5) * step && !sat[i + d]
      const moved = Float64Array.from(u, (_, i) => (near(i, lo) && near(i, hi) ? (u[i + lo] + u[i + hi]) / 2 : NaN))
      const fitP = ols([sv, onesActual, vel, acc], moved, useB)
      if (!fitB || !fitP || fitP.n <= 0.8 * fitB.n) continue
      tries.push({ fit: fitP, u: moved })
      if (Number.isInteger(k) && fitP.sigma < (slow && k === -1 ? 1 : 0.9) * fitB.sigma) {
        fitB = fitP
        uFit = moved
      }
    }
    if (fitB) {
      const best = Math.min(...tries.map((x) => x.fit.sigma))
      const alike = tries.filter((x) => x.fit.sigma < 1.1 * best).map((x) => x.fit)
      const chosen = fitB
      fitB = { ...chosen, se: chosen.se.map((s, j) => (j === 1 ? s : Math.max(s, ...alike.map((x) => Math.abs(x.coef[j] - chosen.coef[j]) / 2)))) }
    }
    if (fitB) plant = { kS: fitB.coef[0], kG: fitB.coef[1], kV: fitB.coef[2], kA: fitB.coef[3], fit: fitB }
    // kA：每一欄都過跟加速度同一個平滑視窗再算一次，不然固定偏高一成左右（見 savitzkyGolayMatch）
    if (plant && !slow) {
      const m = (x: ArrayLike<number>) => savitzkyGolayMatch(time, x, 0.12, moving)
      const fitA = ols([m(sv), m(onesActual), m(vel), acc], m(uFit), new Uint8Array(n).fill(1))
      if (fitA && fitA.cond < COND_LIMIT && fitA.coef[3] > 0) plant.kA = fitA.coef[3]
    }
  }
  // kS、kV 量得準不準跟 kA 無關：慣量很小的機構 kA 量不出來（可能變負的），kS、kV 還是準的
  // 摩擦不可能是負的：量到明顯負的 kS，代表延遲或晃動把 kS、kV 拆歪了，整組不能信（決策 201）
  const plantSpeedOk = !!plant && plant.kS > -0.05 && plant.fit.cond < COND_LIMIT && plant.fit.r2 > 0.95 && plant.kV > 0
  const plantOk = plantSpeedOk && plant!.kA > 0

  // ---------- 前饋誤差分析 ----------
  // 飽和結束後誤差還在消，這段回授不是前饋誤差造成的，也不用
  const afterSat = new Uint8Array(n)
  for (let i = 0, last = -Infinity; i < n; i++) {
    if (sat[i]) last = time[i]
    if (time[i] - last < 0.25) afterSat[i] = 1
  }
  const useFf = new Uint8Array(n)
  let up = 0
  let down = 0
  for (let i = 0; i < n; i++) {
    if (!isMoving(seg.phase[i]) || afterSat[i] || inOsc(i)) continue
    useFf[i] = 1
    if (seg.vref[i] > 0) up++
    else down++
  }
  // 閉迴路反應由「真實機構」決定：量得到就用量測值，否則用目前參數
  const loop = { kP: gains.kP, kD: gains.kD, kA: plantOk ? plant!.kA : gains.kA, kV: plantOk ? plant!.kV : gains.kV }
  const H = (x: Float64Array) => closedLoopFilter(time, x, loop, on, period)
  const sgn = Float64Array.from(seg.vref, Math.sign)
  const separable = up >= 10 && down >= 10
  let nAcc = 0
  for (let i = 0; i < n; i++) if (useFf[i] && (seg.phase[i] === PI.accel || seg.phase[i] === PI.decel)) nAcc++
  const vTyp = Math.max(seg.vScale, 1e-3)
  let ffError: FfErrorFit | null = null
  /** 機構在晃時，殘差有多大（V）；沒在晃是 0 */
  let wobble = 0
  const fitA = adaptiveFfFit(fb, useFf, { sgn, v: seg.vref, a: seg.aref, ones }, { separable, enoughAccel: nAcc >= 10, transform: H })
  if (fitA) {
    const c = fitA.coef
    ffError = { dKs: c.kS, dKg: c.kG, dKv: c.kV, dKa: c.kA, fit: fitA.fit, se: { ...fitA.se }, separable, ksKvCombined: fitA.ksKvCombined, splitByPlant: false, noKa: fitA.noKa }
    const pred = [H(sgn), H(ones), H(seg.vref), H(seg.aref)]
    const left = Float64Array.from(fb, (y, i) => y - c.kS * pred[0][i] - c.kG * pred[1][i] - c.kV * pred[2][i] - c.kA * pred[3][i])
    // 50 Hz 的閉迴路自己有延遲，雜訊進去就會晃，分不出是不是機構
    const w = residualWobble(left, useFf)
    // 回授是用減的時候，兩個訊號的時間差看起來也像晃動：要機構量測自己也對不起來（量到負的摩擦）才算（決策 206）
    if ((source === 'logged' ? !slow : !!plant && !plantSpeedOk) && w.sigma > WOBBLE_VOLTS && w.rho > 0.3) wobble = w.sigma
    if (!separable) notes.push(t(`只有往${up ? '上' : '下'}的移動，kS 和 kG 分不開，先當成都是 kG。錄一段上下來回的資料會比較準。`, `Only moves going ${up ? 'up' : 'down'}, so kS and kG can’t be separated; treating it all as kG for now. A log moving up and down is more accurate.`))
    // 前饋每 period 才更新一次，平均晚半格：回授要多補 kV·a·period/2。這是延遲，不是 kA 設錯，扣掉
    if (slow && !fitA.noKa && source === 'logged') {
      const late = (loop.kV * period) / 2
      ffError.dKa -= late
      if (late * Math.max(seg.aScale, 1e-3) > 0.15)
        notes.push(t(`閉迴路在 roboRIO 上跑，前饋平均晚 ${(period * 500).toFixed(0)} ms，加速時回授要多補約 ${V(late * seg.aScale)}。這不是 kA 設錯；改用 TalonFX 內建的閉迴路（1 kHz）就沒有。`, `The closed loop runs on the roboRIO, so feedforward is ${(period * 500).toFixed(0)} ms late on average and feedback has to add about ${V(late * seg.aScale)} while accelerating. That isn’t a wrong kA; the TalonFX’s built-in closed loop (1 kHz) doesn’t have it.`))
    }
    if (fitA.noKa) notes.push(t('加速段太短（Motion Magic 加速度很大，50 Hz 的日誌只抓到一兩格），這份資料看不出 kA 對不對。想檢查 kA，錄一段加速度調低的。', 'The acceleration sections are too short (Motion Magic acceleration is high and a 50 Hz log only catches a sample or two), so this data can’t tell whether kA is right. To check kA, record with a lower acceleration.'))
    if (fitA.ksKvCombined) {
      // 合併值 = ΔkS + ΔkV·v；機構特性量測（用實際速度，加減速時有變化）分得開就用它拆
      // 拆得準才拆：量到的 kS 誤差太大時，硬拆會把 kV 的錯算到 kS 頭上（決策 196）
      if (plantSpeedOk && plant!.fit.se[0] < 0.05) {
        ffError.dKs = plant!.kS - gains.kS
        ffError.dKv = (c.kS - ffError.dKs) / vTyp
        ffError.se = { ...ffError.se, kS: Math.max(ffError.se.kS, plant!.fit.se[0]), kV: ffError.se.kS / vTyp }
        ffError.ksKvCombined = false
        ffError.splitByPlant = true
        notes.push(t('移動時速度幾乎都一樣，kS 和 kV 是用機構特性量測拆開的，準度差一點。', 'Velocity was almost the same throughout the moves, so kS and kV were separated using the mechanism characterization, which is a bit less accurate.'))
      } else {
        notes.push(t(`移動時速度幾乎都一樣，kS 和 kV 分不開：只知道在 ${uf.vel(vTyp)} 時往上往下差 ${V(c.kS * 2)}。把 Motion Magic 加速度調低，讓加速段至少 0.15 秒再錄一次，就能分開。`, `Velocity was almost the same throughout the moves, so kS and kV can’t be separated: all we know is that at ${uf.vel(vTyp)} up and down differ by ${V(c.kS * 2)}. Lower the Motion Magic acceleration so each acceleration section lasts at least 0.15 s, then record again to separate them.`))
      }
    }
  } else notes.push(t('移動的資料太少，沒辦法做前饋誤差分析。', 'Too little movement data for a feedforward error analysis.'))

  // ---------- 物理限制 ----------
  // 只有「前饋修正好之後還是會頂到」才算物理限制；kA 太大或振盪造成的限流，修掉參數就沒了
  const phys = checks.items.filter((it) => (it.key === 'saturation' || it.key === 'currentLimit') && it.status !== 'pass' && it.status !== 'skip')
  // 電流靠近上限不等於出力被砍。日誌有前饋和回授時，直接看「要求的電壓」有沒有比輸出多；沒被砍就只提醒（決策 204）
  // 沒記前饋欄位時，用參數和參考值自己算
  const ffCol = cols.feedforwardOutput ?? Float64Array.from(seg.vref, (v, i) => gains.kS * Math.sign(v) + gains.kG * ones[i] + gains.kV * v + gains.kA * seg.aref[i])
  const fbCol = cols.closedLoopOutput
  let grazing = false
  let maybeCut = false
  let physical: Issue | null = null
  let limitNote = -1
  if (phys.length && phys.every((p) => p.key === 'currentLimit') && fbCol && u) {
    let cut = 0
    let total = 0
    for (let i = 0; i < n; i++) {
      if (!on(i)) continue
      total++
      const want = ffCol[i] + fbCol[i]
      if (sat[i] && Math.abs(want) - Math.abs(u[i]) > 0.3) cut++
    }
    grazing = total > 0 && cut < 0.01 * total
  } else if (phys.length && phys.every((p) => p.key === 'currentLimit') && !fbCol) {
    // 沒有回授欄位：不知道控制器要多少電壓，只有一下子碰到上限時看不出出力有沒有被砍（決策 212）
    let hit = 0
    let total = 0
    for (let i = 0; i < n; i++) {
      if (!on(i)) continue
      total++
      if (sat[i]) hit++
    }
    maybeCut = total > 0 && hit < 0.05 * total
  }
  if (grazing) {
    notes.push(t('Stator 電流有時候靠近上限，但輸出電壓幾乎沒有被砍，還不影響調參。想留餘裕就把 Motion Magic 加速度降一點。', 'Stator current sometimes gets close to the limit, but the output voltage is hardly ever cut, so tuning is not affected yet. For more margin, lower the Motion Magic acceleration a little.'))
  } else if (maybeCut) {
    notes.push(t('Stator 電流有幾下碰到上限，但沒有回授輸出欄位，看不出輸出電壓有沒有被砍。記錄 ClosedLoopOutput，或把 Motion Magic 加速度降一點再錄一次。', 'Stator current hit the limit a few times, but without the feedback output field this log can’t show whether the output voltage was cut. Log ClosedLoopOutput, or lower Motion Magic acceleration a little, and record again.'))
  } else if (phys.length) {
    let limited = 0
    let stillLimited = 0
    const g = ffError ? { kS: gains.kS + ffError.dKs, kG: gains.kG + ffError.dKg, kV: gains.kV + ffError.dKv, kA: gains.kA + ffError.dKa } : null
    const kVp = plantOk ? plant!.kV : (g?.kV ?? gains.kV)
    // 每安培要幾伏特（馬達電阻），用沒限流的樣本估：u − kV·v = R·I
    let sxy = 0
    let sxx = 0
    if (cur && vel && u) {
      for (let i = 0; i < n; i++) {
        if (!on(i) || sat[i] || Math.abs(cur[i]) < 5) continue
        sxy += (u[i] - kVp * vel[i]) * cur[i]
        sxx += cur[i] * cur[i]
      }
    }
    const R = sxx > 0 ? sxy / sxx : NaN
    for (let i = 0; i < n; i++) {
      if (!on(i) || !sat[i]) continue
      if (inOsc(i)) continue
      limited++
      if (!g) continue
      const ffStar = g.kS * Math.sign(seg.vref[i]) + g.kG * ones[i] + g.kV * seg.vref[i] + g.kA * seg.aref[i]
      const vmax = (supply && Number.isFinite(supply[i]) ? supply[i] : 12) - 0.3
      const iStar = R > 0 ? (ffStar - kVp * seg.vref[i]) / R : 0
      if (Math.abs(ffStar) >= vmax || (opt.statorCurrentLimit && Math.abs(iStar) >= opt.statorCurrentLimit)) stillLimited++
    }
    // 振盪時限流多半是振盪造成的，前饋迴歸也被污染，先處理振盪
    const f = 0.8
    physical = {
      key: 'physical',
      // 沒有回授欄位時分不出是動作太快還是參數太大（決策 212）
      summary: !fbCol
        ? t('馬達有一部分時間碰到輸出或電流上限。可能是動作太快，也可能是前饋、kP 太大，沒有回授輸出欄位分不出來：先把 Motion Magic 放慢再錄一次。', 'The motor hit its output or current limit part of the time. The move may be too fast, or feedforward or kP may be too big; without the feedback output field they can’t be told apart. Slow down Motion Magic first and record again.')
        : t('馬達在部分時間已經全力輸出，這段調任何參數都沒用，先把 Motion Magic 放慢。', 'The motor was at full output part of the time; no gain change helps there, so slow down Motion Magic first.'),
      evidence: phys.map((p) => t(`${p.label}：${p.detail}`, `${p.label}: ${p.detail}`)),
      lookAt: t('電壓圖：輸出電壓有沒有貼著電池電壓；電流圖：有沒有頂到限制。通常發生在加速段。', 'Voltage chart: is the output voltage pinned to the battery voltage? Current chart: is it hitting the limit? Usually during acceleration.'),
      spans: phys.flatMap((p) => p.spans ?? []),
      change: {
        kind: 'motionMagic',
        cruiseVelocity: { from: motionMagic.cruiseVelocity, to: round3(motionMagic.cruiseVelocity * f) },
        acceleration: { from: motionMagic.acceleration, to: round3(motionMagic.acceleration * f) },
      },
    }
    if (!osc.detected && (!ffError || limited === 0 || stillLimited > 0.5 * limited)) issues.push(physical)
    else {
      limitNote = notes.length
      notes.push(t(`有 ${phys.map((p) => p.label).join('、')}，但算起來是參數錯${osc.detected ? '或振盪' : ''}造成的：前饋修正後就不會頂到。先處理下面的問題。`, `There is ${phys.map((p) => p.label).join(', ')}, but by the numbers it comes from wrong gains${osc.detected ? ' or oscillation' : ''}: once feedforward is corrected it won’t hit the limit. Deal with the problems below first.`))
    }
  }

  // ---------- 振盪 ----------
  // 短距離來回移動、機構晃動、出力頂到限制，電壓也會慢慢來回，沒有回授欄位時更像。
  // 真的振盪會一直出現；加起來不到 6% 時間的，只說「像」，不叫人降 kP（決策 211）
  const maybeOsc = osc.detected && !isDerivativeNoise(osc, gains) && osc.share < SPARSE_OSC
  if (maybeOsc) {
    notes.push(
      t('有幾段電壓慢慢來回，可能是 kP 太大在振盪，也可能只是短距離移動、機構晃動或出力頂到限制，這份日誌分不出來。把 Motion Magic 放慢再錄一次。', 'In a few places the voltage slowly swings back and forth. It could be oscillation from too much kP, or just short moves, a wobbly mechanism or hitting an output limit; this log can’t tell them apart. Slow down Motion Magic and record again.') +
        (cols.closedLoopOutput ? '' : t('也要記錄 ClosedLoopOutput。', ' Log ClosedLoopOutput too.')),
    )
  } else if (osc.detected) {
    const issue = oscillationIssue(osc, gains, 0.6, uf)
    // 沒有回授欄位、又只抖一小部分時間：先放慢重錄，不直接叫人降 kP
    issues.push(!cols.closedLoopOutput && osc.share < 0.25 && !isDerivativeNoise(osc, gains) ? { ...issue, ...UNSURE_OSC() } : issue)
    if (!isDerivativeNoise(osc, gains)) notes.push(t('振盪時先降 kP。如果閉迴路在 roboRIO 上跑（50 Hz），延遲會讓振盪更容易發生，改用 TalonFX 內建的閉迴路（1 kHz）。', 'When oscillating, lower kP first. If the closed loop runs on the roboRIO (50 Hz), the delay makes oscillation more likely; use the TalonFX’s built-in closed loop (1 kHz).'))
  }

  // ---------- 機構問題 ----------
  // 排除振盪與激勵不足之後，機構模型還是解釋不了電壓 → 不是參數的問題
  const excitationOk = checks.items.find((i) => i.key === 'excitation')?.status === 'pass'
  if (plant && plant.fit.cond < COND_LIMIT && !osc.detected && excitationOk && (plant.fit.r2 < 0.85 || plant.kV <= 0)) {
    issues.push({
      key: 'mechanism',
      summary: t('用馬達模型解釋不了這份資料：電壓和速度、加速度的關係亂掉了，通常是機構本身有問題，不是參數。', 'The motor model can’t explain this data: the relationship between voltage, velocity and acceleration is scrambled, which usually means a mechanism problem, not gains.'),
      evidence: [t(`機構特性量測 R² = ${plant.fit.r2.toFixed(2)}（正常應 > 0.9）`, `Mechanism characterization R² = ${plant.fit.r2.toFixed(2)} (should normally be > 0.9)`), t(`量到 kV = ${plant.kV.toFixed(2)}、kA = ${plant.kA.toFixed(3)}`, `Measured kV = ${plant.kV.toFixed(2)}, kA = ${plant.kA.toFixed(3)}`)],
      lookAt: t('速度圖：實際速度有沒有忽快忽慢、卡一下又衝出去；電流圖：同樣速度電流差很多。', 'Velocity chart: does the real velocity speed up and slow down, catching then lurching forward? Current chart: very different current at the same velocity.'),
      spans: [],
      checklist: arm
        ? [
            t('皮帶、鏈條或齒輪有背隙、跳齒', 'Backlash or skipped teeth in the belt, chain or gears'),
            t('轉軸或軸承卡住，某個角度特別緊（斷電後用手轉轉看整個範圍）', 'The pivot or bearings bind, tighter at some angle (with power off, turn it through the full range by hand)'),
            t('線材勾到手臂', 'Wiring catching on the arm'),
            t('CANcoder 鬆脫、磁鐵偏移，或 SensorToMechanismRatio、RotorToSensorRatio 設錯', 'CANcoder loose or magnet shifted, or SensorToMechanismRatio / RotorToSensorRatio set wrong'),
            t('零點不在水平（cos θ 整個偏掉）', 'Zero isn’t horizontal (shifts the whole cos θ)'),
          ]
        : [
        t('皮帶或鏈條鬆了、跳齒', 'Belt or chain loose, skipped teeth'),
        t('軌道卡住或某一段特別緊（用手推推看整個行程）', 'The track binds or is tighter in one section (push it through the full travel by hand)'),
        t('線材勾到機構', 'Wiring catching on the mechanism'),
        t('兩顆馬達方向或 follower 設定錯，互相對抗', 'Two motors fighting each other from wrong direction or follower settings'),
        t('編碼器鬆脫、SensorToMechanismRatio 設錯', 'Encoder loose, or SensorToMechanismRatio set wrong'),
          ],
    })
  }

  // ---------- 手臂：重力型態設錯 ----------
  // 日誌有前饋欄位時，看控制器的重力項是跟著 cos θ 變（Arm_Cosine），還是一個常數（Elevator_Static）
  let wrongGravityType = false
  if (arm && cols.feedforwardOutput && !osc.detected) {
    const useG = new Uint8Array(n)
    for (let i = 0; i < n; i++) if (on(i) && Number.isFinite(cols.feedforwardOutput[i]) && Number.isFinite(ones[i])) useG[i] = 1
    const constCol = new Float64Array(n).fill(1)
    const fitG = ols([Float64Array.from(seg.vref, Math.sign), constCol, ones, seg.vref, seg.aref], cols.feedforwardOutput, useG)
    if (fitG && fitG.cond < COND_LIMIT) {
      const [, c0, cCos] = fitG.coef
      const [, s0] = fitG.se
      if (Math.abs(c0) > 0.05 && Math.abs(c0) > 3 * s0 && Math.abs(cCos) < 0.3 * Math.abs(c0)) {
        wrongGravityType = true
        issues.push({
          key: 'kG',
          summary: t('控制器的重力補償是一個常數，沒有跟著角度變：GravityType 設成 Elevator_Static 了。改成 Arm_Cosine，kG 的大小先不用動。', 'The controller’s gravity compensation is a constant that doesn’t change with angle: GravityType is set to Elevator_Static. Change it to Arm_Cosine and leave kG’s size alone for now.'),
          evidence: [t(`日誌的前饋欄位裡，固定不變的部分 ${V(c0)}、跟 cos θ 變的部分只有 ${V(cCos)}`, `In the log’s feedforward field, the constant part is ${V(c0)} and the part that follows cos θ is only ${V(cCos)}`), t('停在水平附近沒事，抬高之後回授一直往下壓：常數 kG 在高角度補過頭', 'Fine near horizontal, but raised up the feedback keeps pushing down: a constant kG over-compensates at high angles')],
          lookAt: t('電壓圖：前饋輸出在不同角度停住時是不是都一樣高？回授輸出是不是抬越高越負？', 'Voltage chart: is the feedforward output the same height when stopped at different angles? Is the feedback more negative the higher it goes?'),
          spans: spansWhere(time, (i) => seg.phase[i] === PI.hold),
          checklist: [t('Slot0Configs 的 GravityType 改成 GravityTypeValue.Arm_Cosine', 'Set GravityType in Slot0Configs to GravityTypeValue.Arm_Cosine'), t('確認水平時角度讀成 0（Arm_Cosine 用這個位置算 cos）', 'Make sure horizontal reads as angle 0 (Arm_Cosine computes cos from this position)'), t('用 SPARK 的話：重力要填 kCos 不是 kG，kCosRatio 要把位置換成手臂的圈數', 'On a SPARK: gravity goes in kCos, not kG, and kCosRatio must convert position to arm rotations')],
        })
      }
    }
  }

  // 日誌沒有前饋欄位時，用停住時的「輸出電壓 − kP·誤差」代替：那就是控制器給的重力補償
  if (arm && !cols.feedforwardOutput && !osc.detected && gains.kP > 0 && gains.kG > 0 && u && cols.position && cols.reference) {
    const given = Float64Array.from(u, (v, i) => v - gains.kP * (cols.reference![i] - cols.position![i]))
    const still = new Uint8Array(n)
    for (let i = 0; i < n; i++) if (seg.phase[i] === PI.hold && Number.isFinite(given[i]) && Number.isFinite(ones[i])) still[i] = 1
    const fitE = ols([new Float64Array(n).fill(1), ones], given, still)
    if (fitE && fitE.cond < COND_LIMIT) {
      const [c0, cCos] = fitE.coef
      if (Math.abs(c0 / gains.kG - 1) < 0.3 && c0 > 3 * fitE.se[0] && Math.abs(cCos) < 0.3 * c0) {
        wrongGravityType = true
        issues.push({
          key: 'kG',
          summary: t('停在水平時很準，抬越高就停得比目標越高：GravityType 很可能設成 Elevator_Static（重力補償沒有跟著角度變）。改成 Arm_Cosine，kG 的大小先不用動。', 'It stops accurately at horizontal, but the higher it goes the further it stops above the target: GravityType is probably set to Elevator_Static (gravity compensation doesn’t follow the angle). Change it to Arm_Cosine and leave kG’s size alone for now.'),
          evidence: [t(`停住時的輸出電壓扣掉 kP × 誤差，剩下的重力補償：固定不變的部分 ${V(c0)}、跟 cos θ 變的部分只有 ${V(cCos)}`, `Output voltage while stopped, minus kP × error, leaves the gravity compensation: a constant ${V(c0)}, with only ${V(cCos)} following cos θ`)],
          lookAt: t('位置圖的靜止保持段：停在水平時有沒有差？抬高之後是不是一直停在目標上面？', 'Holding sections of the position chart: is it off at horizontal? Raised up, does it always stop above the target?'),
          spans: spansWhere(time, (i) => seg.phase[i] === PI.hold),
          checklist: [t('Slot0Configs 的 GravityType 改成 GravityTypeValue.Arm_Cosine', 'Set GravityType in Slot0Configs to GravityTypeValue.Arm_Cosine'), t('確認水平時角度讀成 0（Arm_Cosine 用這個位置算 cos）', 'Make sure horizontal reads as angle 0 (Arm_Cosine computes cos from this position)'), t('用 SPARK 的話：重力要填 kCos 不是 kG，kCosRatio 要把位置換成手臂的圈數', 'On a SPARK: gravity goes in kCos, not kG, and kCosRatio must convert position to arm rotations')],
        })
      }
    }
  }

  // ---------- kG、kS、kV、kA ----------
  if (ffError && !osc.detected && !wrongGravityType && ffError.fit.n >= 30) {
    const f = ffError
    const { kS: seS, kG: seG, kV: seV, kA: seA } = f.se
    const aTyp = Math.max(seg.aScale, 1e-3)
    const holdSpans = spansWhere(time, (i) => seg.phase[i] === PI.hold || seg.phase[i] === PI.settle)
    const cruiseSpans = spansWhere(time, (i) => seg.phase[i] === PI.cruise)
    const accSpans = spansWhere(time, (i) => seg.phase[i] === PI.accel || seg.phase[i] === PI.decel)
    // 前饋誤差分析要顯著；機構特性量測（跟 kP 無關的另一種方法）量得準時，方向也要一致
    const sig = (d: number, s: number, th: number, plantDelta?: number) =>
      Math.abs(d) > th && Math.abs(d) > 3 * s && (plantDelta === undefined || (Math.sign(plantDelta) === Math.sign(d) && Math.abs(plantDelta) > 0.4 * th))
    // 機構在晃時，晃動會漏進 kS、kV、kA：要比晃動大很多才算（決策 202）
    const overWobble = (volts: number) => Math.abs(volts) > 3 * wobble
    const pd = plantOk
      ? { kS: plant!.kS - gains.kS, kG: plant!.kG - gains.kG, kV: plant!.kV - gains.kV, kA: plant!.kA - gains.kA }
      : { kS: undefined, kG: undefined, kV: undefined, kA: undefined }

    // 建議值：機構特性量測量得準就用它。回授在靜止時有一部分被靜摩擦撐住，用回授算只會補一半左右
    // kA 量到略小於 0 只代表加速段看不準，kV 還是準的，照樣用
    const best = (k: 'kG' | 'kV' | 'kA', d: number) => Math.max(0, round3((k === 'kV' ? plantSpeedOk : plantOk && !(slow && k === 'kA')) ? plant![k] : gains[k] + d))
    // 建議改的量也要夠大：只差幾 % 是量測誤差，叫人改沒有意義
    const worthIt = (k: 'kV' | 'kA', d: number, share: number) => Math.abs(best(k, d) - gains[k]) >= share * Math.abs(gains[k])
    const measured = (k: 'kG' | 'kV' | 'kA', digits: number, unit = '') =>
      plantOk && !(slow && k === 'kA') ? [t(`用整段的電壓、速度、加速度反算，真的需要 ${k} ≈ ${plant![k].toFixed(digits)}${unit}`, `Worked back from voltage, velocity and acceleration over the whole log, it really needs ${k} ≈ ${plant![k].toFixed(digits)}${unit}`)] : []
    // 同樣原因，kG 的門檻也看機構量測的差值（回授方向要一致）
    // 沒有回授欄位時每一種估法都比較歪，差得夠多才說，kS 往上也只先改七成（決策 208）
    const rough = source !== 'logged'
    const thG = Math.max(0.05 * (rough ? 1.15 : slow ? 1.1 : 1), (rough ? (slow ? 0.2 : 0.115) : slow ? 0.11 : 0.1) * Math.abs(gains.kG))
    const kGByPlant = pd.kG !== undefined && Math.abs(pd.kG) > thG && Math.abs(pd.kG) > 3 * plant!.fit.se[1] && Math.sign(pd.kG) === Math.sign(f.dKg) && Math.abs(f.dKg) > 0.4 * thG
    // 50 Hz 或回授是用減的時候，兩種估法各有偏差：取改得比較少的那個，才不會改過頭（決策 205）
    const kGRough = slow || source !== 'logged'
    const kGDelta = kGRough && plantOk && Math.sign(plant!.kG - gains.kG) === Math.sign(f.dKg) && Math.abs(f.dKg) < Math.abs(plant!.kG - gains.kG) ? f.dKg : undefined
    const kGTo = kGDelta === undefined ? best('kG', f.dKg) : Math.max(0, round3(gains.kG + kGDelta))
    if ((kGByPlant || sig(f.dKg, seG, thG, pd.kG)) && Math.abs(f.dKg) > (source === 'logged' ? 0.4 : 1) * wobble && (!kGRough || Math.abs(kGTo - gains.kG) >= 0.9 * thG)) {
      issues.push({
        key: 'kG',
        summary: t(`回授一直在幫忙${f.dKg > 0 ? '往上撐' : '往下壓'}：kG ${f.dKg > 0 ? '太小' : '太大'}。`, `Feedback keeps helping ${f.dKg > 0 ? 'hold it up' : 'push it down'}: kG is ${f.dKg > 0 ? 'too small' : 'too big'}.`),
        evidence: [
          arm ? t(`回授輸出換算成水平時的偏移 ${V(f.dKg)}（跟著 cos θ 變，往上往下都一樣）`, `Feedback output offset converted to horizontal ${V(f.dKg)} (follows cos θ, same up and down)`) : t(`回授輸出的固定偏移 ${V(f.dKg)}（往上往下都一樣）`, `Constant feedback output offset ${V(f.dKg)} (same up and down)`),
          t(`目前 kG = ${gains.kG.toFixed(3)} V${arm ? '（水平時的值）' : ''}`, `Current kG = ${gains.kG.toFixed(3)} V${arm ? ' (horizontal value)' : ''}`),
          ...measured('kG', 3, ' V'),
          ...(arm ? [t('改之前先確認角度零點：手臂放水平時日誌的角度要是 0°。零點歪幾度，看起來也像 kG 錯', 'Before changing it, check the angle zero: with the arm level the logged angle should be 0°. A zero that is a few degrees off also looks like a wrong kG')] : []),
        ],
        lookAt: arm
          ? t('電壓圖的靜止保持段：停在水平附近時回授輸出（紅線）是不是一直偏同一邊？停在接近直立時偏差是不是變小？', 'Holding sections of the voltage chart: near horizontal, does the feedback output (red line) stay on one side? Does the offset shrink near vertical?')
          : t('電壓圖的靜止保持段：回授輸出（紅線）是不是一直偏同一邊？往上、往下移動時也一樣偏？', 'Holding sections of the voltage chart: does the feedback output (red line) stay on one side? Is it off the same way moving up and down?'),
        spans: holdSpans,
        change: { kind: 'gain', param: 'kG', from: gains.kG, to: kGTo },
      })
    }
    // 機構量測自己也分不清楚 kS、kV 時，不硬說是 kS（決策 196）
    // kV、kA 錯很多時，會有一小部分漏到 kS 頭上；要明顯大過漏的量才算
    const leakToKs = (slow ? 0.2 : 0.1) * Math.abs(f.dKv) * vTyp + 0.2 * Math.abs(f.dKa) * aTyp
    // 50 Hz 的延遲會讓 kS、kV 一個變大一個變小、互相抵銷；真的 kS 錯不會這樣
    const delayLike = slow && (f.dKs < 0 ? f.dKv * vTyp > -0.8 * f.dKs : f.dKs + f.dKv * vTyp < 0 && plantSpeedOk && plant!.kS - gains.kS < 0.15)
    const sureKs = !(slow && !plantSpeedOk) && (!plantOk || plant!.fit.se[0] < 0.05 || f.fit.r2 > 0.95) && (f.ksKvCombined || Math.abs(f.dKs) > leakToKs) && !delayLike
    // 兩種量測都有偏差：機構量測怕電壓、速度記錄的時間差，前饋誤差分析怕靜摩擦和閉迴路延遲。
    // 1 kHz 取改得比較少的那個，不會改過頭；50 Hz 用機構量測。kS 要改小而兩邊差很多時取中間（決策 201）
    // 機構量測自己誤差就很大時只用前饋誤差分析
    const plantDs = plantSpeedOk && !(plant!.fit.se[0] >= (f.dKs < 0 ? 0.03 : 0.05) && f.fit.r2 > 0.95) ? plant!.kS - gains.kS : f.dKs
    const least = slow || Math.abs(plantDs) < Math.abs(f.dKs) ? plantDs : f.dKs
    // 一次最多降到原本的三成：真的機構摩擦不會是 0，量測偏掉時才不會建議成 0；還是太大的話下一輪會再講
    const kSTo = round3(Math.max(0.3 * gains.kS, gains.kS + (f.dKs < 0 && Math.abs(f.dKs - plantDs) > (slow ? 0.1 : 0.05) ? (plantDs + f.dKs) / 2 : least) * (rough && f.dKs > 0 ? 0.7 : 1)))
    // 差零點零幾伏是量測誤差（50 Hz 閉迴路更大），叫人改沒有意義
    // 沒有回授欄位時估出來的摩擦會偏 0.14 V 左右：kS 已經填了就要差 0.2 V 以上才說太小；填 0 一定太小，照說
    const kSWorthIt = !(rough && gains.kS > 0 && f.dKs > 0 && f.dKs < 0.2) && Math.abs(kSTo - gains.kS) >= (rough ? (f.dKs < 0 ? 0.12 : 0.06) : slow ? 0.075 : 0.06)
    if (f.separable && !f.ksKvCombined && sureKs && kSWorthIt && f.fit.r2 > 0.2 && overWobble(f.dKs) && sig(f.dKs, seS, slow ? 0.1 : f.splitByPlant ? 0.08 : 0.06, pd.kS)) {
      issues.push({
        key: 'kS',
        summary: t(`往上時回授${f.dKs > 0 ? '偏正' : '偏負'}、往下時${f.dKs > 0 ? '偏負' : '偏正'}，大小差不多：這是摩擦，kS ${f.dKs > 0 ? '太小' : '太大'}。`, `Going up feedback leans ${f.dKs > 0 ? 'positive' : 'negative'}, going down it leans ${f.dKs > 0 ? 'negative' : 'positive'}, by about the same amount: that’s friction, kS is ${f.dKs > 0 ? 'too small' : 'too big'}.`),
        evidence: [t(`往上偏 ${V(f.dKg + f.dKs)}、往下偏 ${V(f.dKg - f.dKs)}`, `Up off by ${V(f.dKg + f.dKs)}, down off by ${V(f.dKg - f.dKs)}`), t(`差的一半就是 kS 要補的量：${V(f.dKs)}`, `Half the difference is what kS needs to add: ${V(f.dKs)}`), t(`目前 kS = ${gains.kS.toFixed(3)} V`, `Current kS = ${gains.kS.toFixed(3)} V`)],
        lookAt: t('電壓圖的移動段：往上和往下時回授輸出的正負號是不是相反？（同號就是 kG）', 'Moving sections of the voltage chart: does the feedback output have opposite signs going up and going down? (Same sign means kG)'),
        spans: spansWhere(time, (i) => isMoving(seg.phase[i])),
        change: { kind: 'gain', param: 'kS', from: gains.kS, to: kSTo },
      })
    }
    const kVWrong = !f.ksKvCombined && overWobble(f.dKv * vTyp) && overWobble(1.2 * (f.dKv * vTyp + f.dKs)) && sig(f.dKv * vTyp, seV * vTyp, Math.max(0.1, 0.05 * Math.abs(gains.kV) * vTyp), pd.kV === undefined ? undefined : pd.kV * vTyp) && worthIt('kV', f.dKv, slow ? (plantSpeedOk ? 0.08 : 0.13) : rough ? 0.1 : 0.07)
    // 分開看都不夠明顯時，再看合起來差多少（資料有雜訊時，kS、kV 各自的誤差很大，但總和很準）
    // 解釋不到三成五的，回授幾乎都是雜訊，不下結論
    let both = f.ksKvCombined ? { d: f.dKs, se: seS, r2: f.fit.r2 } : null
    if (!both && (3 * seS > 0.1 || !sureKs) && f.separable && !kVWrong && !issues.some((i) => i.key === 'kS')) {
      const cols4 = [H(sgn), H(ones), ...(f.noKa ? [] : [H(seg.aref)])]
      const fit = ols(cols4, fb, useFf)
      if (fit && fit.cond < COND_LIMIT) both = { d: fit.coef[0], se: fit.se[0], r2: fit.r2 }
    }
    // 分不開也要講：在這個速度下一定有一個不對，只是不知道是哪一個，先叫他重錄，不能說「沒有問題」
    const bothByPlant = plantSpeedOk ? plant!.kS - gains.kS + (plant!.kV - gains.kV) * vTyp : undefined
    // 主要是 kV 差的話，跟 kV 用同一個標準：差不到 5% 不算。但機構量測清楚量到 kS 差很多時照樣要報
    const plantKsOff = plantSpeedOk && Math.abs(plant!.kS - gains.kS) > Math.max(0.1, 3 * plant!.fit.se[0])
    const bothTh = !f.ksKvCombined && !plantKsOff && Math.abs(f.dKv) * vTyp > Math.abs(f.dKs) ? Math.max(0.1, 0.05 * Math.abs(gains.kV) * vTyp) : slow ? 0.15 : 0.1
    if (f.separable && both && both.r2 > 0.35 && overWobble(both.d) && sig(both.d, both.se, bothTh, bothByPlant) && (bothByPlant === undefined ? !slow : Math.abs(bothByPlant) > (slow ? Math.max(0.2, 1.5 * (plant!.fit.se[0] + plant!.fit.se[2] * vTyp)) : 0.04))) {
      issues.push({
        key: 'kS',
        alsoAccept: ['kV'],
        summary: t(`往上時回授${both.d > 0 ? '偏正' : '偏負'}、往下時${both.d > 0 ? '偏負' : '偏正'}：kS 或 kV ${both.d > 0 ? '太小' : '太大'}。這份日誌的速度幾乎都一樣，分不出是哪一個，先重錄一段再改。`, `Going up feedback leans ${both.d > 0 ? 'positive' : 'negative'} and going down ${both.d > 0 ? 'negative' : 'positive'}: kS or kV is ${both.d > 0 ? 'too small' : 'too big'}. Velocity is almost the same throughout this log, so it can’t tell which one; record again before changing either.`),
        evidence: [t(`在 ${uf.vel(vTyp)} 時 kS + kV·v 合起來差 ${V(both.d)}`, `At ${uf.vel(vTyp)}, kS + kV·v together are off by ${V(both.d)}`), t(`目前 kS = ${gains.kS.toFixed(3)} V、kV = ${gains.kV.toFixed(3)}`, `Current kS = ${gains.kS.toFixed(3)} V, kV = ${gains.kV.toFixed(3)}`)],
        lookAt: t('電壓圖的移動段：往上和往下時回授輸出的正負號是不是相反？', 'Moving sections of the voltage chart: does the feedback output have opposite signs going up and going down?'),
        spans: spansWhere(time, (i) => isMoving(seg.phase[i])),
        checklist: [
          t(`把 Motion Magic 加速度調到 ${uf.acc(round3(vTyp / 0.2))} 以下（加速段才會超過 0.15 秒），速度不用改`, `Lower Motion Magic acceleration to ${uf.acc(round3(vTyp / 0.2))} or less (so acceleration lasts over 0.15 s); leave the velocity alone`),
          t('照原本的動作重錄一次，再匯入', 'Record the same moves again and import that log'),
        ],
      })
    }
    if (kVWrong) {
      issues.push({
        key: 'kV',
        summary: t(`等速段回授輸出跟著速度變大、方向${f.dKv > 0 ? '相同' : '相反'}：kV ${f.dKv > 0 ? '太小，一直落後' : '太大，一直超前'}。`, `In the cruise sections feedback grows with velocity, in the ${f.dKv > 0 ? 'same' : 'opposite'} direction: kV is ${f.dKv > 0 ? 'too small, always lagging' : 'too big, always running ahead'}.`),
        evidence: [
          t(`在 ${uf.vel(vTyp)} 時回授要多補 ${V(f.dKv * vTyp)}`, `At ${uf.vel(vTyp)} feedback has to add ${V(f.dKv * vTyp)}`),
          t(`前饋還差 ${f.dKv >= 0 ? '+' : ''}${f.dKv.toFixed(3)} V/(${uf.velUnit})，目前 kV = ${gains.kV.toFixed(3)}`, `Feedforward is off by ${f.dKv >= 0 ? '+' : ''}${f.dKv.toFixed(3)} V/(${uf.velUnit}); current kV = ${gains.kV.toFixed(3)}`),
          ...measured('kV', 3),
        ],
        lookAt: t('速度圖和位置圖的等速段：實際是不是一直落後（或超前）目標？電壓圖的回授輸出往上往下是不是正負相反、跟速度同方向？', 'Cruise sections of the velocity and position charts: does the actual keep lagging (or running ahead of) the target? Does the feedback output on the voltage chart flip sign between up and down, following velocity?'),
        spans: cruiseSpans,
        // 機構在晃時 kS、kV 會一個偏小一個偏大，但等速時需要的總量是準的
        change: { kind: 'gain', param: 'kV', from: gains.kV, to: best('kV', wobble ? f.dKv + f.dKs / vTyp : f.dKv) },
      })
    }
    // 沒記回授欄位時，迴圈延遲和 kA 混在一起，完全分不開（決策 206）
    const kAHidden = slow && source !== 'logged'
    if (kAHidden) notes.push(t('閉迴路在 roboRIO 上跑、日誌又沒有回授輸出欄位：延遲和 kA 分不開，這份日誌看不出 kA 對不對。照範例程式記錄 ClosedLoopOutput 再錄一次。', 'The closed loop runs on the roboRIO and the log has no feedback output field: delay and kA can’t be told apart, so this log can’t show whether kA is right. Log ClosedLoopOutput like the example code and record again.'))
    // 50 Hz 時 kA 差的比延遲造成的還小，就分不出來，不下結論。位置傳到 roboRIO 大約再晚半格到一格（決策 201）
    if (!f.noKa && !kAHidden && !(slow && Math.abs(f.dKa) < 1.25 * loop.kV * period) && overWobble(f.dKa * aTyp) && sig(f.dKa * aTyp, seA * aTyp, Math.max(0.25, 0.15 * Math.abs(gains.kA) * aTyp), pd.kA === undefined ? undefined : pd.kA * aTyp) && worthIt('kA', f.dKa, rough ? 0.35 : 0.15)) {
      issues.push({
        key: 'kA',
        summary: t(`只有加速、減速的時候對不上：kA ${f.dKa > 0 ? '太小' : '太大'}。`, `Only off while accelerating and decelerating: kA is ${f.dKa > 0 ? 'too small' : 'too big'}.`),
        evidence: [t(`在 ${uf.acc(aTyp)} 時回授要多補 ${V(f.dKa * aTyp)}`, `At ${uf.acc(aTyp)} feedback has to add ${V(f.dKa * aTyp)}`), t(`目前 kA = ${gains.kA.toFixed(4)}`, `Current kA = ${gains.kA.toFixed(4)}`), ...measured('kA', 4)],
        lookAt: t('電壓圖的加速、減速段：回授輸出是不是只在速度變化時冒出來，等速時又回到 0？', 'Accel and decel sections of the voltage chart: does the feedback output only appear while velocity changes and return to 0 at constant velocity?'),
        spans: accSpans,
        change: { kind: 'gain', param: 'kA', from: gains.kA, to: best('kA', slow && f.dKa > 0 ? Math.max(0.3 * f.dKa, f.dKa - 0.75 * loop.kV * period) : f.dKa) },
      })
    }
    if (slow && !f.ksKvCombined && (Math.abs(f.dKs) > 0.08 || !plantSpeedOk) && !issues.some((i) => i.key === 'kS'))
      notes.push(t('閉迴路在 roboRIO 上跑，延遲會蓋掉摩擦：這份日誌看不出 kS 對不對（差 0.3 V 以內都可能看不到）。要確認 kS，用 4F 的兩點法直接量。', 'The closed loop runs on the roboRIO, and its delay hides friction: this log can’t tell whether kS is right (an error up to 0.3 V may not show). To check kS, measure it directly with the two-point method in 4F.'))
    // 兩種估法只剩一種能用（量測算出負的摩擦、或根本算不出來），回授又是用減的，或機構在晃：沒辦法核對，前饋不下結論（決策 208）
    // 例外：有回授欄位、兩種估法都說 kG 差 35% 以上、而且彼此接近，就還是說
    const pd0 = plant ? plant.kG - gains.kG : undefined
    const kGSure = source === 'logged' && pd0 !== undefined && Math.sign(pd0) === Math.sign(f.dKg) && Math.min(Math.abs(pd0), Math.abs(f.dKg)) > 0.35 * Math.abs(gains.kG) && Math.abs(pd0 - f.dKg) < 0.25 * Math.max(Math.abs(pd0), Math.abs(f.dKg))
    // kS 填 0 時說「太小」一定對：真的機構摩擦不會是 0
    const kSZero = gains.kS === 0 && f.dKs > 0 && !wobble
    if (!plantSpeedOk && (source !== 'logged' || wobble))
      for (let i = issues.length - 1; i >= 0; i--) if ((GAIN_KEYS as readonly string[]).includes(issues[i].key) && !(issues[i].key === 'kG' && kGSure) && !(issues[i].key === 'kS' && kSZero)) issues.splice(i, 1)
    if (wobble && slow) {
      if (!issues.some((i) => ['kG', 'kS', 'kV'].includes(i.key))) notes.push(t('這份日誌看不準 kS、kV：機構在晃，又沒有回授輸出欄位。照範例程式記錄 ClosedLoopOutput 再錄一次。', 'This log can’t judge kS or kV accurately: the mechanism wobbles and there is no feedback output field. Log ClosedLoopOutput like the example code and record again.'))
    } else if (wobble && !(phys.length && !grazing) && !issues.some((i) => ['kG', 'kS', 'kV', 'kA', 'mechanism'].includes(i.key))) {
      issues.push({
        key: 'mechanism',
        // 手臂的角度零點歪掉幾度，資料看起來跟晃動一樣，分不開，兩個都要講（決策 210）
        summary: arm
          ? t(`回授一直在追，前饋怎麼調都解釋不了：可能是手臂的角度零點歪了${cols.feedforwardOutput ? '' : '、GravityType 沒設成 Arm_Cosine'}，或皮帶、鏈條有彈性、太鬆，每次移動都在晃，也可能是 kP 太大。這份日誌看不準 kS、kV、kA。`, `Feedback keeps chasing something no feedforward change can explain: either the arm’s angle zero is off, ${cols.feedforwardOutput ? '' : 'GravityType isn’t Arm_Cosine, '}or a stretchy or loose belt or chain makes it wobble during every move, or kP is too big. This log can’t judge kS, kV or kA accurately.`)
          : t('每次移動時機構都在晃，回授一直在追：多半是皮帶、鏈條有彈性或太鬆，也可能是 kP 太大，不是前饋錯。這份日誌看不準 kS、kV、kA。', 'The mechanism wobbles during every move and feedback keeps chasing it: most likely a stretchy or loose belt or chain, possibly kP too big, not wrong feedforward. This log can’t judge kS, kV or kA accurately.'),
        evidence: [t(`回授裡有 ${V(wobble)} 前饋怎麼調都解釋不了，而且一段一段偏同一邊（感測雜訊不會這樣）`, `${V(wobble)} of the feedback can’t be explained by any feedforward change, and it leans one way for several samples at a time (sensor noise doesn’t do that)`)],
        lookAt: t('速度圖的加速段：實際速度是不是在目標上下繞？電壓圖：回授輸出是不是每次起步都晃幾下才停？', 'Accel sections of the velocity chart: does the actual velocity weave around the target? Voltage chart: does the feedback output swing a few times after every start?'),
        spans: accSpans,
        checklist: [
          ...(arm ? [t('先確認角度零點：手臂放水平時，日誌的角度要是 0°，差 5° 就會這樣', 'Check the angle zero first: with the arm level, the logged angle should be 0°. Being 5° off is enough to cause this')] : []),
          t('把 kP 降一半再錄一次：晃動明顯變小，就是 kP 太大；沒差就是機構', 'Halve kP and record again: if the wobble clearly shrinks, kP is too big; if not, it’s the mechanism'),
          t('斷電後用手推推看：馬達不動、機構還能晃多少？皮帶、鏈條拉緊，鎖緊鬆掉的螺絲', 'With power off, push it by hand: how much does it move while the motor stays still? Tension the belt or chain and tighten loose bolts'),
          t(`Motion Magic 加速度先降到 ${uf.acc(round3(aTyp * 0.5))}，或設 Motion Magic Jerk 讓起步變柔`, `Lower Motion Magic acceleration to ${uf.acc(round3(aTyp * 0.5))} first, or set Motion Magic Jerk for softer starts`),
          t('錄的時候有夾放過遊戲物件嗎？載重中途變了，前饋也會一段準一段不準：空的時候再錄一次', 'Did you pick up or drop a game piece while recording? If the load changes partway, feedforward is right in some parts and wrong in others: record again while empty'),
        ],
      })
    }
    // 往上往下需要的電壓不一樣（摩擦不對稱）：kG、kS 各補一半就是最佳解，不需要 Slot 1
    // kS、kV 分不開時 dKs 是兩者的合併值，不能拿來算往上往下各要多少
    if (issues.some((i) => i.key === 'kG' || i.key === 'kS') && f.separable && !f.ksKvCombined) {
      const upV = gains.kG + f.dKg + gains.kS + f.dKs
      const downV = gains.kG + f.dKg - (gains.kS + f.dKs)
      notes.push(
        t(`等速時往上需要 ${upV.toFixed(2)} V、往下 ${downV.toFixed(2)} V（不含 kV·v）。照建議改 kG、kS，一個 Slot 就夠；改好後還是不過，才考慮往下用 Slot 1。`, `At constant velocity going up needs ${upV.toFixed(2)} V and going down ${downV.toFixed(2)} V (excluding kV·v). Change kG and kS as suggested and one Slot is enough; only if it still fails afterward, consider Slot 1 for going down.`),
      )
    }
    // 前饋誤差迴歸解釋不了、殘差又很大：可能是機構或雜訊
    if (f.fit.sigma > 0.5 && f.fit.r2 < 0.3 && !issues.some((i) => i.key === 'mechanism') && !osc.detected) {
      notes.push(t(`回授輸出有 ${f.fit.sigma.toFixed(2)} V 的變化解釋不了（R² ${f.fit.r2.toFixed(2)}）。如果重錄還是這樣，檢查機構。`, `${f.fit.sigma.toFixed(2)} V of feedback output variation can’t be explained (R² ${f.fit.r2.toFixed(2)}). If it’s still like this after re-recording, check the mechanism.`))
    }
  }

  // ---------- kP、kD ----------
  if (moves.length && !osc.detected) {
    const unsettled = moves.filter((m) => m.settlingTime === null)
    const settleMed = median(moves.map((m) => m.settlingTime ?? 1.5))
    const worstFinal = Math.max(...moves.map((m) => m.finalError))
    const overs = moves.map((m) => m.overshoot)
    const overMed = median(overs)
    const settleSpans = spansWhere(time, (i) => seg.phase[i] === PI.settle)
    // 50 Hz 的延遲讓 kP、kD 有上限，超過只會開始抖：kP 約 0.4·kV/(1.5 格)，kD 約 0.35·kA/一格（決策 213）
    const kPMax = slow ? (0.4 * loop.kV) / (1.5 * period) : Infinity
    const kDMax = slow ? (0.35 * (gains.kA || Math.max(0, loop.kA))) / period : Infinity
    const kPTo = round3(Math.min(Math.max(gains.kP * 1.5, 10), kPMax))
    const kPFull = kPTo < gains.kP * 1.1
    const slowLoop = t('閉迴路在 roboRIO 上跑（50 Hz），延遲讓 kP、kD 再加只會開始抖', 'The loop runs on the roboRIO (50 Hz), and its delay means more kP or kD would only start oscillation')
    if (unsettled.length > 0 || settleMed > 0.3) {
      issues.push({
        key: 'kP',
        summary: t(`軌跡跑完之後，位置要很久才進到目標附近（或停在差一點的地方）：kP 不夠。${arm ? '前饋模型跟真的手臂總有差（重心、負載、摩擦），差的部分只能靠回授補。' : '前饋是常數，高度不同重力不一樣、摩擦不一樣的部分，只能靠回授補。'}`, `After the profile ends, the position takes a long time to get near the target (or stops a little off): kP is too small. ${arm ? 'The feedforward model never perfectly matches the real arm (center of mass, load, friction), and only feedback can make up the difference.' : 'Feedforward is constant, so differences in gravity and friction at different heights can only be made up by feedback.'}`),
        evidence: [
          t(`到位時間中位數 ${settleMed >= 1.5 ? '> 1.5' : settleMed.toFixed(2)} s（容許誤差 ${uf.pos(tol)}）`, `Median settling time ${settleMed >= 1.5 ? '> 1.5' : settleMed.toFixed(2)} s (tolerance ${uf.pos(tol)})`),
          t(`最大殘留誤差 ${uf.pos(worstFinal)}，${unsettled.length}/${moves.length} 次沒到位`, `Largest remaining error ${uf.pos(worstFinal)}; ${unsettled.length}/${moves.length} moves didn’t settle`),
        ],
        lookAt: t('位置圖的到位穩定段：軌跡（虛線）停了以後，實際位置是不是慢慢爬過去、或停在差一點的地方？', 'Settling section of the position chart: after the profile (dashed) stops, does the actual position slowly creep over, or stop a little short?'),
        spans: settleSpans,
        ...(kPFull
          ? {
              checklist: [
                t(`${slowLoop}：不要再加 kP`, `${slowLoop}: don’t add more kP`),
                t('把閉迴路移到 TalonFX 內建的 Motion Magic（1 kHz），kP 才能再加大', 'Move the loop to the TalonFX’s built-in Motion Magic (1 kHz); then kP can go higher'),
                t('用 4F 的兩點法量 kS、kG：前饋越準，剩下要靠 kP 補的越少', 'Measure kS and kG with the two-point method in 4F: the better the feedforward, the less kP has to make up'),
              ],
            }
          : { change: { kind: 'gain' as const, param: 'kP' as const, from: gains.kP, to: kPTo } }),
      })
    }
    if (overMed > tol) {
      const target = suggestedKd(gains)
      const kDTo = round3(Math.min(target > gains.kD * 1.2 ? target : Math.max(gains.kD * 1.5, 0.5), kDMax))
      const kDFull = kDTo < gains.kD * 1.1 || kDTo <= 0
      issues.push({
        key: 'kD',
        summary: kDFull
          ? t(`到位時衝過頭再拉回來。${slowLoop}：把 Motion Magic 放慢，或把閉迴路移到 TalonFX（1 kHz）。`, `Overshoots on arrival and comes back. ${slowLoop}: slow down Motion Magic, or move the loop to the TalonFX (1 kHz).`)
          : t('到位時衝過頭再拉回來：阻尼不夠，加 kD。', 'Overshoots on arrival and comes back: not enough damping, add kD.'),
        evidence: [t(`超過目標的中位數 ${uf.pos(overMed)}（容許 ${uf.pos(tol)}）`, `Median overshoot ${uf.pos(overMed)} (tolerance ${uf.pos(tol)})`), t(`目前 kD = ${gains.kD.toFixed(2)}，建議值由 kA、kP 算阻尼比 0.7`, `Current kD = ${gains.kD.toFixed(2)}; the suggestion uses kA and kP for a damping ratio of 0.7`)],
        lookAt: t('位置圖的到位穩定段：實際位置有沒有超過目標再回來？', 'Settling section of the position chart: does the actual position pass the target and come back?'),
        spans: settleSpans,
        change: kDFull
          ? {
              kind: 'motionMagic',
              cruiseVelocity: { from: motionMagic.cruiseVelocity, to: round3(motionMagic.cruiseVelocity * 0.8) },
              acceleration: { from: motionMagic.acceleration, to: round3(motionMagic.acceleration * 0.8) },
            }
          : { kind: 'gain', param: 'kD', from: gains.kD, to: kDTo },
      })
    }
  }

  issues.sort((a, b) => ISSUE_ORDER.indexOf(a.key) - ISSUE_ORDER.indexOf(b.key))
  // 摩擦和加速都在起步那一刻出現。沒有回授欄位、kA 又錯的時候分不開，kS 等 kA 改好再看（決策 208）
  if (source !== 'logged' && issues.some((i) => i.key === 'kA')) for (let i = issues.length - 1; i >= 0; i--) if (issues[i].key === 'kS' && issues[i].change) issues.splice(i, 1)

  // 馬達已經出不了力的日誌，前饋的數字不可信：先放慢重錄，不同時叫人改參數（決策 208）
  if (issues.some((i) => i.key === 'physical')) for (let i = issues.length - 1; i >= 0; i--) if ((GAIN_KEYS as readonly string[]).includes(issues[i].key)) issues.splice(i, 1)

  // ---------- 看不出來的參數 ----------
  // 沒被點名的參數，要有證據說它「差不多對」才算對；證據不夠就列出來，不能說已經達標（決策 208）
  const unknown: Diagnosis['unknown'] = []
  if (maybeOsc) unknown.push(...GAIN_KEYS.filter((k) => !issues.some((i) => i.key === k)), 'kP')
  else if (physical || issues.some((i) => i.key === 'oscillation' || i.key === 'physical')) {
    // 出力被砍或在振盪：前饋全部等處理完再看
    unknown.push(...GAIN_KEYS.filter((k) => !issues.some((i) => i.key === k)))
    if (!cols.closedLoopOutput && !issues.some((i) => i.key === 'oscillation')) unknown.push('kP')
  } else {
    const said = new Set<string>(issues.flatMap((i) => [i.key, ...(i.alsoAccept ?? [])]))
    const v = Math.max(seg.vScale, 1e-3)
    const a = Math.max(seg.aScale, 1e-3)
    const f = ffError
    // [參數, 換成伏特的倍率, 差多少伏特以內算對, 前饋誤差分析可不可信, 機構量測可不可信]
    const rows = [
      ['kS', 1, 0.1, !slow && !f?.ksKvCombined, plantSpeedOk],
      ['kG', 1, Math.max(0.06, 0.1 * Math.abs(gains.kG)), true, plantOk],
      ['kV', v, Math.max(0.12, 0.07 * Math.abs(gains.kV) * v), !slow && !f?.ksKvCombined, plantSpeedOk],
      ['kA', a, Math.max(0.3, 0.2 * Math.abs(gains.kA) * a), !slow && !f?.noKa, plantOk],
    ] as const
    const wobbly = said.has('mechanism')
    const at = { kS: 0, kG: 1, kV: 2, kA: 3 }
    const dOf = { kS: f?.dKs, kG: f?.dKg, kV: f?.dKv, kA: f?.dKa }
    for (const [k, scale, tol, ffOk, plOk] of rows) {
      if (said.has(k)) continue
      const off: number[] = []
      if (f && ffOk) off.push(Math.abs(dOf[k]!) * scale + 2 * f.se[k] * scale)
      if (plant && plOk) off.push(Math.abs(plant[k] - gains[k]) * scale + 2 * plant.fit.se[at[k]] * scale)
      // kS 要兩種量法都說對；其他的一種量得很準、另一種也沒有差很多就可以。50 Hz 的延遲會蓋掉摩擦、真的機構摩擦不會是 0，這兩種 kS 一律不敢說對
      const sure = k === 'kS' || source !== 'logged' ? !(k === 'kS' && (slow || gains.kS === 0)) && off.length > 0 && Math.max(...off) <= tol : off.length > 0 && Math.min(...off) <= tol && Math.max(...off) <= 1.5 * tol
      // 機構在晃時兩種估法會一起歪，剛好互相同意也不能信
      if (!sure || (wobbly && k !== 'kG')) unknown.push(k)
    }
  }

  // 頂到限制卻找不到別的問題：那就是動作太快，不能說「先處理下面的問題」然後什麼都沒列
  if (physical && !issues.length && !maybeOsc) {
    issues.push(physical)
    if (limitNote >= 0) notes.splice(limitNote, 1)
  }

  return { issues, primary: issues[0] ?? null, unknown, seg, ffError, plant, oscillation: osc, moves, notes }
}

/**
 * 步驟 0 沒過的日誌：不做分析，但如果是在振盪，飽和、跟隨誤差多半是振盪造成的，
 * 直接告訴隊員先降 kP，而不是只說「放慢 Motion Magic」。
 */
export function oscillationBehindRefusal(log: AlignedLog, gains: Slot0Gains, mech: Mechanism = 'elevator'): Issue | null {
  const seg = segment(log)
  const osc = detectOscillation(log, seg, mech)
  if (!osc.detected) return null
  // 振盪到會飽和、限流的程度，電壓來回一定很大；只有零點幾伏的是飽和時電池電壓在晃，不是振盪（決策 194）
  if (osc.voltageRms < 0.5) return null
  if (osc.share < SPARSE_OSC) return null
  const issue = oscillationIssue(osc, gains, 0.5, unitFmt(mech))
  if (isDerivativeNoise(osc, gains)) return gains.kD === 0 ? issue : { ...issue, summary: t('資料檢查沒過，但主因看起來是 kD 放大了雜訊：電壓一直抖、位置沒動。先把 kD 降下來再重錄。', 'Data checks failed, but the main cause looks like kD amplifying noise: voltage keeps jittering while the position stays still. Lower kD first, then re-record.') }
  // 動作太快、出力頂到限制時電壓也會來回。抖得不夠久就分不出來（沒有回授欄位時標準更嚴），不能直接叫人降 kP（決策 211）
  if (osc.share < (log.cols.closedLoopOutput ? 0.25 : 0.5))
    return { ...issue, ...UNSURE_OSC() }
  return {
    ...issue,
    summary: t('資料檢查沒過，但主因看起來是振盪：電壓來回打到上下限。先把 kP 降下來再重錄，不要先去改 Motion Magic。', 'Data checks failed, but the main cause looks like oscillation: the voltage slams between the limits. Lower kP first and re-record; don’t change Motion Magic first.'),
    lookAt: t('電壓圖與位置圖：放大看有沒有一直來回的鋸齒。', 'Voltage and position charts: zoom in for a sawtooth that keeps going back and forth.'),
  }
}

export function describeChange(c: ParamChange, mech: Mechanism = 'elevator'): string {
  if (c.kind === 'motionMagic') {
    const u = unitFmt(mech)
    return t(`Motion Magic 巡航速度 ${u.vel(c.cruiseVelocity.from)} → ${u.vel(c.cruiseVelocity.to)}，加速度 ${u.acc(c.acceleration.from)} → ${u.acc(c.acceleration.to)}`, `Motion Magic cruise velocity ${u.vel(c.cruiseVelocity.from)} → ${u.vel(c.cruiseVelocity.to)}, acceleration ${u.acc(c.acceleration.from)} → ${u.acc(c.acceleration.to)}`)
  }
  return `${c.param} ${round3(c.from)} → ${round3(c.to)}`
}
