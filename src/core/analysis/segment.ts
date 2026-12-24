import type { AlignedLog } from '../log/fieldMap'
import { t } from '../lang'

/**
 * 步驟 1 的切段：依「參考」速度與加速度把每一筆資料分成
 *   靜止保持、加速、等速、減速、到位穩定（移動結束後的一段時間）
 * 往上、往下分開標記。相位交界的樣本標成 transition，不拿來迴歸（差分出來的參考加速度在那裡不準）。
 */

export const PHASES = ['off', 'hold', 'accel', 'cruise', 'decel', 'settle', 'transition'] as const
export type Phase = (typeof PHASES)[number]
export const PHASE_LABEL: Record<Phase, string> = {
  off: t('未 Enable', 'Not enabled'),
  hold: t('靜止保持', 'Holding'),
  accel: t('加速', 'Accelerating'),
  cruise: t('等速', 'Cruising'),
  decel: t('減速', 'Decelerating'),
  settle: t('到位穩定', 'Settling'),
  transition: t('交界', 'Transition'),
}
const P = Object.fromEntries(PHASES.map((p, i) => [p, i])) as Record<Phase, number>

export interface MoveSpan {
  dir: 1 | -1
  start: number
  /** 軌跡結束（參考速度回到 0）的時間 */
  profileEnd: number
  /** 到位穩定段結束的時間 */
  end: number
  startIdx: number
  profileEndIdx: number
  endIdx: number
  goal: number
}

export interface Segments {
  /** 每筆資料的相位（PHASES 的索引） */
  phase: Uint8Array
  /** 參考速度方向：1 往上、-1 往下、0 停 */
  dir: Int8Array
  vref: Float64Array
  aref: Float64Array
  moves: MoveSpan[]
  /** 參考加速度的量級（m/s²），給門檻用 */
  aScale: number
  vScale: number
}

export interface SegmentOptions {
  /** 軌跡結束後算「到位穩定」的時間（s） */
  settleWindow?: number
}

function derivative(t: Float64Array, y: Float64Array): Float64Array {
  const n = y.length
  const d = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1)
    const b = Math.min(n - 1, i + 1)
    const dt = t[b] - t[a]
    d[i] = dt > 0 && Number.isFinite(y[a]) && Number.isFinite(y[b]) ? (y[b] - y[a]) / dt : 0
  }
  return d
}

function percentileAbs(x: Float64Array, q: number): number {
  const v = Array.from(x, Math.abs).filter(Number.isFinite).sort((a, b) => a - b)
  return v.length ? v[Math.min(v.length - 1, Math.floor(q * v.length))] : 0
}

/**
 * 不在位置閉迴路的樣本：控制器的參考讀出來剛好是 0，跟機構停在哪裡無關（決策 183、200）。
 * 這段「目標 − 位置」不是跟隨誤差，不能拿來檢查或分析。算這幾種：
 * - 還沒下過目標：輸出也是 0
 * - 開迴路（歸零、手動給電壓）：前饋、回授都剛好是 0
 * - 沒記前饋、回授時：Enable 之後一直是 0，然後一次跳到機構目前的位置
 */
export function noGoalMask(log: AlignedLog): Uint8Array {
  const { t: time, cols } = log
  const { reference: r, position: p, appliedVolts: u, enabled: en, feedforwardOutput: ff, closedLoopOutput: fb } = cols
  const n = time.length
  const out = new Uint8Array(n)
  if (!r || !p || !u) return out
  const off = (i: number) => (!!en && en[i] !== 1) || !Number.isFinite(r[i])
  for (let i = 0; i < n; i++) {
    if (off(i) || r[i] !== 0) continue
    const a = i
    while (i + 1 < n && r[i + 1] === 0 && !off(i + 1)) i++
    const idle = (k: number) => (Math.abs(u[k]) < 0.02 && Math.abs(p[k]) > 0.05) || (!!ff && !!fb && ff[k] === 0 && fb[k] === 0)
    const next = i + 1
    const jumpsToHere = (a === 0 || off(a - 1)) && next < n && !off(next) && Math.abs(r[next]) > 0.05 && Math.abs(r[next] - p[next]) < 0.3 * Math.abs(r[next])
    for (let k = a; k <= i; k++) if (jumpsToHere || idle(k)) out[k] = 1
    // 每個 CAN 訊號更新的時間不同，頭尾幾格的電壓、前饋可能對不上
    if (out.subarray(a, i + 1).includes(1)) for (let k = a; k <= i; k++) if (k - a < 3 || i - k < 3) out[k] = 1
  }
  return out
}

