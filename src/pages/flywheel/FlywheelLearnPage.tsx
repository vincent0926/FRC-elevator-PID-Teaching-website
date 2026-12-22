import { useMemo, useState } from 'react'
import { useStore } from '../../app/store'
import { NumberField } from '../../components/NumberField'
import { Quiz, type QuizDef } from '../../components/Quiz'
import { flywheelGainText, twoSpeedKsKv } from '../../core/flywheel/diagnose'
import { computeFlywheelFeedforward, theoryGains } from '../../core/flywheel/flywheel'
import { fixed } from '../../core/format'
import { t } from '../../core/lang'
import { PASS_SCORE } from '../learn/assessment'
import { FinalCheck } from '../learn/FinalCheck'
import { FLYWHEEL_CASES, FLYWHEEL_LISTS } from './flywheelAssessment'
import { FLYWHEEL_LOG_SCENARIOS, makeFlywheelSample } from './flywheelLogScenarios'
import { useCustomGains, useFlywheelMechanism, useFlywheelUnit0, useShotPlan } from './flywheelStore'
import { FlywheelLogCharts } from './FlywheelTuningPage'

/**
 * 射球飛輪 4F 實機資料教學：單元零（上機前準備，必修）、兩種轉速法量 kS／kV、
 * 單元一錄日誌、單元二 SysId、單元三常見的坑、單元四期末檢核。
 * 網站本身不能當急停，急停一律用 Driver Station。
 */

const TAU = 2 * Math.PI

const UNIT0: { title: string; items: string[] }[] = t(
  [
    {
      title: '開始前檢查',
      items: ['機器人架好，出球口前面和飛輪旁邊沒有人；全部人戴護目鏡', '長頭髮、圍巾、寬袖子、識別證吊繩收好，不能靠近飛輪', '用手轉飛輪：順、不磨到導板，螺絲和輪子都鎖緊', '電池 12.5 V 以上，一個人專門顧 Disable（Enter）和急停（空白鍵）'],
    },
    {
      title: '確認方向',
      items: ['不放球，用 1 V 以下、1 秒以內，確認正電壓是往「把球射出去」的方向轉、轉速讀數是正的', '兩顆以上馬達：先各自單獨轉，確認方向一致再設 Follower，反了會互相對抗'],
    },
    {
      title: '設限制',
      items: ['Stator 電流限制要開', 'PeakReverseVoltage 設 0：飛輪不需要反轉煞車', '記住：Disable 之後飛輪還會轉好幾秒，等完全停下來才能伸手'],
    },
    {
      title: '第一次閉迴路測試',
      items: ['不放球，目標從 10 rps 開始，每次加 10 rps，每一階都穩住再加', '聽聲音、摸震動：有異音就 Disable 檢查', '全部正常才開始放球'],
    },
  ],
  [
    {
      title: 'Before you start',
      items: ['Robot is up on blocks, nobody in front of the exit or beside the flywheel; everyone wears safety glasses', 'Long hair, scarves, loose sleeves and lanyards tied back and away from the wheel', 'Turn the wheel by hand: smooth, not rubbing the hood, screws and wheels tight', 'Battery above 12.5 V, and one person does nothing but watch Disable (Enter) and E-stop (space bar)'],
    },
    {
      title: 'Check direction',
      items: ['No ball, under 1 V for under 1 s: positive voltage must spin the way that shoots the ball out, with a positive speed reading', 'Two or more motors: spin each alone first and confirm they agree before setting followers; a reversed one fights the others'],
    },
    {
      title: 'Set limits',
      items: ['Stator current limit on', 'PeakReverseVoltage at 0: a flywheel doesn’t need reverse braking', 'Remember: the wheel keeps spinning for seconds after Disable; wait for a full stop before reaching in'],
    },
    {
      title: 'First closed-loop test',
      items: ['No ball, start at 10 rps and add 10 rps at a time, letting each step settle', 'Listen and feel for vibration: disable and check at any odd noise', 'Only feed balls once everything looks normal'],
    },
  ],
)

