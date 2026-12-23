import { t } from '../lang'
import { sameMechanism, sharedFolders, timeBase, trimToEnabled } from '../log/fieldMap'
import type { Series, WpilogEntryInfo } from '../log/reader'
import { NUMERIC_TYPES } from '../log/wpilog'
import { WpilogWriter } from '../log/wpilogWriter'
import { computeFlywheelFeedforward, DEFAULT_KNOBS, DEFAULT_PLAN, simulateFlywheel, type FlywheelGains, type FlywheelKnobs, type FlywheelMechanism, type FlywheelSimResult } from './flywheel'

/**
 * 射球飛輪的日誌：速度控制，沒有位置，所以不用電梯、手臂的欄位表（決策 169）。
 * 內部轉速一律 rad/s；日誌存 rps、rpm 時用倍率換。
 */

const TAU = 2 * Math.PI

export type FlywheelRole = 'velocity' | 'reference' | 'appliedVolts' | 'feedforwardOutput' | 'closedLoopOutput' | 'statorCurrent' | 'supplyVoltage' | 'enabled'

export interface FlywheelRoleDef {
  key: FlywheelRole
  label: string
  unit: string
  required: boolean
  /** 轉速：要選單位 */
  speed: boolean
  /** 由精準到寬鬆 */
  patterns: RegExp[]
}

export const FLYWHEEL_ROLES: FlywheelRoleDef[] = [
  { key: 'velocity', label: t('實際轉速', 'Actual speed'), unit: 'rad/s', required: true, speed: true, patterns: [/(flywheel|shooter).*\/Velocity(RadPerSec|RPS|RPM|RotPerSec)?$/i, /\/Velocity(RadPerSec|RPS|RPM|RotPerSec)$/i, /(flywheel|shooter).*velocity/i, /\/velocity$/i] },
  { key: 'reference', label: t('目標轉速', 'Target speed'), unit: 'rad/s', required: true, speed: true, patterns: [/\/ClosedLoopReference(RadPerSec|RPS|RPM|RotPerSec)?$/i, /(flywheel|shooter).*(setpoint|target|goal|reference)/i, /(setpoint|target|goal)\w*$/i] },
  { key: 'appliedVolts', label: t('輸出電壓', 'Output voltage'), unit: 'V', required: true, speed: false, patterns: [/(flywheel|shooter).*(AppliedVolts|MotorVoltages?)$/i, /\/(AppliedVolts|MotorVoltages?)$/i, /appliedvolt/i] },
  { key: 'feedforwardOutput', label: t('前饋輸出', 'Feedforward output'), unit: 'V', required: false, speed: false, patterns: [/ClosedLoopFeedForward(Volts)?$/i, /feedforward(volts|output)?$/i] },
  { key: 'closedLoopOutput', label: t('回授輸出（P+I+D）', 'Feedback output (P+I+D)'), unit: 'V', required: false, speed: false, patterns: [/ClosedLoopOutput(Volts)?$/i, /feedback(volts|output)?$/i] },
  { key: 'statorCurrent', label: t('Stator 電流', 'Stator current'), unit: 'A', required: false, speed: false, patterns: [/(flywheel|shooter).*StatorCurrents?(Amps)?$/i, /statorcurrent/i] },
  { key: 'supplyVoltage', label: t('電池電壓', 'Battery voltage'), unit: 'V', required: false, speed: false, patterns: [/(flywheel|shooter).*\/SupplyVoltage$/i, /BatteryVoltage$/i, /SupplyVoltage$/i] },
  { key: 'enabled', label: t('Enable 狀態', 'Enabled'), unit: '', required: false, speed: false, patterns: [/DriverStation\/Enabled$/i, /enabled$/i] },
]

/** 轉速單位 → rad/s 的倍率 */
export const SPEED_UNITS = [
  { id: 'rad', label: 'rad/s', scale: 1 },
  { id: 'rps', label: 'rps', scale: TAU },
  { id: 'rpm', label: 'rpm', scale: TAU / 60 },
] as const

export type FlywheelMapping = Record<FlywheelRole, { entry: string | null; scale: number }>

/** 看欄位名稱猜單位；沒寫單位的當成 rps（Phoenix 6 的原始單位） */
export function guessSpeedScale(name: string): number {
  if (/rad/i.test(name)) return 1
  if (/rpm|perminute|permin/i.test(name)) return TAU / 60
  return TAU
}

const usable = (r: FlywheelRoleDef, e: WpilogEntryInfo) => NUMERIC_TYPES.has(e.type) && e.count > 0 && (r.key === 'enabled') === (e.type === 'boolean')