export function phaseIs(seg: Segments, i: number, ...ps: Phase[]): boolean {
  return ps.some((p) => seg.phase[i] === P[p])
}

export function segment(log: AlignedLog, opt: SegmentOptions = {}): Segments {
  const { t: time, cols } = log
  const n = time.length
  const settleWindow = opt.settleWindow ?? 0.5
  const ref = cols.reference
  if (!ref) throw new Error(t('缺少目標位置欄位，無法切段', 'Missing the target position field, so it can’t be segmented'))
  const noGoal = noGoalMask(log)
  // 目標從 0 跳回真的值時，差分會冒出一個假的速度
  const goal = Float64Array.from(ref, (v, i) => (noGoal[i] || (cols.enabled && cols.enabled[i] !== 1) ? NaN : v))
  const vref = cols.referenceSlope ? Float64Array.from(cols.referenceSlope, (v) => (Number.isFinite(v) ? v : 0)) : derivative(time, goal)
  const aref = derivative(time, vref)
  const vScale = percentileAbs(vref, 0.98)
  // 只在移動中找加速度量級，靜止時的 0 會把百分位拉低
  const movingAref = Float64Array.from(aref.filter((_, i) => Math.abs(vref[i]) > 0.05 * vScale))
  const aScale = movingAref.length ? percentileAbs(movingAref, 0.9) : 0
  const vTh = Math.max(0.005, 0.02 * vScale)
  // 加速段比一格取樣還短時 aScale 只剩雜訊，門檻要有下限，不然等速段會被雜訊切成加減速
  const aTh = Math.max(0.3 * aScale, 0.2)

  const raw = new Uint8Array(n)
  const dir = new Int8Array(n)
  const en = cols.enabled
  for (let i = 0; i < n; i++) {
    if ((en && en[i] !== 1) || noGoal[i]) {
      raw[i] = P.off
      continue
    }
    const v = vref[i]
    if (Math.abs(v) <= vTh) {
      raw[i] = P.hold
      continue
    }
    dir[i] = v > 0 ? 1 : -1
    const a = aref[i]
    raw[i] = Math.abs(a) < aTh ? P.cruise : Math.sign(a) === Math.sign(v) ? P.accel : P.decel
  }

  // 找移動段，軌跡結束後 settleWindow 內標成到位穩定
  const moves: MoveSpan[] = []
  const phase = raw.slice()
  let i = 0
  while (i < n) {
    if (raw[i] === P.hold || raw[i] === P.off) {
      i++
      continue
    }
    const startIdx = i
    const d = dir[i] as 1 | -1
    while (i < n && raw[i] !== P.hold && raw[i] !== P.off && dir[i] === d) i++
    const profileEndIdx = Math.min(n - 1, i)
    let endIdx = profileEndIdx
    while (endIdx + 1 < n && raw[endIdx + 1] === P.hold && time[endIdx + 1] - time[profileEndIdx] <= settleWindow) endIdx++
    for (let k = profileEndIdx; k <= endIdx; k++) if (raw[k] === P.hold) phase[k] = P.settle
    moves.push({
      dir: d,
      start: time[startIdx],
      profileEnd: time[profileEndIdx],
      end: time[endIdx],
      startIdx,
      profileEndIdx,
      endIdx,
      goal: ref[profileEndIdx],
    })
  }

  // 交界：前後相位不同的樣本（含移動方向改變）。
  // 緊鄰移動段的靜止樣本也算：差分出來的參考加速度會糊到那一格
  const moving = (x: number) => x === P.accel || x === P.cruise || x === P.decel
  for (let k = 1; k < n - 1; k++) {
    if (phase[k] === P.off) continue
    if (raw[k - 1] !== raw[k] || raw[k + 1] !== raw[k]) {
      if (moving(raw[k]) || moving(raw[k - 1]) || moving(raw[k + 1])) phase[k] = P.transition
    }
  }

  return { phase, dir, vref, aref, moves, aScale, vScale }
}

/** 把某些相位的樣本整理成時段（給圖表標示）。 */
export function spansWhere(t: Float64Array, pred: (i: number) => boolean): [number, number][] {
  const out: [number, number][] = []
  let s = -1
  for (let i = 0; i < t.length; i++) {
    const on = pred(i)
    if (on && s < 0) s = i
    if (!on && s >= 0) {
      out.push([t[s], t[i - 1]])
      s = -1
    }
  }
  if (s >= 0) out.push([t[s], t[t.length - 1]])
  return out
}
