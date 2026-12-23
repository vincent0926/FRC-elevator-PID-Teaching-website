import type { Series, WpilogEntryInfo } from './reader'
import { NUMERIC_TYPES } from './wpilog'
import { t } from '../lang'

/**
 * 欄位對應：把日誌裡的欄位名稱對到分析需要的「角色」。
 * robot-example/ 的欄位名稱會被精準命中；其他隊伍的命名用關鍵字猜，再讓使用者手動修正。
 * 每個角色有倍率（scale），用來把轉數制（rot、rps）換成公尺。
 */

export type RoleKey =
  | 'position'
  | 'velocity'
  | 'reference'
  | 'referenceSlope'
  | 'appliedVolts'
  | 'statorCurrent'
  | 'supplyVoltage'
  | 'closedLoopOutput'
  | 'feedforwardOutput'
  | 'enabled'

export interface RoleDef {
  key: RoleKey
  label: string
  unit: string
  required: boolean
  /** 倍率是否可能需要「每圈公尺數」 */
  lengthUnit: boolean
  /** 由精準到寬鬆，越前面分數越高 */
  patterns: RegExp[]
}

export const ROLES: RoleDef[] = [
  { key: 'position', label: t('位置', 'Position'), unit: 'm', required: true, lengthUnit: true, patterns: [/\/PositionMeters$/i, /elevator.*\/position/i, /\/position$/i, /height/i] },
  { key: 'velocity', label: t('速度', 'Velocity'), unit: 'm/s', required: true, lengthUnit: true, patterns: [/\/VelocityMetersPerSec$/i, /elevator.*\/velocity/i, /\/velocity$/i] },
  { key: 'reference', label: t('目標位置（閉迴路參考）', 'Target position (closed-loop reference)'), unit: 'm', required: true, lengthUnit: true, patterns: [/\/ClosedLoopReferenceMeters$/i, /ClosedLoopReference$/i, /setpoint(position)?(meters|rad)?$/i, /\/goal/i] },
  { key: 'referenceSlope', label: t('參考速度', 'Reference velocity'), unit: 'm/s', required: false, lengthUnit: true, patterns: [/\/ClosedLoopReferenceSlopeMetersPerSec$/i, /ReferenceSlope/i, /setpointvelocity/i] },
  { key: 'appliedVolts', label: t('輸出電壓', 'Output voltage'), unit: 'V', required: true, lengthUnit: false, patterns: [/\/AppliedVolts$/i, /MotorVoltage$/i, /appliedvolt/i, /volts?$/i] },
  { key: 'statorCurrent', label: t('Stator 電流', 'Stator current'), unit: 'A', required: false, lengthUnit: false, patterns: [/\/StatorCurrentAmps$/i, /statorcurrent/i, /current(amps)?$/i] },
  { key: 'supplyVoltage', label: t('電池電壓', 'Battery voltage'), unit: 'V', required: false, lengthUnit: false, patterns: [/SystemStats\/BatteryVoltage$/i, /batteryvoltage/i, /\/SupplyVoltage$/i] },
  { key: 'closedLoopOutput', label: t('回授輸出（P+I+D）', 'Feedback output (P+I+D)'), unit: 'V', required: false, lengthUnit: false, patterns: [/\/ClosedLoopOutputVolts$/i, /ClosedLoopOutput$/i] },
  { key: 'feedforwardOutput', label: t('前饋輸出', 'Feedforward output'), unit: 'V', required: false, lengthUnit: false, patterns: [/\/ClosedLoopFeedForwardVolts$/i, /ClosedLoopFeedForward$/i] },
  { key: 'enabled', label: t('機器人 Enable', 'Robot enabled'), unit: '', required: false, lengthUnit: false, patterns: [/DriverStation\/Enabled$/i, /\/Enabled$/i] },
]

export interface RoleMapping {
  entry: string | null
  scale: number
}

export type FieldMapping = Record<RoleKey, RoleMapping>

/**
 * 瀏覽器存的欄位對應：只留認得的角色、而且 entry 是字串或 null、倍率是有限數字的；
 * 整個不是物件就回傳 undefined（用空的對應）。
 */
export function parseFieldMapping(raw: unknown): Partial<FieldMapping> | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined
  const out: Partial<FieldMapping> = {}
  for (const r of ROLES) {
    const m = (raw as Record<string, unknown>)[r.key]
    if (typeof m !== 'object' || m === null) continue
    const { entry, scale } = m as Record<string, unknown>
    if ((typeof entry === 'string' || entry === null) && typeof scale === 'number' && Number.isFinite(scale)) out[r.key] = { entry, scale }
  }
  return out
}

