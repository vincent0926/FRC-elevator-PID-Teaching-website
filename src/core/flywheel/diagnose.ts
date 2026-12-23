import { fixed } from '../format'
import { t } from '../lang'
import { LOW_BATTERY_SHARE, type CheckItem, type CheckReport } from '../analysis/checks'
import { START_KP, type FlywheelGains } from './flywheel'
import type { FlywheelLog } from './log'

/**
 * 射球飛輪 2F：資料檢查、從日誌推回參數、找出最優先的問題（決策 169）。
 * 速度控制跟位置控制看的東西不一樣：看「轉速穩住時」電壓夠不夠（kS、kV），和「射一發之後」多快回來（kP）。
 * 內部 rad/s，文字一律 rps。門檻是教學用的，不是 FRC 標準。
 */

const TAU = 2 * Math.PI

export type FlywheelIssueKey = 'limit' | 'oscillation' | 'friction' | 'kV' | 'kS' | 'ffUnknown' | 'kI' | 'kP' | 'weak'

export const FLYWHEEL_ISSUE_ORDER: FlywheelIssueKey[] = ['limit', 'oscillation', 'friction', 'kV', 'kS', 'ffUnknown', 'kI', 'kP', 'weak']

export const FLYWHEEL_ISSUE_LABEL: Record<FlywheelIssueKey, string> = {
  limit: t('電壓飽和：目標轉速太高', 'Voltage saturated: target speed too high'),
  oscillation: t('振盪：kP 太大或控制太慢', 'Oscillation: kP too big or loop too slow'),
  friction: t('機構問題：摩擦太大', 'Mechanism problem: too much friction'),
  kV: t('kV 不對', 'kV is wrong'),
  kS: t('kS 不對', 'kS is wrong'),
  ffUnknown: t('前饋不對，但這份日誌分不出是 kS 還是 kV', 'Feedforward is wrong, but this log can’t tell kS and kV apart'),
  kI: t('kI 太大：起步衝過頭', 'kI too big: overshoots on spin-up'),
  kP: t('kP 太小：射完回來太慢', 'kP too small: slow to recover after a shot'),
  weak: t('射完回來太慢，但馬達已經出全力', 'Slow to recover, but the motor is already at full effort'),
}

export interface FlywheelChange {
  param: keyof FlywheelGains
  /** SI */
  from: number
  to: number
}

const UNIT: Record<keyof FlywheelGains, [string, number]> = { kS: ['V', 3], kV: ['V/rps', 4], kA: ['V/(rps/s)', 4], kP: ['V/rps', 2], kI: ['V/rot', 2], kD: ['V/(rps/s)', 4] }
const show = (k: keyof FlywheelGains) => (k === 'kS' ? 1 : TAU)
export const flywheelGainText = (k: keyof FlywheelGains, v: number) => `${fixed(v * show(k), UNIT[k][1])} ${UNIT[k][0]}`
/** 取到畫面顯示的位數（Phoenix 6 單位），存的跟看到的才一樣 */
const roundGain = (k: keyof FlywheelGains, v: number) => Number((Math.max(0, v) * show(k)).toFixed(UNIT[k][1])) / show(k)

export function describeFlywheelChange(c: FlywheelChange): string {
  return `${c.param} ${fixed(c.from * show(c.param), UNIT[c.param][1])} → ${flywheelGainText(c.param, c.to)}`
}

export interface FlywheelIssue {
  key: FlywheelIssueKey
  summary: string
  evidence: string[]
  /** 圖上看哪裡（提示用，不直接說答案） */
  lookAt: string
  spans: [number, number][]
  change?: FlywheelChange
  checklist?: string[]
}

export interface Dip {
  start: number
  /** 回到誤差內的時間；下一段前都沒回來是 null */
  end: number | null
  /** 掉了多少 rad/s */
  depth: number
  /** 回來的途中電流有沒有貼著限制（或電壓貼著電池） */
  pinned: boolean
}

export interface Plateau {
  t0: number
  t1: number
  ref: number
  /** 穩住時的平均：轉速、輸出電壓、前饋（有欄位才有） */
  vel: number
  volts: number
  ff: number | null
  /** 穩住的樣本中電壓貼著電池的比例 */
  saturated: number
  /** 量的那段轉速還在爬或還在掉，不能當成穩住 */
  drifting: boolean
  /** 每秒在平均值上下來回幾次 */
  swings: number
  /** 整段總共來回幾次；很短的一段次數太少，不能說是振盪 */
  crossings: number
  /** 到速後有多少時間離平均值超過 ±2%：連射大部分時間是平的，振盪一直在外面 */
  away: number
  swingSize: number
  /** 到速後，電壓跟上一筆差超過 2 V 的比例 */
  kicks: number
  /** 到速後最多衝過目標多少 rad/s（只看從低轉速爬上來的那一下）。不跟平均比：積分放得慢時平均也被拉高 */
  overshoot: number
  dips: Dip[]
}

/** 穩住時容許的轉速變化：每秒 4% */
const SETTLED_SLOPE = 0.04
const TOL = 0.02
/**
 * 每秒穿過平均值超過這麼多次、大部分時間都在 ±2% 外，才算振盪。真的比賽日誌（連射加量測雜訊）
 * 沒有一段兩個都超過，模擬的振盪都是 16 次以上、66% 以上的時間在外面（決策 188）。
 */
