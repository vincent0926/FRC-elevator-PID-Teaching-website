import { useMemo, useState } from 'react'
import { useStore } from '../../app/store'
import { Chart, type ChartSeries } from '../../components/Chart'
import { computeArmFeedforward } from '../../core/arm/feedforward'
import { armSampleAlignedLog } from '../../core/arm/sampleLog'
import { DEFAULT_ARM } from '../../schema/armParameterSet'
import { PASS_SCORE } from '../learn/assessment'
import { FinalCheck } from '../learn/FinalCheck'
import { ARM_CASES, ARM_LISTS } from './armAssessment'
import { ARM_LOG_SCENARIOS } from './armLogScenarios'
import { buildArmTheory, useArm } from './armStore'
import { t } from '../../core/lang'
import { SERIES_STYLE } from '../../components/seriesStyle'

/** 手臂 4F 單元四：期末檢核。一份沒看過的手臂日誌，照七個問題寫出診斷與推理。 */

const R2D = 180 / Math.PI

export function ArmUnit4() {
  const { lessonsDone, markLesson } = useStore()
  const { arm, ff, theory } = useArm()
  const [idx, setIdx] = useState(() => Math.floor(Math.random() * ARM_CASES.length))
  const [round, setRound] = useState(0)
  const c = ARM_CASES[idx]

  // 手臂太輕（kG 很小）或動不了時看不出差別，改用範例手臂出題
  const own = Math.abs(ff.kG) >= 0.1 && ff.maxVelocity > 0
  const base = useMemo(() => {
    if (own) return { arm, ff, theory }
    const f2 = computeArmFeedforward(DEFAULT_ARM)
    return { arm: DEFAULT_ARM, ff: f2, theory: buildArmTheory(DEFAULT_ARM, f2, 0.3) }
  }, [own, arm, ff, theory])

  const log = useMemo(() => {
    const sc = ARM_LOG_SCENARIOS.find((s) => s.id === c.scenario)!
    const l = armSampleAlignedLog({ arm: base.arm, ff: base.ff, ...sc.build(base.theory, base.ff) })
    const col = (k: keyof typeof l.cols, scale = 1) => {
      const v = l.cols[k] ?? new Float64Array(l.t.length)
      return scale === 1 ? v : Float64Array.from(v, (x) => x * scale)
    }
    const pos: ChartSeries[] = [
      { label: t('目標（軌跡）', 'Target (profile)'), color: '--steel', dash: true, values: col('reference', R2D) },
      { label: t('角度', 'Angle'), color: '--blue', values: col('position', R2D) },
    ]
    const volt: ChartSeries[] = [
      { label: t('輸出電壓', 'Output voltage'), color: '--ink-2', values: col('appliedVolts') },
      { label: t('前饋', 'Feedforward'), ...SERIES_STYLE.feedforward, values: col('feedforwardOutput') },
      { label: t('回授（P+I+D）', 'Feedback (P+I+D)'), ...SERIES_STYLE.feedback, values: col('closedLoopOutput') },
      { label: t('電池電壓', 'Battery voltage'), color: '--amber', dash: true, values: col('supplyVoltage') },
    ]
    const vel: ChartSeries[] = [
      { label: t('參考角速度', 'Reference angular velocity'), color: '--steel', dash: true, values: col('referenceSlope', R2D) },
      { label: t('角速度', 'Angular velocity'), color: '--blue', values: col('velocity', R2D) },
    ]
    return { t: l.t, pos, volt, vel }
  }, [c.scenario, base])

  const next = () => {
    setIdx((i) => (i + 1 + Math.floor(Math.random() * (ARM_CASES.length - 1))) % ARM_CASES.length)
    setRound((r) => r + 1)
  }

  return (
    <div className="body">
      <div className="goal lgoal">{t('學習目標：拿到一份沒看過的手臂日誌，自己說出發生什麼事、證據在哪、該改什麼、為什麼、改完預期會怎樣、上機前要檢查什麼。', 'Goal: given an arm log you haven’t seen, say for yourself what happened, where the evidence is, what to change, why, what you expect after the change, and what to check before going to the robot.')}</div>
      <p className="small">
        {own ? t('這份日誌是用你 1F 的手臂模擬出來的', 'This log was simulated from your 1F arm') : t('你 1F 的手臂 kG 太小或動不了，這份日誌改用範例手臂模擬', 'Your 1F arm’s kG is too small or it can’t move, so this log uses the example arm')}
        {t(
          `，有一個地方設錯了（不告訴你是哪個）。分數看推理：證據和上機前檢查佔一半（${PASS_SCORE} 分及格，而且上機前檢查不能選錯）。資料是模擬的，不是實機。`,
          `, with one thing set wrong (you’re not told which). Scoring is about reasoning: evidence and pre-robot checks are half the score (${PASS_SCORE} to pass, and no wrong picks in the pre-robot checks). The data is simulated, not from a robot.`,
        )}
        {lessonsDone['arm-unit4'] && t(' 你已經通過過一次，可以換一份再練。', ' You’ve already passed once; try another log for practice.')}
      </p>
      <Chart title={t('角度', 'Angle')} x={log.t} series={log.pos} height={200} yLabel="°" />
      <Chart title={t('電壓', 'Voltage')} x={log.t} series={log.volt} height={200} yLabel="V" />
      <Chart title={t('角速度', 'Angular velocity')} x={log.t} series={log.vel} height={150} yLabel="°/s" />

      <FinalCheck
        key={round}
        id="arm"
        case_={c}
        lists={ARM_LISTS}
        placeholder={t('例如：停在水平時回授一直是正的，所以……', 'e.g. stopped at horizontal the feedback stays positive, so…')}
        reveal={t(`這份日誌其實是：${ARM_LOG_SCENARIOS.find((s) => s.id === c.scenario)!.label}。到手臂 2F 用同一個範例日誌，可以看診斷規則怎麼判斷。`, `This log was actually: ${ARM_LOG_SCENARIOS.find((s) => s.id === c.scenario)!.label}. Use the same sample log in the arm’s 2F to see how the diagnosis rules judge it.`)}
        onPass={() => markLesson('arm-unit4')}
        onNext={next}
      />
    </div>
  )
}