/** 手臂（robot-example 的 ArmIO）欄位名稱，優先於通用的關鍵字 */
const ARM_PATTERNS: Partial<Record<RoleKey, RegExp[]>> = {
  position: [/\/PositionRad$/i, /arm.*\/(position|angle)/i],
  velocity: [/\/VelocityRadPerSec$/i, /arm.*\/velocity/i],
  reference: [/\/ClosedLoopReferenceRad$/i],
  referenceSlope: [/\/ClosedLoopReferenceSlopeRadPerSec$/i],
}

export type LogMechanism = 'elevator' | 'arm'

/** 這些機構的欄位一定不是要找的（底盤、定位） */
const NOT_MECHANISM = /\b(drive|swerve|module\d*|gyro|vision|odometry|poseestimator)\b/i

/** 欄位屬於哪個子系統：去掉 AdvantageKit、NetworkTables 的共同開頭後的資料夾，例如 /RealOutputs/Shooter/Setpoint → ['shooter'] */
function folders(name: string): string[] {
  const parts = name.replace(/^NT:/i, '').split('/').filter(Boolean).slice(0, -1).map((x) => x.toLowerCase())
  while (parts.length && /^(advantagekit|realoutputs|replayoutputs|smartdashboard|shuffleboard)$/.test(parts[0])) parts.shift()
  return parts
}

/** 兩個欄位從開頭算有幾層資料夾一樣 */
export function sharedFolders(a: string, b: string): number {
  const x = folders(a)
  const y = folders(b)
  let n = 0
  while (n < x.length && n < y.length && x[n] === y[n]) n++
  return n
}

/**
 * 同一個機構才能一起分析：電壓、電流不能拿別的機構的來湊（決策 187）。
 * 名稱有寫機構、或跟主欄位（位置／轉速）同一個資料夾才算；兩個都在最上層也算。
 */
export function sameMechanism(name: string, main: string | null, word: RegExp): boolean {
  if (word.test(name)) return true
  if (!main) return false
  // 較淺的那個資料夾要整個相同：/Superstructure/Arm 和 /Superstructure/Elevator 不是同一個機構
  return sharedFolders(name, main) === Math.min(folders(name).length, folders(main).length) && !folders(name).length === !folders(main).length
}

export function emptyMapping(): FieldMapping {
  return Object.fromEntries(ROLES.map((r) => [r.key, { entry: null, scale: 1 }])) as FieldMapping
}