const SWINGING = 14
/** 有一段在振盪時，其他段只要來回超過這麼多次也一起算 */
const SWINGING_TOO = 3

/**
 * 50 Hz 迴圈的振盪每一筆都換邊，日誌也是 50 Hz 時，掉一兩格或時間差一點，數出來的來回次數就會差很多。
 * 電壓不會騙人：模擬的振盪有 93% 以上的取樣一次跳超過 2 V，七十份真的比賽日誌最多 25%（決策 198）。
 */
const KICKING = 0.6
const kicking = (p: Plateau) => p.kicks > KICKING && p.away > 0.3

const oscillating = (ps: Plateau[]) => (ps.some((p) => kicking(p) || (p.swings > SWINGING && p.crossings >= 8 && p.away > 0.6)) ? ps.filter((p) => kicking(p) || p.swings > SWINGING_TOO) : [])
const MIN_REF = 2 * TAU

const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length
const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]

/**
 * 目標轉速不變、而且真的在控制轉速的每一段（決策 188）。真的比賽日誌裡，機構沒在轉時目標還留著，
 * 也有隊伍用 2000 rps 這種到不了的目標代表「開迴路全開」：這些不是資料錯，跳過就好。
 */
export function findPlateaus(log: FlywheelLog, statorLimit = 0): Plateau[] {
  const ps = allPlateaus(log, statorLimit).filter((p) => !(Math.abs(p.volts) < 0.1 && Math.abs(p.vel) < 0.05 * p.ref))
  // 有三分之一以上對得上，才知道不是單位選錯
  const ok = ps.filter((p) => p.vel > 0.5 * p.ref && p.vel < 1.5 * p.ref)
  return ok.length >= ps.length / 3 ? ps.filter((p) => p.vel > 0.1 * p.ref) : ps
}

/** statorLimit 0 = 不知道 */
function allPlateaus(log: FlywheelLog, statorLimit = 0): Plateau[] {
  const { t: time, cols } = log
  const vel = cols.velocity!
  const ref = cols.reference!
  const volts = cols.appliedVolts!
  const on = (i: number) => (!cols.enabled || cols.enabled[i] === 1) && Number.isFinite(ref[i]) && Number.isFinite(volts[i]) && Number.isFinite(vel[i])
  const pinnedV = (i: number) => {
    const s = cols.supplyVoltage?.[i]
    return volts[i] >= (s !== undefined && Number.isFinite(s) ? s : 12) - 0.5
  }
  const out: Plateau[] = []
  let a = 0
  while (a < time.length) {
    if (!on(a) || ref[a] < MIN_REF) {
      a++
      continue
    }
    let b = a
    while (b + 1 < time.length && on(b + 1) && Math.abs(ref[b + 1] - ref[a]) <= 0.005 * ref[a]) b++
    const [i0, i1] = [a, b]
    a = b + 1
    if (time[i1] - time[i0] < 0.4 || i1 - i0 < 12) continue
    const r = ref[i0]
    // 穩住的樣本：前後 3 筆的轉速變化很小
    let settled: number[] = []
    for (let i = i0 + 3; i <= i1 - 3; i++) {
      const dt = time[i + 3] - time[i - 3]
      if (dt > 0 && Math.abs(vel[i + 3] - vel[i - 3]) / dt < SETTLED_SLOPE * r) settled.push(i)
    }
    // 沒有平的地方（一直振盪、一直在爬）就用後半段
    if (settled.length < 5) {
      settled = []
      for (let i = Math.floor((i0 + i1) / 2); i <= i1; i++) settled.push(i)
    }
    const mid = median(settled.map((i) => vel[i]))
    const close = settled.filter((i) => Math.abs(vel[i] - mid) <= 0.03 * r)
    if (close.length >= 5) settled = close
    const level = mean(settled.map((i) => vel[i]))

    let arrive = i0
    while (arrive < i1 && Math.abs(vel[arrive] - level) > TOL * r) arrive++
    // 擺動：超過平均值 ±2% 算過去另一邊。真的日誌裡速度量測的雜訊就有 ±1%，門檻設 1% 會把雜訊當成振盪
    let side = 0
    let crossings = 0
    let far = 0
    let hi = 0
    let lo = 0
    for (let i = arrive; i <= i1; i++) {
      const d = vel[i] - level
      hi = Math.max(hi, d)
      lo = Math.min(lo, d)
      const s = d > 0.02 * r ? 1 : d < -0.02 * r ? -1 : 0
      if (s && side && s !== side) crossings++
      if (s) {
        side = s
        far++
      }
    }
    let kicks = 0
    for (let i = arrive + 1; i <= i1; i++) if (Math.abs(volts[i] - volts[i - 1]) > 2) kicks++
    // 掉速：比平均值低 2.5% 以上，往回找開始掉的地方，往後找回到 2% 以內
    const dips: Dip[] = []
    for (let i = arrive; i <= i1; i++) {
      if (vel[i] >= level - 0.025 * r) continue
      let s = i
      while (s > arrive && vel[s - 1] < level - 0.01 * r) s--
      let e = i
      let depth = 0
      let pins = 0
      let n = 0
      while (e <= i1 && vel[e] < level - TOL * r) {
        depth = Math.max(depth, level - vel[e])
        n++
        if (pinnedV(e) || (statorLimit > 0 && cols.statorCurrent && cols.statorCurrent[e] >= 0.95 * statorLimit)) pins++
        e++
      }
      dips.push({ start: time[Math.max(i0, s - 1)], end: e <= i1 ? time[e] : null, depth, pinned: pins >= n / 2 })
      i = e
    }
    // 射球只會讓轉速變低，所以整段的最高點就是衝過頭的量
    let over = 0
    for (let i = i0; i <= i1; i++) over = Math.max(over, vel[i] - r)
    const dur = Math.max(time[i1] - time[arrive], 0.02)
    out.push({
      t0: time[i0],
      t1: time[i1],
      ref: r,
      // 用中位數：速度有雜訊時，會混進一些剛射完還在追的樣本，平均會被拉高
      vel: median(settled.map((i) => vel[i])),
      volts: median(settled.map((i) => volts[i])),
      ff: cols.feedforwardOutput ? median(settled.map((i) => cols.feedforwardOutput![i])) : null,
      drifting: Math.abs(mean(settled.slice(settled.length >> 1).map((i) => vel[i])) - mean(settled.slice(0, settled.length >> 1).map((i) => vel[i]))) > 0.03 * r,
      saturated: settled.filter(pinnedV).length / settled.length,
      swings: crossings / dur,
      crossings,
      away: far / (i1 - arrive + 1),
      swingSize: (hi - lo) / 2,
      kicks: kicks / Math.max(1, i1 - arrive),
      overshoot: vel[i0] < level - 0.05 * r ? over : 0,
      dips,
    })
  }
  return out
}