const INPUTS_SNIPPET = `@AutoLog
class FlywheelIOInputs {
  public boolean connected = false;
  public double velocityRadPerSec = 0.0;             // ${t('飛輪的轉速，不是馬達的', 'flywheel speed, not motor speed')}
  public double closedLoopReferenceRadPerSec = 0.0;  // ${t('目標轉速', 'target speed')}
  public double appliedVolts = 0.0;
  public double statorCurrentAmps = 0.0;
  public double supplyVoltage = 0.0;
  public double closedLoopOutputVolts = 0.0;         // ${t('回授 P + I + D', 'feedback P + I + D')}
  public double closedLoopFeedForwardVolts = 0.0;    // ${t('前饋 kS + kV + kA', 'feedforward kS + kV + kA')}
}`

const READ_SNIPPET = `// ${t('Phoenix 6 給的是 rps，記錄時換成 rad/s', 'Phoenix 6 gives rps; convert to rad/s when logging')}
inputs.velocityRadPerSec = Units.rotationsToRadians(velocity.getValueAsDouble());
inputs.closedLoopReferenceRadPerSec = Units.rotationsToRadians(reference.getValueAsDouble());
// ${t('getClosedLoopOutput() 是總輸出，扣掉前饋才是回授', 'getClosedLoopOutput() is the total; subtract feedforward to get feedback')}
inputs.closedLoopFeedForwardVolts = feedForward.getValueAsDouble();
inputs.closedLoopOutputVolts = output.getValueAsDouble() - inputs.closedLoopFeedForwardVolts;`

const QUIZ1: QuizDef = {
  question: t('為什麼調參用的日誌要錄兩種轉速？', 'Why should a tuning log include two speeds?'),
  options: t(['比較好看', '分得出缺的電壓是固定的（kS）還是跟轉速成正比（kV）', '讓馬達休息', '這樣 kP 會比較大'], ['It looks nicer', 'To tell whether missing voltage is constant (kS) or proportional to speed (kV)', 'To rest the motor', 'It makes kP bigger']),
  answer: 1,
  explain: t('穩住時 V = kS + kV·ω，一個轉速只有一條式子，解不出兩個未知數；兩種轉速才有兩條。', 'Settled, V = kS + kV·ω. One speed gives one equation for two unknowns; two speeds give two equations.'),
  hints: t(['想想穩住時電壓花在哪兩件事。', 'V = kS + kV·ω，有幾個未知數？', '兩個未知數要兩條式子。'], ['Think about the two things voltage is spent on when settled.', 'V = kS + kV·ω: how many unknowns?', 'Two unknowns need two equations.']),
}
const QUIZ2: QuizDef = {
  question: t('飛輪的 SysId 分析類型要選哪個？', 'Which analysis type fits a flywheel in SysId?'),
  options: ['Elevator', 'Arm', 'Simple', t('都可以', 'Any of them')],
  answer: 2,
  explain: t('飛輪沒有重力，Simple 只算 kS、kV、kA。選 Elevator 會多擠出一個不存在的 kG。', 'A flywheel has no gravity term, and Simple only fits kS, kV and kA. Elevator would invent a kG that doesn’t exist.'),
  hints: t(['飛輪放手會往下掉嗎？', '沒有重力就不需要 kG。', '只有 kS、kV、kA 的那一種。'], ['Does a flywheel fall when you let go?', 'No gravity means no kG.', 'The one with only kS, kV and kA.']),
}
const QUIZ3: QuizDef = {
  question: t('連射時第一發很準，後面越來越近。穩住時轉速很準。先查什麼？', 'In a burst, the first shot is on target and later ones fall shorter and shorter. Speed is accurate when settled. What do you check first?'),
  options: t(['把 kV 調大', '每一發之間轉速有沒有回到目標', '換一顆電池就好', '把砲台角度調高'], ['Raise kV', 'Whether the speed gets back to target between shots', 'Just change the battery', 'Tilt the turret up']),
  answer: 1,
  explain: t('穩住時準代表前饋對了。越射越近是還沒回到目標就射下一發：看恢復時間，加 kP，或等到速才送球。', 'Accurate when settled means feedforward is right. Falling short means shooting before it’s back at target: check recovery time, raise kP, or only feed when at speed.'),
  hints: t(['第一發和後面幾發差在哪？', '每一發都會讓飛輪掉速。', '看 2F 的恢復時間。'], ['What differs between the first shot and the rest?', 'Every shot slows the wheel.', 'Look at recovery time in 2F.']),
}