export function flywheelOptions(r: FlywheelRoleDef, entries: WpilogEntryInfo[]): WpilogEntryInfo[] {
  return entries.filter((e) => usable(r, e))
}

const WHEEL = /fly ?wheel|shooter/i
const NOT_WHEEL = /offset|error|hood|turret|pivot|index|feeder|kicker|roller|intake|drive|swerve/i

export function suggestFlywheelMapping(entries: WpilogEntryInfo[], previous?: Partial<FlywheelMapping>): FlywheelMapping {
  const map = Object.fromEntries(FLYWHEEL_ROLES.map((r) => [r.key, { entry: null, scale: 1 }])) as FlywheelMapping
  const taken = new Set<string>()
  for (const r of FLYWHEEL_ROLES) {
    const p = previous?.[r.key]
    if (p?.entry && entries.some((e) => e.name === p.entry && usable(r, e))) {
      map[r.key] = { entry: p.entry, scale: p.scale }
      taken.add(p.entry)
    }
  }
  for (const r of FLYWHEEL_ROLES) {
    if (map[r.key].entry) continue
    const main = r.key === 'velocity' ? null : map.velocity.entry
    const anywhere = r.key === 'supplyVoltage' || r.key === 'enabled'
    let best: WpilogEntryInfo | null = null
    let bestScore = 0
    for (const e of entries) {
      if (!usable(r, e) || taken.has(e.name)) continue
      const i = r.patterns.findIndex((p) => p.test(e.name))
      if (i < 0) continue
      // 決策 187：不拿別的機構的電壓、電流來湊；差值、跟隨馬達、同一個資料夾的砲台角度都不要
      if (!anywhere && (NOT_WHEEL.test(e.name) || !(r.key === 'velocity' || sameMechanism(e.name, main, WHEEL)))) continue
      let s = 100 - 10 * i
      if (/fly ?wheel/i.test(e.name)) s += 15
      if (/follower/i.test(e.name)) s -= 8
      if (/RealOutputs|ReplayOutputs/i.test(e.name) && r.key !== 'reference') s -= 30
      if (main && !anywhere) s += 6 * sharedFolders(e.name, main)
      if (s > bestScore) {
        best = e
        bestScore = s
      }
    }
    if (!best) continue
    map[r.key] = { entry: best.name, scale: r.speed ? guessSpeedScale(best.name) : 1 }
    taken.add(best.name)
  }
  return map
}

export const missingFlywheelRoles = (m: FlywheelMapping) => FLYWHEEL_ROLES.filter((r) => r.required && !m[r.key].entry)

/** 瀏覽器存的欄位對應：只留認得的角色、型別對的 */
export function parseFlywheelMapping(raw: unknown): Partial<FlywheelMapping> | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined
  const out: Partial<FlywheelMapping> = {}
  for (const r of FLYWHEEL_ROLES) {
    const m = (raw as Record<string, unknown>)[r.key]
    if (typeof m !== 'object' || m === null) continue
    const { entry, scale } = m as Record<string, unknown>
    if ((typeof entry === 'string' || entry === null) && typeof scale === 'number' && Number.isFinite(scale) && scale !== 0) out[r.key] = { entry, scale }
  }
  return out
}

export interface FlywheelLog {
  t: Float64Array
  cols: Partial<Record<FlywheelRole, Float64Array>>
}

/** 時間軸見 timeBase，欄位用上一筆的值（AdvantageKit 只在數值改變時寫入，不能內插） */
export function alignFlywheel(series: Map<string, Series>, map: FlywheelMapping): FlywheelLog {
  const base = map.velocity.entry ? series.get(map.velocity.entry) : undefined
  if (!base || !base.t.length) throw new Error(t('缺少轉速欄位，無法對齊', 'Missing the speed field, so the data can’t be aligned'))
  const time = timeBase(series, base)
  const cols: FlywheelLog['cols'] = {}
  for (const r of FLYWHEEL_ROLES) {
    const m = map[r.key]
    const s = m.entry ? series.get(m.entry) : undefined
    if (!s || !s.t.length) continue
    const out = new Float64Array(time.length)
    let j = 0
    for (let i = 0; i < time.length; i++) {
      while (j + 1 < s.t.length && s.t[j + 1] <= time[i]) j++
      out[i] = s.t[j] <= time[i] ? s.v[j] * m.scale : NaN
    }
    cols[r.key] = out
  }
  return trimToEnabled({ t: time, cols })
}

// ---------- 用模擬產生範例日誌 ----------