/** y = a + b·x；x 至少差 15% 才算得準，不然回傳 null */
function line(pts: { x: number; y: number; w: number }[]): { a: number; b: number } | null {
  if (pts.length < 2) return null
  const xs = pts.map((p) => p.x)
  if (Math.max(...xs) - Math.min(...xs) < 0.15 * Math.max(...xs)) return null
  const W = pts.reduce((s, p) => s + p.w, 0)
  const mx = pts.reduce((s, p) => s + p.w * p.x, 0) / W
  const my = pts.reduce((s, p) => s + p.w * p.y, 0) / W
  const b = pts.reduce((s, p) => s + p.w * (p.x - mx) * (p.y - my), 0) / pts.reduce((s, p) => s + p.w * (p.x - mx) ** 2, 0)
  return { a: my - b * mx, b }
}

/** 實際和目標剛好差 2π、60 倍的段落最多時，說出是哪兩個單位弄混；看不出來回傳 null */
function unitMixUp(ps: Plateau[]): string | null {
  const pairs: [number, string, string][] = [
    [TAU, 'rps', 'rad/s'],
    [60, 'rps', 'rpm'],
    [60 / TAU, 'rad/s', 'rpm'],
  ]
  let best: string | null = null
  // 數幾種目標，不數幾段：「2000 rps 當成全開」會重複很多次，比例只是碰巧
  const kinds = (list: Plateau[]) => new Set(list.map((p) => fixed(p.ref / TAU, 0))).size
  let most = kinds(ps) / 3
  for (const [k, a, b] of pairs)
    for (const f of [k, 1 / k]) {
      const n = kinds(ps.filter((p) => Math.abs(p.vel / p.ref / f - 1) < 0.12))
      if (n < most || (n === most && best)) continue
      most = n
      best = t(`差 ${fixed(f, f < 1 ? 3 : 2)} 倍正好是 ${a} 和 ${b} 弄混：兩個轉速欄位裡有一個單位選錯了，改「欄位對應」表裡的單位再讀一次。`, `A factor of ${fixed(f, f < 1 ? 3 : 2)} is exactly ${a} mixed up with ${b}: one of the two speed fields has the wrong unit. Change it in the field mapping table and read again.`)
    }
  return best
}

