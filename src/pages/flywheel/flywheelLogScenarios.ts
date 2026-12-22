import { computeFlywheelFeedforward, DEFAULT_FLYWHEEL, DEFAULT_KNOBS, theoryGains, type FlywheelGains, type FlywheelMechanism } from '../../core/flywheel/flywheel'
import { checkFlywheelLog, diagnoseFlywheel, type FlywheelIssueKey } from '../../core/flywheel/diagnose'
import { flywheelLogFromSim, simulateTuningRun, type FlywheelLog } from '../../core/flywheel/log'
import { t } from '../../core/lang'

/** 射球飛輪 2F 範例日誌、4F 期末檢核共用的情境：每個故意弄錯一件事 */

const TAU = 2 * Math.PI

interface Setup {
  gains: FlywheelGains
  friction?: number
  loopPeriod?: number
  /** 允許反向電壓（煞車）：沒有的話飛輪衝過頭只能慢慢滑下來，看不到快速來回 */
  reverse?: boolean
  /** 目標轉速 ÷ 空載轉速（預設 0.5） */
  speed?: number
}

export interface FlywheelLogScenario {
  id: string
  label: string
  lookFor: string
  expect: FlywheelIssueKey | null
  /** good：理論值、kS 補好摩擦、kP 夠用 */
  build: (good: FlywheelGains) => Setup
}

export const FLYWHEEL_LOG_SCENARIOS: FlywheelLogScenario[] = [
  { id: 'ideal', label: t('調好的（沒有問題）', 'Well tuned (no problem)'), expect: null, lookFor: t('轉速穩住時回授在 0 附近，每一發掉下去很快回來。', 'When settled, feedback sits near 0, and each shot’s drop recovers quickly.'), build: (g) => ({ gains: g }) },
  { id: 'lowKv', label: t('kV 少 15%', 'kV 15% low'), expect: 'kV', lookFor: t('回授在兩種轉速都是正的，而且高轉速那段比較大：缺的電壓跟轉速成正比，就是 kV。', 'Feedback is positive at both speeds and larger at the high speed: the missing voltage is proportional to speed, so it’s kV.'), build: (g) => ({ gains: { ...g, kV: g.kV * 0.85 } }) },
  { id: 'noKs', label: t('沒有 kS', 'No kS'), expect: 'kS', lookFor: t('回授在兩種轉速都偏正，而且一樣多：缺的是固定的電壓，就是 kS。', 'Feedback is positive by the same amount at both speeds: the missing voltage is constant, so it’s kS.'), build: (g) => ({ gains: { ...g, kS: 0 }, friction: 0.35 }) },
  { id: 'lowKp', label: t('沒有 kP', 'No kP'), expect: 'kP', lookFor: t('穩住時很準（前饋對了），可是每一發掉下去都慢慢爬回來，電流也沒用滿。', 'Accurate when settled (feedforward is right), but it crawls back after every shot without using full current.'), build: (g) => ({ gains: { ...g, kP: 0 } }) },
  { id: 'kiWindup', label: t('kI 太大', 'kI too big'), expect: 'kI', lookFor: t('起步時轉速衝過目標再慢慢掉回來：誤差大的時候積分累積太多。', 'On spin-up the speed passes the target, then slowly falls back: the integral built up while the error was large.'), build: (g) => ({ gains: { ...g, kI: 1.5 / TAU } }) },
  { id: 'oscillation', label: t('閉迴路在 roboRIO、kP 太大', 'Loop on the roboRIO with kP too big'), expect: 'oscillation', lookFor: t('沒射球的時候轉速和電壓也一直來回跳：20 ms 才算一次，kP 又大，每次都補過頭。', 'Speed and voltage keep jumping back and forth even between shots: the loop only runs every 20 ms and kP is large, so it overcorrects each time.'), build: (g) => ({ gains: { ...g, kP: 0 }, loopPeriod: 0.02, reverse: true }) },
  { id: 'saturate', label: t('目標轉速太高', 'Target speed too high'), expect: 'limit', lookFor: t('高轉速那段輸出貼著電池電壓，轉速還是到不了虛線。', 'In the high-speed stretch the output is pinned to battery voltage and the speed still can’t reach the dashed line.'), build: (g) => ({ gains: g, speed: 1.05 }) },
  { id: 'friction', label: t('軸承卡、摩擦很大', 'Sticky bearing, lots of friction'), expect: 'friction', lookFor: t('兩種轉速缺的電壓一樣多，可是大到 1 V 以上：不是加 kS 就好，先修機構。', 'The missing voltage is the same at both speeds but over 1 V: don’t just add kS, fix the mechanism first.'), build: (g) => ({ gains: g, friction: 1.3 }) },
]

/** 這組機構「調好的」參數：kP 讓恢復的時間常數約 15 ms */
function goodGains(mech: FlywheelMechanism): FlywheelGains {
  const th = theoryGains(computeFlywheelFeedforward(mech))
  return { ...th, kS: DEFAULT_KNOBS.friction, kP: Math.max(th.kP, th.kA / 0.015 - th.kV) }
}

function run(sc: FlywheelLogScenario, mech: FlywheelMechanism, ballMass: number) {
  const ff = computeFlywheelFeedforward(mech)
  const s = sc.build(goodGains(mech))
  // 20 ms 的迴圈：kP 超過 2·kA/T 左右就會來回擺，取兩倍讓現象明顯
  if (sc.id === 'oscillation') s.gains = { ...s.gains, kP: (4 * ff.kA) / 0.02 }
  const log = flywheelLogFromSim(
    simulateTuningRun({ mech, gains: s.gains, knobs: { ...DEFAULT_KNOBS, friction: s.friction ?? DEFAULT_KNOBS.friction, noReverse: !s.reverse }, target: ff.freeSpeed * (s.speed ?? 0.5), ballMass, loopPeriod: s.loopPeriod }),
    mech.motorCount,
  )
  return { log, gains: s.gains, theoryKv: ff.kV }
}

export interface FlywheelSample {
  log: FlywheelLog
  gains: FlywheelGains
  mech: FlywheelMechanism
  /** 使用者的飛輪做不出這個現象（太重、球太輕……），改用範例飛輪 */
  standIn: boolean
}

/** 先用使用者的飛輪；做出來的日誌診斷不是預期的那個問題，就改用範例飛輪 */
export function makeFlywheelSample(id: string, mech: FlywheelMechanism, ballMass: number): FlywheelSample {
  const sc = FLYWHEEL_LOG_SCENARIOS.find((s) => s.id === id) ?? FLYWHEEL_LOG_SCENARIOS[0]
  const own = run(sc, mech, ballMass)
  const fits = checkFlywheelLog(own.log, DEFAULT_KNOBS.statorLimit).ok && (diagnoseFlywheel(own.log, own.gains, { statorLimit: DEFAULT_KNOBS.statorLimit }).primary?.key ?? null) === sc.expect
  if (fits) return { log: own.log, gains: own.gains, mech, standIn: false }
  const d = run(sc, DEFAULT_FLYWHEEL, 0.235)
  return { log: d.log, gains: d.gains, mech: DEFAULT_FLYWHEEL, standIn: true }
}