export const FLYWHEEL_SAMPLE_KEYS: Record<FlywheelRole, string> = {
  velocity: '/Flywheel/VelocityRadPerSec',
  reference: '/Flywheel/ClosedLoopReferenceRadPerSec',
  appliedVolts: '/Flywheel/AppliedVolts',
  feedforwardOutput: '/Flywheel/ClosedLoopFeedForwardVolts',
  closedLoopOutput: '/Flywheel/ClosedLoopOutputVolts',
  statorCurrent: '/Flywheel/StatorCurrentAmps',
  supplyVoltage: '/Flywheel/SupplyVoltage',
  enabled: '/DriverStation/Enabled',
}

export interface FlywheelRunOptions {
  mech: FlywheelMechanism
  gains: FlywheelGains
  knobs?: FlywheelKnobs
  /** 高轉速那一段的目標 rad/s；低轉速是它的 60% */
  target: number
  ballMass?: number
  loopPeriod?: number
}

/** 低轉速 ÷ 高轉速 */
export const LOW_SPEED = 0.6
const SHOTS_EACH = 4
const LOG_EVERY = 20 // 1 kHz 模擬 → 50 Hz 日誌

/**
 * 「調參用的錄資料動作」：低轉速穩住、射幾發，再換高轉速穩住、射幾發。
 * 兩種轉速才分得出 kS（固定的電壓）和 kV（跟轉速成正比的電壓）。
 */
export function simulateTuningRun(o: FlywheelRunOptions): FlywheelSimResult {
  const ff = computeFlywheelFeedforward(o.mech)
  // 重的飛輪慢，時間照機電時間常數拉長（最多 4 倍，免得日誌太長）
  const slow = Math.min(4, Math.max(1, ff.kA / ff.kV / 0.1))
  const n = SHOTS_EACH * 2
  const plan = { ...DEFAULT_PLAN, target: o.target, accel: 0, firstShot: 1.4 * slow, shots: n, interval: 0.7 * slow, ballMass: o.ballMass ?? DEFAULT_PLAN.ballMass }
  const targets = Array.from({ length: n }, (_, i) => (i < SHOTS_EACH ? LOW_SPEED : 1) * o.target)
  return simulateFlywheel(o.mech, o.gains, o.knobs ?? DEFAULT_KNOBS, plan, targets, o.loopPeriod)
}

/** 固定種子的雜訊，每次產生的日誌都一樣 */
function gauss(seed: number) {
  let a = seed
  const rand = () => {
    a = (a + 0x6d2b79f5) | 0
    let x = Math.imul(a ^ (a >>> 15), 1 | a)
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
  return () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(TAU * rand())
}

export function flywheelLogFromSim(r: FlywheelSimResult, motorCount: number): FlywheelLog {
  const n = Math.ceil(r.t.length / LOG_EVERY)
  const col = () => new Float64Array(n)
  const time = col()
  const cols = { velocity: col(), reference: col(), appliedVolts: col(), feedforwardOutput: col(), closedLoopOutput: col(), statorCurrent: col(), supplyVoltage: col(), enabled: col().fill(1) }
  const noise = gauss(9427)
  for (let k = 0; k < n; k++) {
    const i = k * LOG_EVERY
    time[k] = r.t[i] + 0.5
    cols.velocity[k] = r.vel[i] + 0.05 * TAU * noise()
    cols.reference[k] = r.ref[i]
    cols.appliedVolts[k] = r.volt[i]
    cols.feedforwardOutput[k] = r.ff[i]
    cols.closedLoopOutput[k] = r.fb[i]
    cols.statorCurrent[k] = r.motorCurrent[i]
    // 電池：供電電流 ≈ stator × duty，內阻約 0.02 Ω（只給圖和電池檢查看）
    cols.supplyVoltage[k] = 12.4 - 0.02 * motorCount * Math.max(0, r.motorCurrent[i]) * (r.volt[i] / 12)
  }
  return { t: time, cols }
}

export function flywheelWpilog(log: FlywheelLog): Uint8Array {
  const w = new WpilogWriter('AdvantageKit')
  const roles = Object.keys(FLYWHEEL_SAMPLE_KEYS) as FlywheelRole[]
  const id = Object.fromEntries(roles.map((k) => [k, w.start(FLYWHEEL_SAMPLE_KEYS[k], k === 'enabled' ? 'boolean' : 'double')])) as Record<FlywheelRole, number>
  for (let i = 0; i < log.t.length; i++) {
    const ts = log.t[i] * 1e6
    for (const k of roles) {
      const v = log.cols[k]
      if (!v) continue
      if (k === 'enabled') w.appendBoolean(id[k], ts, v[i] === 1)
      else w.appendDouble(id[k], ts, v[i])
    }
  }
  return w.toBytes()
}