export function checkFlywheelLog(log: FlywheelLog, statorLimit: number): CheckReport {
  const { t: time, cols } = log
  const n = time.length
  const items: CheckItem[] = []
  let enabledSeconds = 0
  let active = 0
  const on = (i: number) => !cols.enabled || cols.enabled[i] === 1
  const dts: number[] = []
  for (let i = 0; i < n; i++) {
    if (!on(i)) continue
    active++
    if (i && on(i - 1)) {
      dts.push(time[i] - time[i - 1])
      enabledSeconds += time[i] - time[i - 1]
    }
  }
  const done = () => ({ items, ok: !items.some((i) => i.status === 'fail'), enabledSeconds })
  if (active < 50) {
    items.push({ key: 'enabled', label: t('有效資料', 'Usable data'), status: 'fail', detail: t('Enable 的資料少於 50 筆，沒有東西可以分析。', 'Fewer than 50 enabled samples; nothing to analyze.') })
    return done()
  }
  const ps = findPlateaus(log, statorLimit)
  if (!ps.length) {
    items.push({ key: 'steady', label: t('穩定的目標轉速', 'Steady target speed'), status: 'fail', detail: t('找不到「目標轉速不變、維持 0.4 秒以上」的時段。用固定轉速錄（不要跟著距離一直變），照 4F 單元一的動作重錄。', 'No stretch where the target speed holds still for 0.4 s or more. Record at fixed speeds (not one that follows distance), using the motion in 4F unit 1.') })
    return done()
  }
  const targets = [...new Set(ps.map((p) => fixed(p.ref / TAU, 0)))]
  items.push({ key: 'steady', label: t('穩定的目標轉速', 'Steady target speed'), status: 'pass', detail: t(`找到 ${ps.length} 段：${targets.join('、')} rps。`, `Found ${ps.length}: ${targets.join(', ')} rps.`) })

  const ratio = median(ps.map((p) => p.vel / p.ref))
  const bad = ratio < 0.5 || ratio > 1.5
  const mixed = unitMixUp(ps)
  items.push({
    key: 'unit',
    label: t('單位和方向', 'Units and direction'),
    status: bad ? 'fail' : 'pass',
    detail: bad
      ? t(`穩住時實際轉速是目標的 ${fixed(ratio, 2)} 倍，不合理。${ratio < 0 ? '正負號相反：檢查馬達方向（Inverted）。' : mixed ?? '先檢查兩個轉速欄位的單位（rps、rpm、rad/s）有沒有選錯，再看飛輪有沒有卡住。'}`, `When settled the actual speed is ${fixed(ratio, 2)}× the target, which isn’t plausible. ${ratio < 0 ? 'The signs are opposite: check motor direction (Inverted).' : mixed ?? 'First check the units of the two speed fields (rps, rpm, rad/s), then whether the flywheel is stuck.'}`)
      : t(`穩住時實際轉速是目標的 ${fixed(ratio * 100, 0)}%。`, `When settled the actual speed is ${fixed(ratio * 100, 0)}% of the target.`),
  })

  const two = line(ps.map((p) => ({ x: p.ref, y: 0, w: 1 }))) !== null
  items.push({ key: 'speeds', label: t('兩種以上轉速', 'Two or more speeds'), status: two ? 'pass' : 'warn', detail: two ? t('有，才有機會分出 kS 和 kV。', 'Yes, so kS and kV may be told apart.') : t('只有一種轉速：分不出缺的電壓是固定的（kS）還是跟轉速成正比（kV）。建議再錄一段 60% 轉速。', 'Only one speed: can’t tell whether missing voltage is constant (kS) or proportional to speed (kV). Record another stretch at 60% speed.') })

  // 一直上下擺的那段，每次擺下去都像掉速，不能算
  const calm = oscillating(ps).length ? [] : ps
  const shots = calm.reduce((s, p) => s + p.dips.length, 0)
  items.push({ key: 'shots', label: t('有射球', 'Shots fired'), status: shots ? 'pass' : calm.length ? 'warn' : 'skip', detail: !calm.length ? t('轉速一直在變，數不出射了幾發。', 'The speed never holds still, so shots can’t be counted.') : shots ? t(`看到 ${shots} 次掉速。`, `Saw ${shots} speed drops.`) : t('看不到掉速：沒射球，或飛輪很重、掉得很少。沒有掉速就看不出 kP 夠不夠。', 'No speed drops: no shots, or the flywheel is heavy enough to barely drop. Without drops, kP can’t be judged.') })

  const supply = cols.supplyVoltage
  if (supply) {
    let min = Infinity
    // 一 Enable 就全力起步，第一筆已經被拉低；用最高值代表沒負載時的電壓
    let rest = -Infinity
    let low = 0
    for (let i = 0; i < n; i++) {
      if (!on(i) || !Number.isFinite(supply[i])) continue
      rest = Math.max(rest, supply[i])
      min = Math.min(min, supply[i])
      if (supply[i] < 8) low++
    }
    items.push({ key: 'battery', label: t('電池電壓', 'Battery voltage'), status: low > LOW_BATTERY_SHARE * active ? 'fail' : rest < 12 || min < 9 ? 'warn' : 'pass', detail: t(`沒什麼負載時 ${fixed(rest, 1)} V，最低 ${fixed(min, 1)} V。${rest < 12 ? '電池不夠滿，先充電。' : ''}${min < 8 ? `有 ${fixed((low / active) * 100, 1)}% 的時間低於 8 V，${low > LOW_BATTERY_SHARE * active ? '換電池重錄' : '那幾段馬達沒力，看圖時避開'}。` : ''}`, `${fixed(rest, 1)} V with little load, lowest ${fixed(min, 1)} V. ${rest < 12 ? 'The battery isn’t full; charge it first. ' : ''}${min < 8 ? `Below 8 V for ${fixed((low / active) * 100, 1)}% of the time; ${low > LOW_BATTERY_SHARE * active ? 'change the battery and re-record' : 'the motor is weak there, so skip those stretches on the chart'}.` : ''}`) })
  } else items.push({ key: 'battery', label: t('電池電壓', 'Battery voltage'), status: 'skip', detail: t('沒有對應電池電壓欄位，飽和用 12 V 判斷。', 'No battery voltage field mapped; saturation is judged against 12 V.') })

  const period = median(dts)
  const gap = dts.filter((d) => d > period * 5).reduce((s, d) => s + d, 0) / Math.max(enabledSeconds, 1e-9)
  // 恢復時間約 0.1 s，取樣比 50 ms 慢就看不到
  items.push({ key: 'rate', label: t('取樣和掉資料', 'Sampling and dropouts'), status: gap > 0.05 || period > 0.03 ? 'fail' : gap > 0 || period > 0.025 ? 'warn' : 'pass', detail: t(`每 ${fixed(period * 1000, 0)} ms 一筆，空檔占 ${fixed(gap * 100, 1)}%。${period > 0.025 ? '太慢，射一發的掉速、來回振盪都可能看不到，請用 20 ms 以內重錄。' : ''}`, `One sample every ${fixed(period * 1000, 0)} ms, gaps ${fixed(gap * 100, 1)}%. ${period > 0.025 ? 'Too slow: a shot’s drop or an oscillation may be missed. Record again at 20 ms or faster.' : ''}`) })
  return done()
}