const PITFALLS: [string, string, string][] = t(
  [
    ['記到馬達轉速，不是飛輪轉速', '實際和目標差一個固定倍數（齒比）', '設 SensorToMechanismRatio，程式和 2F 的單位都用飛輪的'],
    ['rps 和 rpm 搞混', '差 60 倍，2F 資料檢查「單位和方向」不過', 'Phoenix 6 是 rps、REV 預設是 rpm，換算只寫在一個地方'],
    ['用 kI 補 kV、kS', '慢慢才到目標，起步或連射後衝過頭', 'kI 設 0，先把 kS、kV 量準'],
    ['Follower 方向相反', '電流很大、轉速上不去、馬達很快就燙', '立刻 Disable，用 MotorAlignmentValue.Opposed'],
    ['還沒到速就送球', '第一發特別近，或每一發落點都不同', '等轉速在誤差內並維持幾個週期才送球'],
    ['控制放在 roboRIO', 'kP 稍微大一點就上下跳', '改用 VelocityVoltage，讓 TalonFX 用 1 kHz 算'],
  ],
  [
    ['Logging motor speed instead of wheel speed', 'Actual and target differ by a fixed factor (the gear ratio)', 'Set SensorToMechanismRatio, and use wheel speed in both the code and 2F'],
    ['Mixing up rps and rpm', 'Off by 60×; the “Units and direction” check in 2F fails', 'Phoenix 6 uses rps, REV defaults to rpm; convert in exactly one place'],
    ['Using kI to cover for kV and kS', 'Creeps up to the target, overshoots on spin-up or after a burst', 'Set kI to 0 and measure kS and kV properly first'],
    ['Follower spinning the wrong way', 'High current, speed won’t climb, motors get hot fast', 'Disable immediately and use MotorAlignmentValue.Opposed'],
    ['Feeding before it’s at speed', 'First shot falls short, or every shot lands somewhere different', 'Feed only after the speed has stayed in tolerance for a few cycles'],
    ['Running the loop on the roboRIO', 'Jumps up and down with even a moderate kP', 'Use VelocityVoltage so the TalonFX computes it at 1 kHz'],
  ],
)