function score(role: RoleDef, e: WpilogEntryInfo, mech: LogMechanism): number {
  if (!NUMERIC_TYPES.has(e.type) || e.count === 0) return 0
  if (role.key === 'enabled' && e.type !== 'boolean') return 0
  if (role.key !== 'enabled' && e.type === 'boolean') return 0
  if (NOT_MECHANISM.test(e.name)) return 0
  const patterns = mech === 'arm' ? [...(ARM_PATTERNS[role.key] ?? []), ...role.patterns] : role.patterns
  for (let i = 0; i < patterns.length; i++) {
    if (patterns[i].test(e.name)) {
      let s = 100 - i * 10
      if ((mech === 'arm' ? /\barm\b|\/Arm\//i : /elevator/i).test(e.name)) s += 5
      if (/RealOutputs|ReplayOutputs/i.test(e.name) && role.key !== 'reference') s -= 3
      return s
    }
  }
  return 0
}

/** 自動猜欄位；同一個欄位不會被兩個角色搶走。 */
export function suggestMapping(entries: WpilogEntryInfo[], previous?: Partial<FieldMapping>, mech: LogMechanism = 'elevator'): FieldMapping {
  const map = emptyMapping()
  const names = new Set(entries.map((e) => e.name))
  const taken = new Set<string>()
  // 先套用之前存的對應（欄位還存在的話）
  if (previous) {
    for (const r of ROLES) {
      const p = previous[r.key]
      if (p?.entry && names.has(p.entry)) {
        map[r.key] = { entry: p.entry, scale: p.scale }
        taken.add(p.entry)
      }
    }
  }
  const word = mech === 'arm' ? /arm|pivot|wrist/i : /elevator|lift/i
  for (const r of ROLES) {
    if (map[r.key].entry) continue
    const main = r.key === 'position' ? null : map.position.entry
    const anywhere = r.key === 'position' || r.key === 'supplyVoltage' || r.key === 'enabled'
    let best: WpilogEntryInfo | null = null
    let bestScore = 0
    for (const e of entries) {
      if (taken.has(e.name)) continue
      let s = score(r, e, mech)
      if (s <= 0 || !(anywhere || sameMechanism(e.name, main, word))) continue
      if (main && !anywhere) s += 6 * sharedFolders(e.name, main)
      if (s > bestScore) {
        bestScore = s
        best = e
      }
    }
    if (best) {
      map[r.key] = { entry: best.name, scale: 1 }
      taken.add(best.name)
    }
  }
  return map
}

export function missingRequired(map: FieldMapping): RoleDef[] {
  return ROLES.filter((r) => r.required && !map[r.key].entry)
}

/** AdvantageKit 每個週期都會寫一筆的欄位，拿來當時間軸 */
export const CYCLE_ENTRY = '/Timestamp'

/**
 * 時間軸：AdvantageKit 只在數值改變時寫入，機構停住時位置不會有新紀錄，
 * 只用位置欄位的時間會把停住的那幾秒當成掉資料（決策 182）。有每個週期的時間就用它。
 * 沒有的話（WPILib DataLogManager 也只在數值改變時寫）用主欄位的，中間的空檔用取樣最密的欄位補；
 * 全部欄位都沒資料才是真的掉資料（決策 191）。
 */
export function timeBase(series: Map<string, Series>, main: Series): Float64Array {
  const cycle = series.get(CYCLE_ENTRY)?.t
  if (cycle && cycle.length >= main.t.length) return cycle.filter((x) => x >= main.t[0])
  let dense: Float64Array = new Float64Array(0)
  for (const s of series.values()) if (s !== main && s.t.length > dense.length) dense = s.t
  const n = main.t.length
  if (n < 3 || dense.length < 3) return main.t
  const steps = Array.from({ length: n - 1 }, (_, i) => main.t[i + 1] - main.t[i]).sort((a, b) => a - b)
  const period = steps[steps.length >> 1]
  const out: number[] = []
  let j = 0
  for (let i = 0; i < n; i++) {
    out.push(main.t[i])
    const next = i + 1 < n ? main.t[i + 1] : Infinity
    if (next - main.t[i] <= 3 * period) continue
    while (j < dense.length && dense[j] <= main.t[i] + period / 2) j++
    for (; j < dense.length && dense[j] < next - period / 2; j++) if (dense[j] - out[out.length - 1] > period / 2) out.push(dense[j])
  }
  return Float64Array.from(out)
}

export interface AlignedLog {
  /** 時間（s），見 timeBase */
  t: Float64Array
  cols: Partial<Record<RoleKey, Float64Array>>
}

/**
 * 去掉第一次 Enable 前、最後一次 Disable 後的資料（各留 2 秒）：比賽日誌前後常有十分鐘沒在動，
 * 圖會被壓到看不見（決策 192）。沒有 Enable 欄位、從沒 Enable 過就不動。
 */
export function trimToEnabled<K extends string>(log: { t: Float64Array; cols: Partial<Record<K, Float64Array>> }): { t: Float64Array; cols: Partial<Record<K, Float64Array>> } {
  const { t: time, cols } = log
  const en = (cols as Partial<Record<string, Float64Array>>).enabled
  const first = en?.indexOf(1) ?? -1
  if (!en || first < 0) return log
  let [a, b] = [first, en.lastIndexOf(1)]
  const [from, to] = [time[a] - 2, time[b] + 2]
  while (a > 0 && time[a - 1] >= from) a--
  while (b < time.length - 1 && time[b + 1] <= to) b++
  const out: Partial<Record<K, Float64Array>> = {}
  for (const k of Object.keys(cols) as K[]) out[k] = cols[k]!.slice(a, b + 1)
  return { t: time.slice(a, b + 1), cols: out }
}

/**
 * 所有欄位用零階保持對齊到同一條時間軸（timeBase）。
 * AdvantageKit 只在數值改變時寫入，所以不能用內插，要用「上一筆的值」。
 */
export function alignSeries(series: Map<string, Series>, map: FieldMapping): AlignedLog {
  const posName = map.position.entry
  const base = posName ? series.get(posName) : undefined
  if (!base) throw new Error(t('缺少位置欄位，無法對齊', 'Missing the position field, so the data can’t be aligned'))
  const time = timeBase(series, base)
  const cols: Partial<Record<RoleKey, Float64Array>> = {}
  for (const r of ROLES) {
    const m = map[r.key]
    const s = m.entry ? series.get(m.entry) : undefined
    if (!s || s.t.length === 0) continue
    const out = new Float64Array(time.length)
    let j = 0
    for (let i = 0; i < time.length; i++) {
      while (j + 1 < s.t.length && s.t[j + 1] <= time[i]) j++
      out[i] = s.t[j] <= time[i] ? s.v[j] * m.scale : NaN
    }
    cols[r.key] = out
  }
  // SPARK 不回報回授、前饋各多少伏特，範例程式記的是 0：當成沒有這兩欄，讓分析改用輸出電壓反推（決策 185）
  const zero = (x?: Float64Array) => !x || x.every((v) => !v)
  if (zero(cols.closedLoopOutput) && zero(cols.feedforwardOutput) && !zero(cols.appliedVolts)) {
    delete cols.closedLoopOutput
    delete cols.feedforwardOutput
  }
  return trimToEnabled({ t: time, cols })
}