export interface FlywheelEstimate {
  gains: FlywheelGains
  /** 日誌推不出來、沿用 fallback 的 */
  fromFallback: (keyof FlywheelGains)[]
}

/** 從前饋、回授欄位推回機器人當時的參數；沒有前饋欄位就推不出來（null） */
export function estimateFlywheelGains(log: FlywheelLog, fallback: FlywheelGains, plateaus = findPlateaus(log)): FlywheelEstimate | null {
  const ps = plateaus.filter((p) => p.ff !== null)
  if (!ps.length) return null
  const out: FlywheelGains = { ...fallback }
  const missing: (keyof FlywheelGains)[] = ['kA', 'kD']
  const fit = line(ps.map((p) => ({ x: p.ref, y: p.ff!, w: 1 })))
  if (fit) {
    out.kS = roundGain('kS', fit.a)
    out.kV = roundGain('kV', fit.b)
  } else {
    missing.unshift('kS')
    out.kV = roundGain('kV', (ps[0].ff! - fallback.kS) / ps[0].ref)
  }
  // 回授 = kP·誤差 + kI·∫誤差：兩個變數的最小平方
  const { t: time, cols } = log
  const fb = cols.closedLoopOutput
  if (fb) {
    let integ = 0
    let prev: number | null = null
    let [ee, ei, ii, ey, iy] = [0, 0, 0, 0, 0]
    for (let i = 0; i < time.length; i++) {
      const on = !cols.enabled || cols.enabled[i] === 1
      const e = cols.reference![i] - cols.velocity![i]
      if (!on || !Number.isFinite(e) || !Number.isFinite(fb[i])) {
        integ = 0
        prev = null
        continue
      }
      // 梯形積分：起步時誤差變化很快，用矩形會差很多
      if (prev !== null && time[i] - time[i - 1] < 0.2) integ += ((prev + e) / 2) * (time[i] - time[i - 1])
      prev = e
      ee += e * e
      ei += e * integ
      ii += integ * integ
      ey += e * fb[i]
      iy += integ * fb[i]
    }
    const det = ee * ii - ei * ei
    if (det > 1e-9 * ee * ii) {
      const kI = (ee * iy - ei * ey) / det
      // 沒有積分時會推出一點點雜訊，小於 0.05 V/rot 當成 0，kP 單獨再算一次
      const small = kI * TAU < 0.05
      out.kI = small ? 0 : roundGain('kI', kI)
      out.kP = roundGain('kP', small ? ey / ee : (ii * ey - ei * iy) / det)
    } else missing.unshift('kP', 'kI')
  } else missing.unshift('kP', 'kI')
  return { gains: out, fromFallback: missing }
}

export interface FlywheelDiagnosis {
  primary: FlywheelIssue | null
  issues: FlywheelIssue[]
  notes: string[]
  plateaus: Plateau[]
  /** 量到的 kS、kV（SI）；只有一種轉速是 null */
  measured: { kS: number; kV: number } | null
}

/**
 * 分 kS、kV 的直線。比賽中轉速都差不多，電壓又被射球、電池拉來拉去，硬拆會得到 −0.5～1.3 V 的 kS；
 * 截距的標準誤差超過 0.15 V 就說分不出來（決策 190）。
 */
function splitKsKv(ps: Plateau[]): { a: number; b: number } | null {
  const fit = line(ps.map((p) => ({ x: p.vel, y: p.volts, w: 1 })))
  if (!fit || ps.length < 3) return fit
  const mx = mean(ps.map((p) => p.vel))
  const sxx = ps.reduce((s, p) => s + (p.vel - mx) ** 2, 0)
  const s2 = ps.reduce((s, p) => s + (p.volts - fit.a - fit.b * p.vel) ** 2, 0) / (ps.length - 2)
  return Math.sqrt(s2 * (1 / ps.length + mx ** 2 / sxx)) > 0.15 ? null : fit
}

/** 前饋差多少伏特以上才算問題 */
const FF_TOL = 0.12
/** 射完多久內要回來 s（50 Hz 日誌的解析度是 0.02 s） */
export const SLOW_RECOVERY = 0.15
/** kP 到這裡還是慢，就不是 kP 的問題：1 V/rps */
const KP_ENOUGH = 1 / TAU