export function FlywheelLearnPage() {
  const { lessonsDone, markLesson, go } = useStore()
  const [unit0, setUnit0] = useFlywheelUnit0()
  const done0 = UNIT0.filter((_, i) => unit0[i]).length
  const unlocked = done0 === UNIT0.length
  const tag = (id: string, todo: string) => <span className={'tag' + (lessonsDone[id] ? ' done' : '')}>{lessonsDone[id] ? t('已完成', 'Done') : todo}</span>

  return (
    <section aria-labelledby="t-fw-learn">
      <div className="head">
        <div>
          <h1 id="t-fw-learn">{t('射球飛輪・實機資料教學', 'Flywheel shooter · Real-robot lessons')}</h1>
          <p className="lead">{t('內容隨時可以先讀；要讓飛輪轉起來之前，一定要先完成單元零。', 'You can read ahead any time; before spinning the flywheel, you must finish unit 0.')}</p>
        </div>
      </div>

      <div className="warn" style={{ marginTop: 0, marginBottom: 14 }}>
        {t(
          <>
          <b>網站不能當急停。</b>急停一律用 Driver Station：Enter 是 Disable，空白鍵是 E-Stop。飛輪斷電後還會繼續轉，停下來之前不要伸手。
          </>,
          <>
            <b>The site is not an e-stop.</b> Always use the Driver Station: Enter is Disable, the space bar is E-Stop. The flywheel keeps spinning after power is cut; don’t reach in until it stops.
          </>,
        )}
      </div>

      <details className="unit" open id="fw-unit0">
        <summary>
          <h2 style={{ margin: 0 }}>{t('單元零：上機前的準備', 'Unit 0: prep before the robot')}</h2>
          <span className={'tag ' + (unlocked ? 'done' : 'must')}>{t(`必修，${done0} / ${UNIT0.length}`, `Required, ${done0} / ${UNIT0.length}`)}</span>
        </summary>
        <div className="body">
          <p className="small muted">{t('每次上機都要做一遍。每一項全部確認後才打勾。', 'Do this every time you test on the robot. Check an item only after confirming all of it.')}</p>
          <ul className="checklist">
            {UNIT0.map((u, i) => (
              <li key={u.title}>
                <label>
                  <input type="checkbox" checked={!!unit0[i]} onChange={(e) => setUnit0(UNIT0.map((_, k) => (k === i ? e.target.checked : !!unit0[k])))} />
                  <span>
                    <b>
                      {i + 1}
                      {t('．', '. ')}
                      {u.title}
                    </b>
                    <ul>
                      {u.items.map((it) => (
                        <li key={it}>{it}</li>
                      ))}
                    </ul>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          {unlocked && (
            <div className="row" style={{ marginTop: 10 }}>
              <span className="ok" style={{ marginTop: 0 }}>
                {t('單元零完成，可以照下面的單元上機操作。', 'Unit 0 done; you can follow the units below on the robot.')}
              </span>
              <button className="btn small" type="button" onClick={() => setUnit0([])}>
                {t('下次上機前清除勾選', 'Clear checks before next time')}
              </button>
            </div>
          )}
        </div>
      </details>

      <details className="unit" id="measure-ks">
        <summary>
          <h2 style={{ margin: 0 }}>{t('量 kS、kV（兩種轉速法）', 'Measure kS, kV (two-speed method)')}</h2>
          <span className="tag">{t('kS 一定要量', 'kS must be measured')}</span>
        </summary>
        {!unlocked && <LockNote />}
        <TwoSpeed />
      </details>

      <details className="unit" id="unit1">
        <summary>
          <h2 style={{ margin: 0 }}>{t('單元一：用 AdvantageKit 錄飛輪日誌', 'Unit 1: record flywheel logs with AdvantageKit')}</h2>
          {tag('fw-unit1', t('可以先讀', 'Read ahead'))}
        </summary>
        {!unlocked && <LockNote />}
        <div className="body">
          <div className="goal lgoal">{t('學習目標：知道飛輪的日誌要記哪些欄位，錄什麼動作才看得出 kS、kV、kP 對不對。', 'Goal: know which fields a flywheel log needs, and what motion to record so kS, kV and kP can be judged.')}</div>
          <p>{t('照這些名稱記錄，2F 會自動對應。名稱不同也可以，匯入時手動選欄位和單位。', 'Log with these names and 2F maps them automatically. Other names work too; pick the fields and units by hand when importing.')}</p>
          <pre className="code">{INPUTS_SNIPPET}</pre>
          <pre className="code">{READ_SNIPPET}</pre>
          <p className="small muted">{t('這是片段，不是完整的子系統；CAN ID、StatusSignal 的更新頻率要照你們的機器人設。', 'These are snippets, not a full subsystem; set CAN IDs and StatusSignal update rates for your robot.')}</p>
          <h3>{t('要錄什麼動作', 'What motion to record')}</h3>
          <ol className="small">
            <li>{t('從靜止轉到平常射球轉速的 60%，穩住 1 秒以上。', 'Spin up from rest to 60% of your usual shooting speed and hold for over 1 s.')}</li>
            <li>{t('射 3～4 發，每發間隔 0.7 秒左右，看得到掉下去再回來。', 'Fire 3–4 shots about 0.7 s apart so each drop and recovery is visible.')}</li>
            <li>{t('換到 100% 轉速，再做一次。', 'Go to 100% speed and do it again.')}</li>
            <li>{t('全程目標轉速固定，不要用會跟著距離變的瞄準。', 'Keep the target speed fixed throughout; don’t use distance-based aiming.')}</li>
            <li>{t('日誌至少 50 Hz（20 ms 一筆）。恢復常常不到 0.1 秒，太慢會看不到。', 'Log at 50 Hz (every 20 ms) or faster. Recovery is often under 0.1 s, so slower logs miss it.')}</li>
          </ol>
          <Quiz quiz={QUIZ1} done={lessonsDone['fw-unit1']} onCorrect={() => markLesson('fw-unit1')} />
          <button className="btn" type="button" style={{ marginTop: 10 }} onClick={() => go('tune')}>
            {t('到 2F 用範例日誌練習', 'Practice with a sample log in 2F')}
          </button>
        </div>
      </details>

      <details className="unit" id="unit2">
        <summary>
          <h2 style={{ margin: 0 }}>{t('單元二：用 SysId 量飛輪', 'Unit 2: measure the flywheel with SysId')}</h2>
          {tag('fw-unit2', t('選用', 'Optional'))}
        </summary>
        {!unlocked && <LockNote />}
        <div className="body">
          <div className="goal lgoal">{t('學習目標：安全地跑飛輪的 SysId，知道分析類型選哪個、結果怎麼跟 1F 比。', 'Goal: run a flywheel SysId safely, know which analysis type to pick, and compare the results with 1F.')}</div>
          <ol className="small">
            <li>{t('不放球。飛輪沒有行程限制，但電壓一直加會越轉越快：先設好時間上限（例如 10 秒）和電壓上限。', 'No balls. A flywheel has no travel limit, but it keeps speeding up as voltage rises: set a time limit (e.g. 10 s) and a voltage limit first.')}</li>
            <li>{t('四個測試（準靜態、動態 × 正轉、反轉）都綁在 whileTrue，放開就停。反轉會讓輪子鬆脫的機構只做正轉。', 'Bind all four tests (quasistatic, dynamic × forward, reverse) with whileTrue so releasing stops them. If reverse could loosen the wheel, run forward only.')}</li>
            <li>{t('每個測試之間等飛輪完全停下來。', 'Let the wheel stop completely between tests.')}</li>
            <li>{t('分析類型選 Simple：飛輪沒有重力。', 'Pick Simple as the analysis type: a flywheel has no gravity term.')}</li>
            <li>{t('SysId 的單位選 Rotations，kV 就是 V/rps，可以直接跟 1F 和 3F 的數字比，也可以直接填進 Slot0。', 'Choose Rotations as the unit in SysId; kV is then V/rps, directly comparable with 1F and 3F and ready for Slot0.')}</li>
          </ol>
          <p className="small">{t('跟理論差很多時：kV 差 → 馬達型號或齒比填錯；kA 差 → 轉動慣量（質量、半徑、形狀）估錯；kS 很大 → 軸承或皮帶有問題。', 'When far off from theory: kV off → wrong motor or gear ratio; kA off → moment of inertia (mass, radius, shape) misestimated; big kS → a bearing or belt problem.')}</p>
          <Quiz quiz={QUIZ2} done={lessonsDone['fw-unit2']} onCorrect={() => markLesson('fw-unit2')} />
        </div>
      </details>

      <details className="unit" id="unit3">
        <summary>
          <h2 style={{ margin: 0 }}>{t('單元三：飛輪常見的坑', 'Unit 3: common flywheel pitfalls')}</h2>
          {tag('fw-unit3', t('可以先讀', 'Read ahead'))}
        </summary>
        <div className="body">
          <div className="goal lgoal">{t('學習目標：認出飛輪特有的錯誤，看到日誌能想到是哪一個。', 'Goal: recognize mistakes specific to flywheels, and think of the right one when you see a log.')}</div>
          <div className="scroll-x">
            <table className="tbl">
              <thead>
                <tr>
                  <th>{t('坑', 'Pitfall')}</th>
                  <th>{t('看到什麼', 'What you see')}</th>
                  <th>{t('怎麼修', 'How to fix')}</th>
                </tr>
              </thead>
              <tbody>
                {PITFALLS.map(([a, b, c]) => (
                  <tr key={a}>
                    <td>{a}</td>
                    <td className="small">{b}</td>
                    <td className="small">{c}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Quiz quiz={QUIZ3} done={lessonsDone['fw-unit3']} onCorrect={() => markLesson('fw-unit3')} />
        </div>
      </details>

      <details className="unit" id="unit4">
        <summary>
          <h2 style={{ margin: 0 }}>{t('單元四：期末檢核（沒看過的飛輪日誌）', 'Unit 4: final check (flywheel logs you haven’t seen)')}</h2>
          {tag('fw-unit4', t('讀完 2F 與單元一到三再做', 'Do after 2F and units 1–3'))}
        </summary>
        <FlywheelUnit4 />
      </details>
    </section>
  )
}

function TwoSpeed() {
  const { go } = useStore()
  const [mech] = useFlywheelMechanism()
  const theory = useMemo(() => theoryGains(computeFlywheelFeedforward(mech)), [mech])
  const [custom, setCustom] = useCustomGains()
  const [v, setV] = useState({ w1: 30, v1: 0, w2: 50, v2: 0 })
  const [saved, setSaved] = useState(false)
  const filled = v.v1 > 0 && v.v2 > 0
  const r = filled ? twoSpeedKsKv(v.w1 * TAU, v.v1, v.w2 * TAU, v.v2) : null
  const ok = r && !('error' in r) ? r : null
  const diff = ok ? ok.kV / theory.kV - 1 : 0
  const set = (p: Partial<typeof v>) => {
    setV({ ...v, ...p })
    setSaved(false)
  }
  return (
    <div className="body">
      <div className="goal lgoal">{t('學習目標：不用 SysId，用兩個轉速的電壓算出 kS 和 kV。', 'Goal: work out kS and kV from the voltage at two speeds, without SysId.')}</div>
      <p>{t('飛輪沒有重力，不能像電梯那樣找「剛好開始動」的上下兩個電壓。改成讓它在兩種轉速各自穩住：轉速不變時不用加速，電壓只花在摩擦（kS）和反電動勢（kV·轉速）。', 'A flywheel has no gravity, so you can’t look for “just starts moving” up and down like on an elevator. Instead let it settle at two speeds: with no acceleration, voltage is only spent on friction (kS) and back-EMF (kV × speed).')}</p>
      <div className="formula">
        {`V₁ = kS + kV·ω₁
V₂ = kS + kV·ω₂
→ kV = (V₂ − V₁) / (ω₂ − ω₁)    kS = V₁ − kV·ω₁`}
      </div>
      <ol className="small">
        <li>{t('先完成單元零，不放球。', 'Finish unit 0 first, with no balls loaded.')}</li>
        <li>{t('讓飛輪轉到低轉速，等 2～3 秒穩住，記下轉速和輸出電壓（AdvantageScope 或 Tuner X 的 MotorVoltage）。', 'Spin to the lower speed, wait 2–3 s for it to settle, and note the speed and output voltage (MotorVoltage in AdvantageScope or Tuner X).')}</li>
        <li>{t('換高轉速再記一次。兩個轉速差越多越準。', 'Repeat at the higher speed. The further apart the speeds, the more accurate the result.')}</li>
      </ol>
      <div className="fields">
        <NumberField label={t('低轉速 ω₁', 'Lower speed ω₁')} value={v.w1} onChange={(x) => set({ w1: x })} min={0} max={300} step={1} unit="rps" />
        <NumberField label={t('低轉速的電壓 V₁', 'Voltage at ω₁, V₁')} value={v.v1} onChange={(x) => set({ v1: x })} min={0} max={13} step={0.01} unit="V" />
        <NumberField label={t('高轉速 ω₂', 'Higher speed ω₂')} value={v.w2} onChange={(x) => set({ w2: x })} min={0} max={300} step={1} unit="rps" />
        <NumberField label={t('高轉速的電壓 V₂', 'Voltage at ω₂, V₂')} value={v.v2} onChange={(x) => set({ v2: x })} min={0} max={13} step={0.01} unit="V" />
      </div>
      {!filled && <p className="small muted">{t('填入兩個電壓就會算。', 'Enter both voltages to calculate.')}</p>}
      {r && 'error' in r && <div className="warn">{r.error}</div>}
      {ok && (
        <>
          <div className="formula" style={{ marginTop: 10 }}>
            {`kS = ${fixed(ok.kS, 3)} V    kV = ${flywheelGainText('kV', ok.kV)}
`}
            {t(`1F 理論 kV = ${flywheelGainText('kV', theory.kV)}（差 ${diff >= 0 ? '+' : ''}${fixed(diff * 100, 0)}%）`, `1F theory kV = ${flywheelGainText('kV', theory.kV)} (off by ${diff >= 0 ? '+' : ''}${fixed(diff * 100, 0)}%)`)}
          </div>
          {Math.abs(diff) > 0.15 && <div className="note">{t('差超過 15%：檢查 1F 的馬達型號、齒比，還有讀到的是飛輪轉速還是馬達轉速。', 'More than 15% off: check the motor and gear ratio in 1F, and whether you read wheel speed or motor speed.')}</div>}
          {ok.kS > 0.8 && <div className="note">{t('kS 超過 0.8 V：摩擦太大，先檢查軸承、皮帶、輪子有沒有磨到導板。', 'kS is over 0.8 V: too much friction; check bearings, belts and whether the wheel rubs the hood first.')}</div>}
          {!saved ? (
            <button
              className="btn"
              type="button"
              style={{ marginTop: 10 }}
              onClick={() => {
                setCustom({ gains: { ...(custom.gains ?? theory), kS: ok.kS, kV: ok.kV } })
                setSaved(true)
              }}
            >
              {t('把 kS、kV 存進 3F 的自訂參數', 'Save kS and kV to the 3F custom gains')}
            </button>
          ) : (
            <div className="ok">
              {t('已存進 3F。', 'Saved to 3F. ')}
              <button className="linkbtn" type="button" onClick={() => go('sim')}>
                {t('到 3F 看看', 'See it in 3F')}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}

function FlywheelUnit4() {
  const { lessonsDone, markLesson } = useStore()
  const [mech] = useFlywheelMechanism()
  const [plan] = useShotPlan()
  const [idx, setIdx] = useState(() => Math.floor(Math.random() * FLYWHEEL_CASES.length))
  const [round, setRound] = useState(0)
  const c = FLYWHEEL_CASES[idx]
  const sample = useMemo(() => makeFlywheelSample(c.scenario, mech, plan.ballMass), [c.scenario, mech, plan.ballMass])
  const label = FLYWHEEL_LOG_SCENARIOS.find((s) => s.id === c.scenario)!.label
  return (
    <div className="body">
      <div className="goal lgoal">{t('學習目標：拿到一份沒看過的飛輪日誌，自己說出發生什麼事、證據在哪、該改什麼、為什麼、改完預期會怎樣、上機前要檢查什麼。', 'Goal: given a flywheel log you haven’t seen, say for yourself what happened, where the evidence is, what to change, why, what you expect after the change, and what to check before going to the robot.')}</div>
      <p className="small">
        {t(
          `這份日誌是模擬出來的，不是實機：先低轉速射 4 發，再高轉速射 4 發，有一個地方設錯了（不告訴你是哪個）。證據和上機前檢查佔一半分數（${PASS_SCORE} 分及格，而且上機前檢查不能選錯）。`,
          `This log is simulated, not from a robot: 4 shots at a low speed, then 4 at a high speed, with one thing set wrong (you’re not told which). Evidence and pre-robot checks are half the score (${PASS_SCORE} to pass, and no wrong picks in the pre-robot checks).`,
        )}
        {lessonsDone['fw-unit4'] && t(' 你已經通過過一次，可以換一份再練。', ' You’ve already passed once; try another log for practice.')}
      </p>
      <FlywheelLogCharts log={sample.log} />
      <FinalCheck
        key={round}
        id="fw"
        case_={c}
        lists={FLYWHEEL_LISTS}
        placeholder={t('例如：兩種轉速的回授一樣大，所以……', 'e.g. feedback is the same at both speeds, so…')}
        reveal={t(`這份日誌其實是：${label}。到 2F 用同一個範例日誌，可以看診斷規則怎麼判斷。`, `This log was actually: ${label}. Use the same sample log in 2F to see how the diagnosis rules judge it.`)}
        onPass={() => markLesson('fw-unit4')}
        onNext={() => {
          setIdx((i) => (i + 1 + Math.floor(Math.random() * (FLYWHEEL_CASES.length - 1))) % FLYWHEEL_CASES.length)
          setRound((r) => r + 1)
        }}
      />
    </div>
  )
}

function LockNote() {
  return (
    <div className="note lock-note">
      {t(
        <>
        <b>先讀沒關係，上機前一定要完成單元零。</b>這個單元的操作會讓飛輪轉起來。
        </>,
        <>
          <b>Reading ahead is fine, but finish unit 0 before going to the robot.</b> This unit’s steps spin the flywheel.{' '}
        </>,
      )}
      <button className="linkbtn" type="button" onClick={() => document.getElementById('fw-unit0')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}>
        {t('到單元零', 'Go to unit 0')}
      </button>
    </div>
  )
}