export function diagnoseFlywheel(log: FlywheelLog, gains: FlywheelGains, opt: { theoryKv?: number; statorLimit?: number } = {}): FlywheelDiagnosis {
  const ps = findPlateaus(log, opt.statorLimit)
  const issues: FlywheelIssue[] = []
  const notes: string[] = []
  const spansAll = ps.map((p): [number, number] => [p.t0, p.t1])
  const rps = (v: number, d = 1) => fixed(v / TAU, d)

  // 振盪時電壓來回打到上限，不是轉不到
  const osc = oscillating(ps)
  const sat = ps.filter((p) => !osc.includes(p) && p.saturated > 0.5 && !p.drifting && p.vel < 0.985 * p.ref)
  if (sat.length) {
    const p = sat[0]
    issues.push({
      key: 'limit',
      summary: t(`目標 ${rps(p.ref)} rps，輸出貼著電池電壓還是只到 ${rps(p.vel)} rps。`, `Target ${rps(p.ref)} rps, but with output pinned to battery voltage it only reaches ${rps(p.vel)} rps.`),
      evidence: [t(`穩住時電壓 ${fixed(p.volts, 1)} V，${fixed(p.saturated * 100, 0)}% 的時間飽和`, `Settled voltage ${fixed(p.volts, 1)} V, saturated ${fixed(p.saturated * 100, 0)}% of the time`)],
      lookAt: t('把輸出電壓跟電池電壓放在一起看，再看轉速有沒有到目標', 'Compare output voltage with battery voltage, then check whether the speed reaches the target'),
      spans: sat.map((x) => [x.t0, x.t1]),
      checklist: [t('馬達已經出全力，調 PID 沒有用', 'The motor is at full effort; tuning PID won’t help'), t('降低目標轉速，至少留 15% 電壓給回授用', 'Lower the target speed, leaving at least 15% of the voltage for feedback'), t('真的需要這麼快：改齒比（加速傳動）或輪子換大一點', 'Really need that speed: change the gear ratio (speed up) or use a bigger wheel')],
    })
  }

  if (osc.length) {
    const p = osc[0]
    issues.push({
      key: 'oscillation',
      summary: t(`轉速在 ${rps(p.vel)} rps 上下來回擺，停不下來。`, `Speed keeps swinging around ${rps(p.vel)} rps and never settles.`),
      evidence: [
        kicking(p)
          ? t(`幅度約 ±${rps(p.swingSize)} rps，${fixed(p.kicks * 100, 0)}% 的取樣電壓一次跳超過 2 V`, `Roughly ±${rps(p.swingSize)} rps, and voltage jumps more than 2 V on ${fixed(p.kicks * 100, 0)}% of the samples`)
          : t(`每秒來回 ${fixed(p.swings / 2, 0)} 次，幅度約 ±${rps(p.swingSize)} rps`, `About ${fixed(p.swings / 2, 0)} cycles per second, roughly ±${rps(p.swingSize)} rps`),
      ],
      lookAt: t('看沒有射球的時候：轉速有沒有平下來？電壓有沒有跟著一起跳？', 'Look between shots: does the speed go flat? Does the voltage jump along with it?'),
      spans: osc.map((x) => [x.t0, x.t1]),
      change: gains.kP > 0 ? { param: 'kP', from: gains.kP, to: roundGain('kP', gains.kP / 2) } : undefined,
      checklist: [t('閉迴路在 roboRIO（50 Hz）跑的話，改放 TalonFX（VelocityVoltage，1 kHz），能用的 kP 會大很多', 'If the loop runs on the roboRIO (50 Hz), move it to the TalonFX (VelocityVoltage, 1 kHz); it tolerates a much larger kP')],
    })
  }

  // 前饋：穩住時轉速不變，電壓全部用來抵摩擦和反電動勢，V = kS + kV·ω，跟回授參數無關
  const clean = ps.filter((p) => !sat.includes(p) && !osc.includes(p) && !p.drifting)
  const fit = splitKsKv(clean)
  const measured = fit ? { kS: fit.a, kV: fit.b } : null
  if (measured) {
    const top = Math.max(...clean.map((p) => p.vel))
    const dS = measured.kS - gains.kS
    const dV = (measured.kV - gains.kV) * top
    // 整場比賽有幾十段，列最慢、最快幾段就好
    const sorted = [...clean].sort((x, y) => x.vel - y.vel)
    const more = clean.length > 4
    const shown = more ? [sorted[0], sorted[clean.length >> 1], sorted[clean.length - 1]] : clean
    const ev = [t(`${shown.map((p) => `${rps(p.vel)} rps 要 ${fixed(p.volts, 2)} V`).join('、')}${more ? `…共 ${clean.length} 段` : ''} → 量到 kS ${fixed(measured.kS, 2)} V、kV ${flywheelGainText('kV', measured.kV)}`, `${shown.map((p) => `${rps(p.vel)} rps takes ${fixed(p.volts, 2)} V`).join(', ')}${more ? `… (${clean.length} stretches)` : ''} → measured kS ${fixed(measured.kS, 2)} V, kV ${flywheelGainText('kV', measured.kV)}`)]
    if (measured.kS > 0.8)
      issues.push({
        key: 'friction',
        summary: t(`光是抵銷摩擦就要 ${fixed(measured.kS, 2)} V，飛輪不該這麼難轉。`, `It takes ${fixed(measured.kS, 2)} V just to beat friction; a flywheel shouldn’t be this hard to turn.`),
        evidence: ev,
        lookAt: t('比較兩種轉速穩住時的電壓：把它們連成直線，轉速 0 的地方還剩多少伏特？', 'Compare settled voltage at the two speeds: extend the line to zero speed. How many volts are left?'),
        spans: spansAll,
        checklist: [t('斷電後用手轉飛輪，應該很順、放手還會轉一陣子', 'With power off, spin the wheel by hand: it should turn freely and coast'), t('檢查軸承、皮帶太緊、輪子磨到導板', 'Check bearings, over-tight belts and the wheel rubbing the hood'), t('多顆馬達時檢查 Follower 方向，反了會互相對抗', 'With several motors, check follower direction: a reversed one fights the others')],
      })
    const ff = (key: 'kV' | 'kS', d: number): FlywheelIssue => ({
      key,
      summary:
        key === 'kV'
          ? t(`kV ${d > 0 ? '太小' : '太大'}：最高轉速那一段前饋${d > 0 ? '少' : '多'}給 ${fixed(Math.abs(d), 2)} V，而且轉速越高差越多。`, `kV is too ${d > 0 ? 'small' : 'big'}: at the top speed feedforward gives ${fixed(Math.abs(d), 2)} V too ${d > 0 ? 'little' : 'much'}, and the gap grows with speed.`)
          : t(`kS ${d > 0 ? '太小' : '太大'}：不管哪個轉速，前饋都${d > 0 ? '少' : '多'}給約 ${fixed(Math.abs(d), 2)} V。`, `kS is too ${d > 0 ? 'small' : 'big'}: at every speed feedforward gives about ${fixed(Math.abs(d), 2)} V too ${d > 0 ? 'little' : 'much'}.`),
      evidence: ev,
      lookAt: t('看轉速穩住、沒有射球的時候：回授（紅線）離 0 多遠？兩種轉速差得一樣多，還是轉越快差越多？', 'Look where the speed is settled with no shots: how far is feedback (red) from 0? Is it the same at both speeds, or bigger when faster?'),
      spans: spansAll,
      change: { param: key, from: gains[key], to: roundGain(key, measured[key]) },
    })
    const both: ['kV' | 'kS', number][] = [['kV', dV], ['kS', dS]]
    // 雜訊會讓 kS 多一點、kV 少一點（或相反）：在實際用的轉速互相抵銷，前饋其實是準的，不叫人改（決策 197）
    const low = Math.min(...clean.map((p) => p.vel))
    const wrong = Math.max(Math.abs(dS + (dV * low) / top), Math.abs(dS + dV)) > FF_TOL
    const found = both.filter(([, d]) => wrong && Math.abs(d) > FF_TOL).sort((x, y) => Math.abs(y[1]) - Math.abs(x[1]))
    issues.push(...found.map(([k, d]) => ff(k, d)))
    if (opt.theoryKv && Math.abs(measured.kV / opt.theoryKv - 1) > 0.15)
      notes.push(t(`量到的 kV 跟 1F 理論值差 ${fixed((measured.kV / opt.theoryKv - 1) * 100, 0)}%：檢查 1F 的馬達型號、齒比，還有程式的 SensorToMechanismRatio。`, `Measured kV is ${fixed((measured.kV / opt.theoryKv - 1) * 100, 0)}% off the 1F theory: check the motor model and gear ratio in 1F, and SensorToMechanismRatio in the code.`))
  } else if (clean.length && !osc.length) {
    // 很多段時拿差距在中間的那一段當代表
    const missOf = (x: Plateau) => x.volts - (gains.kS + gains.kV * x.vel)
    const p = [...clean].sort((x, y) => missOf(x) - missOf(y))[clean.length >> 1]
    const miss = missOf(p)
    if (Math.abs(miss) > FF_TOL)
      issues.push({
        key: 'ffUnknown',
        summary: t(`${rps(p.vel)} rps 穩住時前饋${miss > 0 ? '少' : '多'}給 ${fixed(Math.abs(miss), 2)} V。`, `Settled at ${rps(p.vel)} rps, feedforward gives ${fixed(Math.abs(miss), 2)} V too ${miss > 0 ? 'little' : 'much'}.`),
        evidence: [t(`要 ${fixed(p.volts, 2)} V，前饋給 ${fixed(gains.kS + gains.kV * p.vel, 2)} V`, `Needs ${fixed(p.volts, 2)} V, feedforward gives ${fixed(gains.kS + gains.kV * p.vel, 2)} V`)],
        lookAt: t('看轉速穩住時回授離 0 多遠，再看有幾種目標轉速', 'See how far feedback is from 0 when settled, then count how many target speeds there are'),
        spans: spansAll,
        checklist: [t('再錄一份：同一次裡用兩種轉速（例如 60% 和 100%），各穩住 1 秒以上', 'Record again with two speeds in one run (e.g. 60% and 100%), holding each for over 1 s')],
      })
  }

  const over = ps.filter((p) => p.overshoot > 0.04 * p.ref && !osc.includes(p))
  if (over.length && gains.kI > 0) {
    const p = over[0]
    issues.push({
      key: 'kI',
      summary: t(`起步衝過頭 ${rps(p.overshoot)} rps（${fixed((p.overshoot / p.ref) * 100, 0)}%）才慢慢掉回來。`, `Spin-up overshoots by ${rps(p.overshoot)} rps (${fixed((p.overshoot / p.ref) * 100, 0)}%), then slowly falls back.`),
      evidence: [t(`kI = ${flywheelGainText('kI', gains.kI)}：起步那段誤差很大，積分一直累積，到速後還在推`, `kI = ${flywheelGainText('kI', gains.kI)}: the error is large during spin-up, so the integral builds up and keeps pushing after arrival`)],
      lookAt: t('看剛到目標轉速的那一下：實線有沒有超過虛線？回授要多久才放掉？', 'Look right as it reaches the target: does the solid line pass the dashed one? How long until feedback lets go?'),
      spans: over.map((x) => [x.t0, Math.min(x.t1, x.t0 + 1)]),
      change: { param: 'kI', from: gains.kI, to: 0 },
    })
  }

  const dips = ps.filter((p) => !osc.includes(p) && !sat.includes(p)).flatMap((p) => p.dips.filter((d) => d.end !== null || p.t1 - d.start > SLOW_RECOVERY).map((d) => ({ ...d, time: (d.end ?? p.t1) - d.start })))
  if (dips.length) {
    const typical = median(dips.map((d) => d.time))
    const depth = median(dips.map((d) => d.depth))
    if (typical > SLOW_RECOVERY) {
      const weak = dips.filter((d) => d.pinned).length > dips.length / 2 || gains.kP >= KP_ENOUGH
      const common = {
        evidence: [t(`${dips.length} 次掉速，一般掉 ${rps(depth)} rps、${fixed(typical, 2)} 秒才回到 2% 以內`, `${dips.length} drops, typically ${rps(depth)} rps and ${fixed(typical, 2)} s to get back within 2%`)],
        spans: dips.map((d): [number, number] => [d.start, d.start + d.time]),
      }
      issues.push(
        weak
          ? { key: 'weak', summary: t('射完回來很慢，可是電流（或電壓）已經貼著上限，或 kP 已經很大。', 'Slow to recover, yet current (or voltage) is already at its limit, or kP is already large.'), ...common, lookAt: t('看掉速那一段的電流：有沒有平平地貼在限制上？', 'Look at current during the drop: is it flat against the limit?'), checklist: [t('換更重的飛輪：每一發掉得比較少（但起步變慢）', 'Use a heavier flywheel: each shot drops it less (but spin-up is slower)'), t('加馬達，或把 Stator 電流限制調高（注意溫度和電池）', 'Add a motor, or raise the stator current limit (mind heat and battery)'), t('射慢一點：等回到誤差內再送下一顆', 'Shoot slower: wait until it’s back in tolerance before feeding')] }
          : { key: 'kP', summary: t(`射一發之後要 ${fixed(typical, 2)} 秒才回來，馬達還有餘力。`, `After a shot it takes ${fixed(typical, 2)} s to come back, and the motor has effort to spare.`), ...common, lookAt: t('看每次掉速：多久回到虛線？這段時間電流有沒有用滿？', 'Look at each drop: how long until it’s back on the dashed line? Is the current maxed out during that time?'), change: { param: 'kP', from: gains.kP, to: roundGain('kP', Math.min(KP_ENOUGH, Math.max(START_KP, gains.kP * 2))) } },
      )
    }
  } else notes.push(t('這份日誌沒有可用的掉速，看不出 kP 夠不夠。射幾發再錄一次。', 'No usable speed drops in this log, so kP can’t be judged. Record again with a few shots.'))

  // 前饋兩項照差多少伏特排，其他照固定順序
  const rank = (k: FlywheelIssueKey) => FLYWHEEL_ISSUE_ORDER.indexOf(k === 'kS' ? 'kV' : k)
  issues.sort((x, y) => rank(x.key) - rank(y.key))
  return { primary: issues[0] ?? null, issues, notes, plateaus: ps, measured }
}

/** 4F「兩種轉速法」：兩個轉速（rad/s）穩住時的電壓 → kS、kV */
export function twoSpeedKsKv(w1: number, v1: number, w2: number, v2: number): { kS: number; kV: number } | { error: string } {
  if (![w1, v1, w2, v2].every(Number.isFinite)) return { error: t('四個數字都要填。', 'Fill in all four numbers.') }
  if (w1 <= 0 || w2 <= 0 || Math.abs(w2 - w1) < 0.15 * Math.max(w1, w2)) return { error: t('兩個轉速要大於 0，而且至少差 15%，不然算不準。', 'Both speeds must be above 0 and at least 15% apart, or the result won’t be accurate.') }
  const kV = (v2 - v1) / (w2 - w1)
  if (kV <= 0) return { error: t('轉得快的電壓應該比較大。檢查是不是填反了。', 'The faster speed should need more voltage. Check whether they’re swapped.') }
  const kS = v1 - kV * w1
  if (kS < -0.1) return { error: t('算出來 kS 是負的，不合理：確認兩次都等轉速穩住才讀電壓。', 'kS comes out negative, which isn’t possible: make sure the speed had settled both times before reading the voltage.') }
  return { kS: Math.max(0, kS), kV }
}
